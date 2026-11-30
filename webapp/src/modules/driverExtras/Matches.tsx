import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { CARGO_CATEGORIES, money, weight } from '../../format';
import { t, tMap } from '../../i18n';
import { MatchingApi, type DriverMatch } from './api';

const REASONS: Record<string, string> = tMap({
  backhaul: 'Обратный груз',
  lane: 'Постоянный маршрут',
  lane_backhaul: 'Обратка маршрута',
  weekday: 'Этот день',
  time_slot: 'Подходит по времени',
  nearby: 'Рядом с вами',
  body: 'Тип кузова',
  adr: 'ADR',
  reefer: 'Рефрижератор',
  heavy: 'Тяжёлый груз',
  fits: 'Влезает',
  open_load: 'Открытое объявление',
});

const ANCHOR: Record<string, string> = tMap({
  active_destination: 'Подбор от города выгрузки текущего рейса',
  current_city: 'Подбор от вашего текущего города',
  last_destination: 'Подбор от города последней выгрузки',
});

type Mode = 'all' | 'backhaul';

function MatchCard({ m }: { m: DriverMatch }) {
  const reasons = (m.reasons?.length ? m.reasons : [m.match_reason || 'open_load']).filter(Boolean);
  return (
    <Link to={`/ads/${m.advertisement_id}`} className="card link">
      <div className="row between">
        <div className="grow">
          <div className="route ellipsis">
            {m.departure_city || '—'}
            <span className="arrow">→</span>
            {m.destination_city || '—'}
          </div>
          <div className="muted small ellipsis">{m.title || t('Груз')}</div>
        </div>
        <span className="dx-score" aria-label={t('Совпадение {score}%', { score: Number(m.match_score || 0) })}>
          {Number(m.match_score || 0)}%
        </span>
      </div>
      <div className="meta">
        <span>{weight(m.weight)}</span>
        {m.proposed_cost ? <span>{money(m.proposed_cost, m.currency === 'USD' ? 'USD' : 'UZS')}</span> : null}
        {m.cargo_category && <span>{CARGO_CATEGORIES[m.cargo_category] ?? m.cargo_category}</span>}
      </div>
      {reasons.length > 0 && (
        <div className="dx-reasons">
          {reasons.map((r) => (
            <span key={r} className={`badge ${r === 'backhaul' || r === 'lane_backhaul' ? 'success' : ''}`}>
              {REASONS[r] ?? r}
            </span>
          ))}
        </div>
      )}
    </Link>
  );
}

export default function Matches() {
  const [mode, setMode] = useState<Mode>('all');
  const { data, error, loading, reload } = useAsync(
    () => (mode === 'all' ? MatchingApi.matches(40) : MatchingApi.backhaul(40)),
    [mode],
  );
  const matches = data?.matches ?? [];
  const anchor = data?.anchor_reason ? ANCHOR[data.anchor_reason] : null;

  return (
    <div className="page">
      <BackHeader title={t('Подходящие грузы')} />
      <p className="muted small" style={{ margin: '0 4px 12px' }}>
        {t('Подбор по вашей машине, статусу и направлениям')}
      </p>
      <div className="chips">
        <button className={`chip ${mode === 'all' ? 'active' : ''}`} onClick={() => setMode('all')}>
          {t('Все')}
        </button>
        <button className={`chip ${mode === 'backhaul' ? 'active' : ''}`} onClick={() => setMode('backhaul')}>
          {t('Обратные грузы')}
        </button>
        <Link to="/lanes" className="chip">
          {t('Направления')}
          <Icon name="chevronRight" size={16} />
        </Link>
      </div>

      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <>
          <ErrorBox error={error} />
          <button className="btn secondary block" onClick={reload}>
            {t('Повторить')}
          </button>
        </>
      ) : (
        <>
          {anchor && <div className="muted small" style={{ margin: '0 4px 10px' }}>{anchor}</div>}
          {mode === 'all' && data && !data.vehicle && (
            <div className="notice">
              {t('Добавьте проверенный автомобиль — тогда подбор учтёт кузов и грузоподъёмность.')}{' '}
              <Link to="/vehicles">{t('Мой транспорт')}</Link>
            </div>
          )}
          {mode === 'all' && data && data.lanes && data.lanes.length === 0 && (
            <div className="notice">
              {t('Укажите постоянные направления, чтобы получать более точный подбор.')}{' '}
              <Link to="/lanes">{t('Добавить')}</Link>
            </div>
          )}
          {matches.length === 0 ? (
            <Empty>{data && data.available === false
                ? t('Для обратного груза нужно направление или активный/завершённый заказ.')
                : t('Пока нет подходящих объявлений. Укажите статус и направления.')}</Empty>
          ) : (
            matches.map((m) => <MatchCard key={m.advertisement_id} m={m} />)
          )}
          {loading && <Spinner />}
        </>
      )}
    </div>
  );
}
