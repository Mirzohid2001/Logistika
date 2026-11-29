import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Ads, type CreateAdInput } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import CitySelect from '../../components/CitySelect';
import { BackHeader, ErrorBox, toast } from '../../components/ui';
import { BODY_TYPES, CARGO_CATEGORIES } from '../../format';
import { haptic } from '../../telegram';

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

export default function CreateAd() {
  const navigate = useNavigate();
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const set = <K extends keyof typeof initial>(key: K, value: (typeof initial)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const valid =
    form.title.trim() &&
    Number(form.weight) > 0 &&
    Number(form.proposed_cost) > 0 &&
    form.departure_city &&
    form.destination_city &&
    form.departure_address.trim() &&
    form.destination_address.trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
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
      };
      const ad = await Ads.create(body);
      haptic('success');
      toast('Груз опубликован');
      navigate(`/ads/${ad.id}`, { replace: true });
    } catch (err) {
      haptic('error');
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const balanceIssue = error instanceof ApiError && error.code === 'insufficient_balance';

  return (
    <form className="page" onSubmit={submit}>
      <BackHeader title="Новый груз" />

      <div className="section-title">Маршрут</div>
      <div className="card">
        <label className="field">
          <span>Откуда</span>
          <CitySelect value={form.departure_city} onChange={(v) => set('departure_city', v)} />
        </label>
        <label className="field">
          <span>Адрес погрузки</span>
          <input
            className="input"
            value={form.departure_address}
            onChange={(e) => set('departure_address', e.target.value)}
            placeholder="Улица, дом, ориентир"
          />
        </label>
        <label className="field">
          <span>Куда</span>
          <CitySelect value={form.destination_city} onChange={(v) => set('destination_city', v)} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>Адрес выгрузки</span>
          <input
            className="input"
            value={form.destination_address}
            onChange={(e) => set('destination_address', e.target.value)}
            placeholder="Улица, дом, ориентир"
          />
        </label>
      </div>

      <div className="section-title">Груз</div>
      <div className="card">
        <label className="field">
          <span>Что везём</span>
          <input
            className="input"
            value={form.title}
            maxLength={200}
            onChange={(e) => set('title', e.target.value)}
            placeholder="Например: 20 паллет кирпича"
          />
        </label>
        <div className="two">
          <label className="field">
            <span>Вес, кг</span>
            <input
              className="input"
              inputMode="decimal"
              value={form.weight}
              onChange={(e) => set('weight', e.target.value.replace(',', '.'))}
            />
          </label>
          <label className="field">
            <span>Объём, м³</span>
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
            <span>Категория</span>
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
            <span>Кузов</span>
            <select
              className="input"
              value={form.required_body_type}
              onChange={(e) => set('required_body_type', e.target.value)}
            >
              <option value="">Любой</option>
              {Object.entries(BODY_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>Дата погрузки</span>
          <input
            className="input"
            type="datetime-local"
            value={form.pickup_window_start}
            onChange={(e) => set('pickup_window_start', e.target.value)}
          />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>Комментарий</span>
          <textarea
            className="input"
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </label>
      </div>

      <div className="section-title">Цена</div>
      <div className="card">
        <div className="two">
          <label className="field" style={{ marginBottom: 0 }}>
            <span>Ваша цена</span>
            <input
              className="input"
              inputMode="decimal"
              value={form.proposed_cost}
              onChange={(e) => set('proposed_cost', e.target.value.replace(/[^\d.]/g, ''))}
            />
          </label>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>Валюта</span>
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
        <p className="muted small" style={{ margin: '8px 4px 0' }}>
          Сумма резервируется на вашем балансе заказов до выбора водителя.
        </p>
      </div>

      <div className="section-title">Получатель (необязательно)</div>
      <div className="card">
        <div className="two">
          <label className="field" style={{ marginBottom: 0 }}>
            <span>Имя</span>
            <input
              className="input"
              value={form.receiver_name}
              onChange={(e) => set('receiver_name', e.target.value)}
            />
          </label>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>Телефон</span>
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
            Недостаточно средств. Проверьте балансы в <Link to="/profile">профиле</Link>.
          </div>
        )}
        <button className="btn block" disabled={!valid || busy}>
          {busy ? 'Публикуем…' : 'Опубликовать груз'}
        </button>
      </div>
    </form>
  );
}
