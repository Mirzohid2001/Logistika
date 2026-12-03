import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Ads, type CreateAdInput } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import CitySelect from '../../components/CitySelect';
import PointPicker, { type Point } from '../../components/PointPicker';
import PriceHint from '../../components/PriceHint';
import { BackHeader, ErrorBox, Spinner, toast } from '../../components/ui';
import { BODY_TYPES, CARGO_CATEGORIES } from '../../format';
import { haptic } from '../../telegram';
import { t } from '../../i18n';

const initial = {
  title: '',
  description: '',
  weight: '',
  volume_m3: '',
  proposed_cost: '',
  currency: 'UZS' as 'UZS' | 'USD',
  cargo_category: 'general',
  required_body_type: '',
  departure_city: '' as number | '',
  destination_city: '' as number | '',
  departure_address: '',
  destination_address: '',
  pickup_window_start: '',
  receiver_name: '',
  receiver_phone: '',
};

function toLocalInput(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CreateAd() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const [form, setForm] = useState(initial);
  const [pickup, setPickup] = useState<Point | null>(null);
  const [delivery, setDelivery] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(editing);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const ad = await Ads.get(id);
        if (cancelled) return;
        setForm({
          title: ad.title || '',
          description: ad.description || '',
          weight: String(ad.weight ?? ''),
          volume_m3: ad.volume_m3 != null ? String(ad.volume_m3) : '',
          proposed_cost: ad.proposed_cost != null ? String(ad.proposed_cost) : '',
          currency: ad.currency || 'UZS',
          cargo_category: ad.cargo_category || 'general',
          required_body_type: ad.required_body_type || '',
          departure_city: ad.departure_city?.id ?? '',
          destination_city: ad.destination_city?.id ?? '',
          departure_address: ad.departure_address || '',
          destination_address: ad.destination_address || '',
          pickup_window_start: toLocalInput(ad.pickup_window_start),
          receiver_name: ad.receiver_name || '',
          receiver_phone: ad.receiver_phone || '',
        });
        const stops = ad.route_stops ?? [];
        const p = stops.find((s) => s.stop_type === 'pickup');
        const d = stops.find((s) => s.stop_type === 'delivery');
        if (p?.lat != null && p?.lng != null) setPickup({ lat: Number(p.lat), lng: Number(p.lng) });
        if (d?.lat != null && d?.lng != null) setDelivery({ lat: Number(d.lat), lng: Number(d.lng) });
      } catch (e) {
        if (!cancelled) setError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const set = <K extends keyof typeof initial>(key: K, value: (typeof initial)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const valid =
    form.title.trim() &&
    Number(form.weight) > 0 &&
    Number(form.proposed_cost) > 0 &&
    form.departure_city &&
    form.destination_city &&
    form.departure_address.trim() &&
    form.destination_address.trim() &&
    pickup &&
    delivery;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || !pickup || !delivery) return;
    setBusy(true);
    setError(null);
    try {
      const body: CreateAdInput = {
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        weight: form.weight,
        volume_m3: form.volume_m3 || undefined,
        proposed_cost: form.proposed_cost,
        currency: form.currency,
        cargo_category: form.cargo_category,
        required_body_type: form.required_body_type || undefined,
        departure_city: Number(form.departure_city),
        destination_city: Number(form.destination_city),
        departure_address: form.departure_address.trim(),
        destination_address: form.destination_address.trim(),
        pickup_window_start: form.pickup_window_start
          ? new Date(form.pickup_window_start).toISOString()
          : undefined,
        receiver_name: form.receiver_name.trim() || undefined,
        receiver_phone: form.receiver_phone.trim() || undefined,
        route_stops: [
          { sequence: 1, stop_type: 'pickup', label: 'Pickup', address: form.departure_address.trim(), ...pickup },
          { sequence: 2, stop_type: 'delivery', label: 'Delivery', address: form.destination_address.trim(), ...delivery },
        ],
      };
      const ad = editing ? await Ads.update(id!, body) : await Ads.create(body);
      haptic('success');
      toast(editing ? t('Груз обновлён') : t('Груз опубликован'));
      navigate(`/ads/${ad.id}`, { replace: true });
    } catch (err) {
      haptic('error');
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const balanceIssue = error instanceof ApiError && error.code === 'insufficient_balance';
  const [balanceBefore, balanceAfter] = t('Недостаточно средств. Проверьте балансы в {link}.').split('{link}');

  if (loading) return <Spinner />;

  return (
    <form className="page" onSubmit={submit}>
      <BackHeader title={editing ? t('Редактировать груз') : t('Новый груз')} />

      <div className="section-title">{t('Маршрут')}</div>
      <div className="card">
        <label className="field">
          <span>{t('Откуда')}</span>
          <CitySelect value={form.departure_city} onChange={(v) => set('departure_city', v)} />
        </label>
        <label className="field">
          <span>{t('Адрес погрузки')}</span>
          <input
            className="input"
            value={form.departure_address}
            onChange={(e) => set('departure_address', e.target.value)}
            placeholder={t('Улица, дом, ориентир')}
          />
        </label>
        <PointPicker cityId={form.departure_city} value={pickup} onChange={setPickup} color="#2E7D32" />
        <label className="field">
          <span>{t('Куда')}</span>
          <CitySelect value={form.destination_city} onChange={(v) => set('destination_city', v)} />
        </label>
        <label className="field">
          <span>{t('Адрес выгрузки')}</span>
          <input
            className="input"
            value={form.destination_address}
            onChange={(e) => set('destination_address', e.target.value)}
            placeholder={t('Улица, дом, ориентир')}
          />
        </label>
        <PointPicker cityId={form.destination_city} value={delivery} onChange={setDelivery} color="#C62828" />
      </div>

      <div className="section-title">{t('Груз')}</div>
      <div className="card">
        <label className="field">
          <span>{t('Что везём')}</span>
          <input
            className="input"
            value={form.title}
            maxLength={200}
            onChange={(e) => set('title', e.target.value)}
            placeholder={t('Например: 20 паллет кирпича')}
          />
        </label>
        <div className="two">
          <label className="field">
            <span>{t('Вес, кг')}</span>
            <input
              className="input"
              inputMode="decimal"
              value={form.weight}
              onChange={(e) => set('weight', e.target.value.replace(',', '.'))}
            />
          </label>
          <label className="field">
            <span>{t('Объём, м³')}</span>
            <input
              className="input"
              inputMode="decimal"
              value={form.volume_m3}
              onChange={(e) => set('volume_m3', e.target.value.replace(',', '.'))}
            />
          </label>
        </div>
        <div className="two">
          <label className="field">
            <span>{t('Категория')}</span>
            <select
              className="input"
              value={form.cargo_category}
              onChange={(e) => set('cargo_category', e.target.value)}
            >
              {Object.entries(CARGO_CATEGORIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('Кузов')}</span>
            <select
              className="input"
              value={form.required_body_type}
              onChange={(e) => set('required_body_type', e.target.value)}
            >
              <option value="">{t('Любой')}</option>
              {Object.entries(BODY_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>{t('Дата погрузки')}</span>
          <input
            className="input"
            type="datetime-local"
            value={form.pickup_window_start}
            onChange={(e) => set('pickup_window_start', e.target.value)}
          />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>{t('Комментарий')}</span>
          <textarea
            className="input"
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </label>
      </div>

      <div className="section-title">{t('Цена')}</div>
      <div className="card">
        <div className="two">
          <label className="field" style={{ marginBottom: 0 }}>
            <span>{t('Ваша цена')}</span>
            <input
              className="input"
              inputMode="decimal"
              value={form.proposed_cost}
              onChange={(e) => set('proposed_cost', e.target.value.replace(/[^\d.]/g, ''))}
            />
          </label>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>{t('Валюта')}</span>
            <select
              className="input"
              value={form.currency}
              onChange={(e) => set('currency', e.target.value as 'UZS' | 'USD')}
            >
              <option value="UZS">UZS</option>
              <option value="USD">USD</option>
            </select>
          </label>
        </div>
        <PriceHint
          departureCity={form.departure_city}
          destinationCity={form.destination_city}
          weight={form.weight}
          currency={form.currency}
          onApply={(amount) => set('proposed_cost', amount)}
        />
        <p className="muted small" style={{ margin: '8px 4px 0' }}>
          {t('Сумма резервируется на вашем балансе заказов до выбора водителя.')}
        </p>
      </div>

      <div className="section-title">{t('Получатель (необязательно)')}</div>
      <div className="card">
        <div className="two">
          <label className="field" style={{ marginBottom: 0 }}>
            <span>{t('Имя')}</span>
            <input
              className="input"
              value={form.receiver_name}
              onChange={(e) => set('receiver_name', e.target.value)}
            />
          </label>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>{t('Телефон')}</span>
            <input
              className="input"
              type="tel"
              value={form.receiver_phone}
              onChange={(e) => set('receiver_phone', e.target.value)}
            />
          </label>
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <ErrorBox error={error} />
        {balanceIssue && (
          <div className="notice">
            {balanceBefore}
            <Link to="/profile">{t('профиле')}</Link>
            {balanceAfter}
          </div>
        )}
        {!valid && !busy && (
          <div className="notice" style={{ marginBottom: 10 }}>
            <b>{t('Заполните обязательные поля:')}</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, listStyle: 'disc' }}>
              {!form.title.trim() && <li>{t('Что везём')}</li>}
              {!(Number(form.weight) > 0) && <li>{t('Вес, кг')}</li>}
              {!(Number(form.proposed_cost) > 0) && <li>{t('Ваша цена')}</li>}
              {!form.departure_city && <li>{t('Откуда')}</li>}
              {!form.destination_city && <li>{t('Куда')}</li>}
              {!form.departure_address.trim() && <li>{t('Адрес погрузки')}</li>}
              {!form.destination_address.trim() && <li>{t('Адрес выгрузки')}</li>}
              {!pickup && <li>{t('Точка погрузки на карте')}</li>}
              {!delivery && <li>{t('Точка выгрузки на карте')}</li>}
            </ul>
          </div>
        )}
        <button className="btn block" disabled={!valid || busy}>
          {busy ? t('Сохранение…') : editing ? t('Сохранить изменения') : t('Опубликовать груз')}
        </button>
      </div>
    </form>
  );
}
