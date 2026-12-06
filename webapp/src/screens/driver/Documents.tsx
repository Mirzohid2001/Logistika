import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Verification, Vehicles } from '../../api/endpoints';
import type { DocumentType } from '../../api/types';
import { BackHeader, Empty, ErrorBox, SkeletonList, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { useAuth } from '../../auth';
import { confirmDialog, haptic } from '../../telegram';
import { formatDate, t, tMap } from '../../i18n';

export const DOCUMENT_TYPES: Record<DocumentType, string> = tMap({
  passport: 'Паспорт',
  driver_license: 'Водительское удостоверение',
  vehicle_insurance: 'Страховка автомобиля',
  tech_inspection: 'Техосмотр',
  permit: 'Разрешение',
});

const VERIFICATION: Record<string, { label: string; tone: string; hint: string }> = {
  not_submitted: {
    label: t('Документы не загружены'),
    tone: 'warning',
    hint: t('Загрузите фото паспорта и водительского удостоверения. После проверки вы сможете делать ставки.'),
  },
  pending: {
    label: t('На проверке'),
    tone: 'warning',
    hint: t('Модератор проверит документы. Обычно это занимает до суток.'),
  },
  approved: { label: t('Проверен'), tone: 'success', hint: t('Аккаунт подтверждён. Можно делать ставки на грузы.') },
  rejected: {
    label: t('Отклонено'),
    tone: 'danger',
    hint: t('Документы не прошли проверку. Загрузите чёткие фото заново.'),
  },
};

const MAX_PER_UPLOAD = 5;

const expiry = (iso: string) =>
  formatDate(new Date(iso), { year: true });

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

  // Telegram's Android WebView ignores `multiple` and returns one file per pick,
  // so each pick adds to the selection instead of replacing it.
  const pick = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const merged = [...files];
    for (const f of Array.from(list)) {
      if (!merged.some((m) => m.name === f.name && m.size === f.size)) merged.push(f);
    }
    if (merged.length > MAX_PER_UPLOAD) toast(t('За раз можно отправить до {n} фото', { n: MAX_PER_UPLOAD }));
    setFiles(merged.slice(0, MAX_PER_UPLOAD));
    setUploadError(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const unpick = (index: number) => {
    setFiles(files.filter((_, i) => i !== index));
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
      toast(t('Документы отправлены на проверку'));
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
      toast(t('Документ добавлен'));
      docs.reload();
    } catch (e) {
      setFormError(e);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: number) => {
    if (!(await confirmDialog(t('Удалить документ?')))) return;
    try {
      await Verification.removeDocument(id);
      docs.reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось удалить'));
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Документы')} />

      <div className="card">
        <span className={`badge ${status.tone}`}>{status.label}</span>
        <p className="muted small" style={{ marginBottom: 0 }}>
          {status.hint}
        </p>
      </div>

      <div className="section-title">{t('Фото для проверки')}</div>
      <div className="card">
        <p className="small" style={{ marginTop: 0 }}>
          {t('Паспорт, водительское удостоверение, техпаспорт. JPG или PNG, до {n} фото за раз.', { n: MAX_PER_UPLOAD })}
        </p>
        {user.verification_status === 'approved' && (
          <div className="notice">
            {t('Новые фото отправят аккаунт на повторную проверку — до её окончания ставки будут недоступны.')}
          </div>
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
            {files.map((f, i) => (
              <div className="thumb" key={f.name + f.size}>
                <img src={URL.createObjectURL(f)} alt={f.name} />
                <button
                  type="button"
                  className="thumb-remove"
                  aria-label={t('Удалить')}
                  onClick={() => unpick(i)}
                  disabled={uploading}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <ErrorBox error={uploadError} />
        <div className="btn-row">
          <button
            className="btn secondary"
            onClick={() => fileRef.current?.click()}
            disabled={uploading || files.length >= MAX_PER_UPLOAD}
          >
            {files.length ? t('Добавить ещё') : t('Выбрать фото')}
          </button>
          {files.length > 0 && (
            <button className="btn" onClick={upload} disabled={uploading}>
              {uploading ? t('Отправка…') : t('Отправить ({n})', { n: files.length })}
            </button>
          )}
        </div>
      </div>

      <div className="section-title row between">
        <span>{t('Сроки документов')}</span>
        {!adding && (
          <button className="btn ghost small" onClick={() => setAdding(true)}>
            {t('+ Добавить')}
          </button>
        )}
      </div>
      {adding && (
        <div className="card">
          {user.verification_status === 'approved' && (
            <div className="notice">
              {t('Новый документ отправит аккаунт на повторную проверку — до её окончания ставки будут недоступны.')}
            </div>
          )}
          <label className="field">
            <span>{t('Тип')}</span>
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
              <span>{t('Номер')}</span>
              <input
                className="input"
                value={form.document_number}
                onChange={(e) => setForm({ ...form, document_number: e.target.value })}
              />
            </label>
            <label className="field">
              <span>{t('Действует до')}</span>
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
              <span>{t('Машина (необязательно)')}</span>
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
              {t('Отмена')}
            </button>
            <button className="btn" disabled={saving || !form.expires_at} onClick={addDocument}>
              {t('Сохранить')}
            </button>
          </div>
        </div>
      )}
      <ErrorBox error={docs.error} />
      {docs.loading ? (
        <SkeletonList count={2} />
      ) : (docs.data ?? []).length === 0 ? (
        !adding && <Empty icon="file">{t('Добавьте документы со сроком действия, чтобы получить напоминание до окончания.')}</Empty>
      ) : (
        docs.data!.map((d) => {
          const left = daysLeft(d.expires_at);
          const tone = left < 0 ? 'danger' : left <= 30 ? 'warning' : 'success';
          return (
            <div key={d.id} className="card row between item-row">
              <div className="grow">
                <b>{DOCUMENT_TYPES[d.document_type] ?? d.document_type_name}</b>
                <div className="muted small">
                  {d.document_number || t('без номера')}
                  {d.vehicle_number ? ` · ${d.vehicle_number}` : ''}
                </div>
                <span className={`badge ${tone}`}>
                  {left < 0 ? t('Просрочен') : t('до {date}', { date: expiry(d.expires_at) })}
                </span>
              </div>
              <button className="btn icon ghost" aria-label={t('Удалить')} onClick={() => remove(d.id)}>
                <Icon name="trash" size={18} />
              </button>
            </div>
          );
        })
      )}

      <Link to="/vehicles" className="card link row between" style={{ marginTop: 20 }}>
        <span className="menu-icon">
          <Icon name="truck" size={18} />
        </span>
        <span className="grow">
          <b>{t('Мои машины')}</b>
          <div className="muted small">{vehicles.data ? t('{n} шт.', { n: vehicles.data.length }) : ' '}</div>
        </span>
        <Icon name="chevronRight" size={18} className="chev" />
      </Link>
    </div>
  );
}
