import { useState } from 'react';
import { Link } from 'react-router-dom';
import CitySelect from '../../components/CitySelect';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { date } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t } from '../../i18n';
import { MatchingApi, type DriverAvailability, type DriverLane } from './api';
import { WEEKDAYS, hourLabel } from './shared';

const HOURS = Array.from({ length: 24 }, (_, i) => i);

const EFFECTIVE: Record<string, { label: string; tone: string }> = {
  available: { label: t('Свободен — ищу груз'), tone: 'success' },
  busy: { label: t('Занят'), tone: 'muted' },
  scheduled: { label: t('Освобожусь позже'), tone: 'warning' },
  on_trip: { label: t('В рейсе — нужен обратный груз'), tone: '' },
};

function laneTime(lane: DriverLane) {
  const from = hourLabel(lane.time_from_hour);
  const to = hourLabel(lane.time_to_hour);
  return from || to ? `${from || '…'} – ${to || '…'}` : t('Любое время');
}

function AvailabilityCard() {
  const { data, error, loading, setData } = useAsync(() => MatchingApi.availability());
  const [busy, setBusy] = useState(false);

  const save = async (body: Parameters<typeof MatchingApi.updateAvailability>[0], okText?: string) => {
    setBusy(true);
    try {
      const next: DriverAvailability = await MatchingApi.updateAvailability(body);
      setData(next);
      haptic('success');
      if (okText) toast(okText);
    } catch (e) {
      haptic('error');
      toast(e instanceof Error ? e.message : t('Не удалось сохранить'));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  const eff = EFFECTIVE[data.effective] ?? { label: data.effective, tone: 'muted' };

  return (
    <div className="card">
      <div className="row between">
        <b>{t('Текущий статус')}</b>
        <span className={`badge ${eff.tone}`}>{eff.label}</span>
      </div>
      {data.status === 'scheduled' && data.available_from && (
        <div className="muted small" style={{ marginTop: 4 }}>
          {t('Свободен с {date}', { date: date(data.available_from, true) })}
        </div>
      )}
      <div className="chips dx-chips-wrap" style={{ marginTop: 10 }}>
        <button
          className={`chip dx-chip-plain ${data.status === 'available' ? 'active' : ''}`}
          disabled={busy}
          onClick={() => save({ status: 'available' })}
        >
          {t('Свободен')}
        </button>
        <button
          className={`chip dx-chip-plain ${data.status === 'busy' ? 'active' : ''}`}
          disabled={busy}
          onClick={() => save({ status: 'busy' })}
        >
          {t('Занят')}
        </button>
        <button
          className={`chip dx-chip-plain ${data.status === 'scheduled' ? 'active' : ''}`}
          disabled={busy}
          onClick={() =>
            save({ status: 'scheduled', available_from: new Date(Date.now() + 2 * 3600_000).toISOString() })
          }
        >
          {t('Свободен через 2 часа')}
        </button>
      </div>
      <label className="field" style={{ margin: '4px 0 0' }}>
        <span>{t('Текущий город — грузы отсюда показываются первыми')}</span>
        <CitySelect
          value={data.current_city_id ?? ''}
          allowEmpty
          placeholder={t('Не указан')}
          onChange={(id) => save({ current_city: id === '' ? null : id }, t('Текущий город сохранён'))}
        />
      </label>
    </div>
  );
}

function AddLaneForm({ onAdded }: { onAdded: () => void }) {
  const [from, setFrom] = useState<number | ''>('');
  const [to, setTo] = useState<number | ''>('');
  const [days, setDays] = useState<number[]>([1]);
  const [timeFrom, setTimeFrom] = useState('');
  const [timeTo, setTimeTo] = useState('');
  const [backhaul, setBackhaul] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const toggleDay = (d: number) =>
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));

  const submit = async () => {
    if (from === '' || to === '') return setError(t('Выберите два города'));
    if (from === to) return setError(t('Города отправления и назначения должны различаться'));
    setBusy(true);
    setError(null);
    try {
      await MatchingApi.createLane({
        departure_city: from,
        destination_city: to,
        weekdays: days,
        include_backhaul: backhaul,
        time_from_hour: timeFrom === '' ? null : Number(timeFrom),
        time_to_hour: timeTo === '' ? null : Number(timeTo),
      });
      haptic('success');
      toast(t('Направление добавлено'));
      setFrom('');
      setTo('');
      setTimeFrom('');
      setTimeTo('');
      onAdded();
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const hourSelect = (value: string, onChange: (v: string) => void, label: string) => (
    <label className="field">
      <span>{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('Любое')}</option>
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {hourLabel(h)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="card">
      <div className="two">
        <label className="field">
          <span>{t('Откуда')}</span>
          <CitySelect value={from} onChange={setFrom} />
        </label>
        <label className="field">
          <span>{t('Куда')}</span>
          <CitySelect value={to} onChange={setTo} />
        </label>
      </div>
      <div className="field">
        <span>{t('Дни (пусто — любой день)')}</span>
        <div className="chips dx-chips-wrap" style={{ marginBottom: 0 }}>
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <button
              key={d}
              className={`chip dx-chip-plain ${days.includes(d) ? 'active' : ''}`}
              aria-pressed={days.includes(d)}
              onClick={() => toggleDay(d)}
            >
              {WEEKDAYS[d]}
            </button>
          ))}
        </div>
      </div>
      <div className="two">
        {hourSelect(timeFrom, setTimeFrom, t('Время с'))}
        {hourSelect(timeTo, setTimeTo, t('Время до'))}
      </div>
      <label className="check">
        <input type="checkbox" checked={backhaul} onChange={(e) => setBackhaul(e.target.checked)} />
        <span>{t('Плюс обратный груз')}</span>
      </label>
      <ErrorBox error={error} />
      <button className="btn block" disabled={busy} onClick={submit}>
        {busy ? t('Сохранение…') : t('Добавить направление')}
      </button>
    </div>
  );
}

export default function Lanes() {
  const { data, error, loading, reload, setData } = useAsync(() => MatchingApi.lanes());
  const [pending, setPending] = useState<number | null>(null);
  const lanes = data?.lanes ?? [];

  const update = async (lane: DriverLane, body: Parameters<typeof MatchingApi.updateLane>[1]) => {
    setPending(lane.id);
    try {
      const next = await MatchingApi.updateLane(lane.id, body);
      setData({ lanes: lanes.map((l) => (l.id === lane.id ? next : l)) });
      haptic('light');
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось сохранить'));
    } finally {
      setPending(null);
    }
  };

  const remove = async (lane: DriverLane) => {
    if (!(await confirmDialog(t('Удалить направление {from} → {to}?', { from: lane.departure_city, to: lane.destination_city }))))
      return;
    setPending(lane.id);
    try {
      await MatchingApi.removeLane(lane.id);
      setData({ lanes: lanes.filter((l) => l.id !== lane.id) });
      toast(t('Направление удалено'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось удалить'));
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Направления')} />
      <p className="muted small" style={{ margin: '0 4px 12px' }}>
        {t('Постоянные маршруты, например Ташкент — Самарканд по понедельникам. По ним подбираются подходящие грузы.')}
      </p>

      <AvailabilityCard />

      <div className="section-title">{t('Новое направление')}</div>
      <AddLaneForm onAdded={reload} />

      <div className="section-title row between">
        <span>{t('Мои направления')}</span>
        <Link to="/matches" className="btn ghost">
          {t('Подходящие грузы')}
          <Icon name="chevronRight" size={16} />
        </Link>
      </div>
      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <ErrorBox error={error} />
      ) : lanes.length === 0 ? (
        <Empty>{t('Направлений пока нет')}</Empty>
      ) : (
        lanes.map((lane) => (
          <div key={lane.id} className="card" style={lane.is_active ? undefined : { opacity: 0.7 }}>
            <div className="row between">
              <div className="route ellipsis grow">
                {lane.departure_city || '—'}
                <span className="arrow">→</span>
                {lane.destination_city || '—'}
              </div>
              {!lane.is_active && <span className="badge warning">{t('Выключено')}</span>}
            </div>
            <div className="meta">
              <span>{lane.weekdays.length ? lane.weekdays.map((d) => WEEKDAYS[d] ?? d).join(', ') : t('Любой день')}</span>
              <span>{laneTime(lane)}</span>
              <span>{lane.include_backhaul ? t('Плюс обратный груз') : t('Только туда')}</span>
            </div>
            <div className="dx-actions">
              <button
                className="btn secondary"
                disabled={pending === lane.id}
                onClick={() => update(lane, { include_backhaul: !lane.include_backhaul })}
              >
                {lane.include_backhaul ? t('Только туда') : t('Плюс обратный груз')}
              </button>
              <button
                className="btn secondary"
                disabled={pending === lane.id}
                onClick={() => update(lane, { is_active: !lane.is_active })}
              >
                {lane.is_active ? t('Пауза') : t('Включить')}
              </button>
              <button className="btn danger" disabled={pending === lane.id} onClick={() => remove(lane)}>
                {t('Удалить')}
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
