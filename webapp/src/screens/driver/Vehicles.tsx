import { useEffect, useRef, useState } from 'react';
import { Vehicles as VehiclesApi, type VehicleInput } from '../../api/endpoints';
import type { Vehicle } from '../../api/types';
import { BackHeader, Empty, ErrorBox, SkeletonList, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { BODY_TYPES, weight } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t } from '../../i18n';

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: t('На проверке'), tone: 'warning' },
  approved: { label: t('Проверена'), tone: 'success' },
  rejected: { label: t('Отклонена'), tone: 'danger' },
};

const EMPTY: VehicleInput = {
  make: '',
  model: '',
  number: '',
  cargo_volume: '',
  load_capacity: '',
  body_type: 'tent',
  has_adr: false,
  is_reefer: false,
  is_heavy_haul: false,
  photos: [],
  removePhotos: [],
};

const MAX_PHOTOS = 8;

/** Existing angles of a vehicle; older API responses only have the cover. */
function vehiclePhotos(v: Vehicle): { id: number | null; url: string }[] {
  if (v.photos && v.photos.length) return v.photos;
  return v.photo ? [{ id: null, url: v.photo }] : [];
}

function fromVehicle(v: Vehicle): VehicleInput {
  return {
    make: v.make,
    model: v.model,
    number: v.number,
    cargo_volume: String(v.cargo_volume ?? ''),
    load_capacity: String(v.load_capacity ?? ''),
    body_type: v.body_type || 'tent',
    has_adr: v.has_adr,
    is_reefer: v.is_reefer,
    is_heavy_haul: v.is_heavy_haul,
    photos: [],
    removePhotos: [],
  };
}

export default function Vehicles() {
  const list = useAsync(() => VehiclesApi.list());
  const [editingId, setEditingId] = useState<number | 'new' | null>(null);
  const [form, setForm] = useState<VehicleInput>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const photoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingId === null || editingId === 'new') return;
    const v = list.data?.find((x) => x.id === editingId);
    if (v) setForm(fromVehicle(v));
  }, [editingId, list.data]);

  const set = <K extends keyof VehicleInput>(k: K, v: VehicleInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const editing = typeof editingId === 'number' ? list.data?.find((x) => x.id === editingId) : undefined;
  const removed = form.removePhotos ?? [];
  const kept = editing ? vehiclePhotos(editing).filter((p) => p.id === null || !removed.includes(p.id)) : [];
  const added = form.photos ?? [];
  const photoCount = kept.length + added.length;

  // Telegram's Android WebView returns one file per pick, so picks add up.
  const pickPhotos = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const merged = [...added];
    for (const f of Array.from(files)) {
      if (!merged.some((m) => m.name === f.name && m.size === f.size)) merged.push(f);
    }
    const room = MAX_PHOTOS - kept.length;
    if (merged.length > room) toast(t('У машины может быть до {n} фото', { n: MAX_PHOTOS }));
    set('photos', merged.slice(0, Math.max(room, 0)));
    if (photoRef.current) photoRef.current.value = '';
  };
  const valid =
    form.make.trim() && form.model.trim() && form.number.trim() && Number(form.cargo_volume) > 0 && Number(form.load_capacity) > 0;

  const startCreate = () => {
    setForm(EMPTY);
    setEditingId('new');
    setError(null);
  };

  const startEdit = (v: Vehicle) => {
    setForm(fromVehicle(v));
    setEditingId(v.id);
    setError(null);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload = { ...form, number: form.number.trim().toUpperCase() };
      if (editingId === 'new') {
        await VehiclesApi.create(payload);
        toast(t('Машина добавлена и отправлена на проверку'));
      } else if (typeof editingId === 'number') {
        await VehiclesApi.update(editingId, payload);
        toast(t('Машина обновлена'));
      }
      haptic('success');
      setForm(EMPTY);
      setEditingId(null);
      list.reload();
    } catch (e) {
      setError(e);
      haptic('error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    if (!(await confirmDialog(t('Удалить машину?')))) return;
    try {
      await VehiclesApi.remove(id);
      if (editingId === id) setEditingId(null);
      list.reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось удалить'));
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Мои машины')} />
      <ErrorBox error={list.error} />
      {list.loading ? (
        <SkeletonList count={2} avatar />
      ) : (list.data ?? []).length === 0 && editingId === null ? (
        <Empty icon="truck">{t('Машин пока нет. Добавьте машину, чтобы видеть подходящие грузы.')}</Empty>
      ) : (
        list.data!.map((v) => {
          const st = STATUS[v.verification_status] ?? { label: v.verification_status, tone: 'muted' };
          return (
            <div key={v.id} className="card row item-row">
              {v.photo ? (
                <img src={v.photo} alt="" className="vehicle-photo" />
              ) : (
                <div className="vehicle-photo placeholder">
                  <Icon name="truck" size={28} />
                </div>
              )}
              <div className="grow">
                <b>
                  {v.make} {v.model}
                </b>
                <div className="muted small">
                  {v.number} · {BODY_TYPES[v.body_type ?? ''] ?? v.body_type ?? '—'}
                </div>
                <div className="muted small">
                  {weight(v.load_capacity)} · {t('{n} м³', { n: Number(v.cargo_volume) })}
                  {v.has_adr ? ' · ADR' : ''}
                  {v.is_reefer ? ` · ${t('реф')}` : ''}
                </div>
                {vehiclePhotos(v).length > 1 && (
                  <div className="muted small">{t('{n} фото', { n: vehiclePhotos(v).length })}</div>
                )}
                <span className={`badge ${st.tone}`}>{st.label}</span>
              </div>
              <button className="btn icon ghost" aria-label={t('Изменить')} onClick={() => startEdit(v)}>
                <Icon name="settings" size={18} />
              </button>
              <button className="btn icon ghost" aria-label={t('Удалить')} onClick={() => remove(v.id)}>
                <Icon name="trash" size={18} />
              </button>
            </div>
          );
        })
      )}

      {editingId !== null ? (
        <div className="card" style={{ marginTop: 10 }}>
          <b>{editingId === 'new' ? t('Новая машина') : t('Редактировать машину')}</b>
          <div className="two" style={{ marginTop: 10 }}>
            <label className="field">
              <span>{t('Марка')}</span>
              <input className="input" value={form.make} onChange={(e) => set('make', e.target.value)} placeholder="MAN" />
            </label>
            <label className="field">
              <span>{t('Модель')}</span>
              <input className="input" value={form.model} onChange={(e) => set('model', e.target.value)} placeholder="TGX" />
            </label>
          </div>
          <label className="field">
            <span>{t('Госномер')}</span>
            <input className="input" value={form.number} onChange={(e) => set('number', e.target.value)} placeholder="01A123BC" />
          </label>
          <div className="two">
            <label className="field">
              <span>{t('Грузоподъёмность, кг')}</span>
              <input
                className="input"
                inputMode="decimal"
                value={form.load_capacity}
                onChange={(e) => set('load_capacity', e.target.value.replace(',', '.'))}
              />
            </label>
            <label className="field">
              <span>{t('Объём кузова, м³')}</span>
              <input
                className="input"
                inputMode="decimal"
                value={form.cargo_volume}
                onChange={(e) => set('cargo_volume', e.target.value.replace(',', '.'))}
              />
            </label>
          </div>
          <label className="field">
            <span>{t('Тип кузова')}</span>
            <select className="input" value={form.body_type} onChange={(e) => set('body_type', e.target.value)}>
              {Object.entries(BODY_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={form.has_adr} onChange={(e) => set('has_adr', e.target.checked)} />
            {t('Допуск ADR (опасные грузы)')}
          </label>
          <label className="check">
            <input type="checkbox" checked={form.is_reefer} onChange={(e) => set('is_reefer', e.target.checked)} />
            {t('Рефрижератор')}
          </label>
          <label className="check">
            <input type="checkbox" checked={form.is_heavy_haul} onChange={(e) => set('is_heavy_haul', e.target.checked)} />
            {t('Тяжеловоз')}
          </label>
          <div className="field" style={{ marginTop: 8 }}>
            <span>{t('Фото машины')}</span>
            <div className="muted small">
              {t('Спереди, сбоку, сзади и кузов. До {n} фото.', { n: MAX_PHOTOS })}
            </div>
          </div>
          <input
            ref={photoRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(e) => pickPhotos(e.target.files)}
          />
          {photoCount > 0 && (
            <div className="thumbs">
              {kept.map((p) => (
                <div className="thumb" key={`old-${p.id ?? p.url}`}>
                  <img src={p.url} alt="" />
                  {p.id !== null && (
                    <button
                      type="button"
                      className="thumb-remove"
                      aria-label={t('Удалить')}
                      onClick={() => set('removePhotos', [...removed, p.id as number])}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {added.map((f, i) => (
                <div className="thumb" key={`new-${f.name}-${f.size}`}>
                  <img src={URL.createObjectURL(f)} alt={f.name} />
                  <button
                    type="button"
                    className="thumb-remove"
                    aria-label={t('Удалить')}
                    onClick={() => set('photos', added.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          <button
            className="btn secondary block"
            style={{ marginTop: 8 }}
            onClick={() => photoRef.current?.click()}
            disabled={photoCount >= MAX_PHOTOS}
          >
            {photoCount ? t('Добавить ещё фото ({n}/{max})', { n: photoCount, max: MAX_PHOTOS }) : t('Добавить фото машины')}
          </button>
          <ErrorBox error={error} />
          <div className="btn-row">
            <button className="btn ghost" onClick={() => setEditingId(null)}>
              {t('Отмена')}
            </button>
            <button className="btn" disabled={busy || !valid} onClick={save}>
              {busy ? t('Сохранение…') : t('Сохранить')}
            </button>
          </div>
        </div>
      ) : (
        <button className="btn block" style={{ marginTop: 14 }} onClick={startCreate}>
          {t('Добавить машину')}
        </button>
      )}
    </div>
  );
}
