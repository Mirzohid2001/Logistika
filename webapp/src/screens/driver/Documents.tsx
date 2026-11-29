import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Verification, Vehicles } from '../../api/endpoints';
import type { DocumentType } from '../../api/types';
import { BackHeader, Empty, ErrorBox, toast, useAsync } from '../../components/ui';
import { useAuth } from '../../auth';
import { confirmDialog, haptic } from '../../telegram';

export const DOCUMENT_TYPES: Record<DocumentType, string> = {
  passport: 'Паспорт',
  driver_license: 'Водительское удостоверение',
  vehicle_insurance: 'Страховка автомобиля',
  tech_inspection: 'Техосмотр',
  permit: 'Разрешение',
};

const VERIFICATION: Record<string, { label: string; tone: string; hint: string }> = {
  not_submitted: {
    label: 'Документы не загружены',
    tone: 'warning',
    hint: 'Загрузите фото паспорта и водительского удостоверения. После проверки вы сможете делать ставки.',
  },
  pending: { label: 'На проверке', tone: 'warning', hint: 'Модератор проверит документы. Обычно это занимает до суток.' },
  approved: { label: 'Проверен', tone: 'success', hint: 'Аккаунт подтверждён. Можно делать ставки на грузы.' },
  rejected: {
    label: 'Отклонено',
    tone: 'danger',
    hint: 'Документы не прошли проверку. Загрузите чёткие фото заново.',
  },
};

const MAX_PER_UPLOAD = 5;

const expiry = (iso: string) =>
  new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });

function daysLeft(expires: string) {
  const ms = new Date(expires).getTime() - Date.now();
  return Math.ceil(ms / 86_400_000);
}

export default function Documents() {
  const { user, refreshUser } = useAuth();
  const docs = useAsync(() => Verification.documents());
  const vehicles = useAsync(() => Vehicles.list());
  const fileRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({
    document_type: 'driver_license' as DocumentType,
    document_number: '',
    expires_at: '',
    vehicle: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);

  if (!user) return null;
  const status = VERIFICATION[user.verification_status] ?? VERIFICATION.not_submitted;

  const pick = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list).slice(0, MAX_PER_UPLOAD);
    if (list.length > MAX_PER_UPLOAD) toast(`За раз можно отправить до ${MAX_PER_UPLOAD} фото`);
    setFiles(picked);
    setUploadError(null);
  };

  const upload = async () => {
    setUploading(true);
    setUploadError(null);
    try {
      await Verification.uploadPhotos(files);
      await refreshUser();
      setFiles([]);
      if (fileRef.current) fileRef.current.value = '';
      haptic('success');
      toast('Документы отправлены на проверку');
    } catch (e) {
      setUploadError(e);
      haptic('error');
    } finally {
      setUploading(false);
    }
  };

  const addDocument = async () => {
    setSaving(true);
    setFormError(null);
    try {
      await Verification.addDocument({
        document_type: form.document_type,
        document_number: form.document_number.trim(),
        expires_at: form.expires_at,
        vehicle: form.vehicle ? Number(form.vehicle) : null,
      });
      setForm({ ...form, document_number: '', expires_at: '', vehicle: '' });
      setAdding(false);
      toast('Документ добавлен');
      docs.reload();
    } catch (e) {
      setFormError(e);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: number) => {
    if (!(await confirmDialog('Удалить документ?'))) return;
    try {
      await Verification.removeDocument(id);
      docs.reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Не удалось удалить');
    }
  };

  return (
    <div className="page">
      <BackHeader title="Документы" />

      <div className="card">
        <span className={`badge ${status.tone}`}>{status.label}</span>
        <p className="muted small" style={{ marginBottom: 0 }}>
          {status.hint}
        </p>
      </div>

      <div className="section-title">Фото для проверки</div>
      <div className="card">
        <p className="small" style={{ marginTop: 0 }}>
          Паспорт, водительское удостоверение, техпаспорт. JPG или PNG, до {MAX_PER_UPLOAD} фото за раз.
        </p>
        {user.verification_status === 'approved' && (
          <div className="notice">Новые фото отправят аккаунт на повторную проверку — до её окончания ставки будут недоступны.</div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(e) => pick(e.target.files)}
        />
        {files.length > 0 && (
          <div className="thumbs">
            {files.map((f) => (
              <img key={f.name + f.size} src={URL.createObjectURL(f)} alt={f.name} />
            ))}
          </div>
        )}
        <ErrorBox error={uploadError} />
        <div className="btn-row">
          <button className="btn secondary" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {files.length ? 'Выбрать другие' : 'Выбрать фото'}
          </button>
          {files.length > 0 && (
            <button className="btn" onClick={upload} disabled={uploading}>
              {uploading ? 'Отправка…' : `Отправить (${files.length})`}
            </button>
          )}
        </div>
      </div>

      <div className="section-title row between">
        <span>Сроки документов</span>
        {!adding && (
          <button className="btn ghost small" onClick={() => setAdding(true)}>
            + Добавить
          </button>
        )}
      </div>
      {adding && (
        <div className="card">
          <label className="field">
            <span>Тип</span>
            <select
              className="input"
              value={form.document_type}
              onChange={(e) => setForm({ ...form, document_type: e.target.value as DocumentType })}
            >
              {Object.entries(DOCUMENT_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <div className="two">
            <label className="field">
              <span>Номер</span>
              <input
                className="input"
                value={form.document_number}
                onChange={(e) => setForm({ ...form, document_number: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Действует до</span>
              <input
                className="input"
                type="date"
                value={form.expires_at}
                onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
              />
            </label>
          </div>
          {(vehicles.data?.length ?? 0) > 0 && (
            <label className="field">
              <span>Машина (необязательно)</span>
              <select
                className="input"
                value={form.vehicle}
                onChange={(e) => setForm({ ...form, vehicle: e.target.value })}
              >
                <option value="">—</option>
                {vehicles.data!.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.make} {v.model} · {v.number}
                  </option>
                ))}
              </select>
            </label>
          )}
          <ErrorBox error={formError} />
          <div className="btn-row">
            <button className="btn ghost" onClick={() => setAdding(false)}>
              Отмена
            </button>
            <button className="btn" disabled={saving || !form.expires_at} onClick={addDocument}>
              Сохранить
            </button>
          </div>
        </div>
      )}
      <ErrorBox error={docs.error} />
      {docs.loading ? (
        <div className="muted small">Загрузка…</div>
      ) : (docs.data ?? []).length === 0 ? (
        !adding && <Empty>Добавьте документы со сроком действия, чтобы получить напоминание до окончания.</Empty>
      ) : (
        docs.data!.map((d) => {
          const left = daysLeft(d.expires_at);
          const tone = left < 0 ? 'danger' : left <= 30 ? 'warning' : 'success';
          return (
            <div key={d.id} className="card row between">
              <div className="grow">
                <b>{DOCUMENT_TYPES[d.document_type] ?? d.document_type_name}</b>
                <div className="muted small">
                  {d.document_number || 'без номера'}
                  {d.vehicle_number ? ` · ${d.vehicle_number}` : ''}
                </div>
                <span className={`badge ${tone}`} style={{ marginTop: 6 }}>
                  {left < 0 ? 'Просрочен' : `до ${expiry(d.expires_at)}`}
                </span>
              </div>
              <button className="btn ghost" aria-label="Удалить" onClick={() => remove(d.id)}>
                ✕
              </button>
            </div>
          );
        })
      )}

      <Link to="/vehicles" className="card link row between" style={{ marginTop: 20 }}>
        <span>
          <b>Мои машины</b>
          <div className="muted small">{vehicles.data ? `${vehicles.data.length} шт.` : ' '}</div>
        </span>
        <span className="muted">›</span>
      </Link>
    </div>
  );
}
