import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ads, Orders, Vehicles } from '../../api/endpoints';
import type { Advertisement, Order } from '../../api/types';
import AdCard, { RouteLine } from '../../components/AdCard';
import CitySelect from '../../components/CitySelect';
import Icon from '../../components/Icon';
import { Empty, ErrorBox, PageHeader, SkeletonList, Spinner, useAsync } from '../../components/ui';
import { CARGO_CATEGORIES, ORDER_STATUS } from '../../format';
import { useAuth } from '../../auth';
import { t } from '../../i18n';

type Sort = 'new' | 'expensive' | 'cheap';
interface Filters {
  from: number | '';
  to: number | '';
  category: string;
  sort: Sort;
}

const FILTERS_KEY = 'lg.driverFeed.filters';
const DEFAULT_FILTERS: Filters = { from: '', to: '', category: '', sort: 'new' };
/** Reload the feed when the driver comes back to the app after this long. */
const STALE_MS = 60_000;

export function loadFilters(): Filters {
  try {
    const raw = localStorage.getItem(FILTERS_KEY);
    if (!raw) return DEFAULT_FILTERS;
    const saved = JSON.parse(raw) as Partial<Filters>;
    return {
      from: typeof saved.from === 'number' ? saved.from : '',
      to: typeof saved.to === 'number' ? saved.to : '',
      category: typeof saved.category === 'string' ? saved.category : '',
      sort: saved.sort === 'expensive' || saved.sort === 'cheap' ? saved.sort : 'new',
    };
  } catch {
    return DEFAULT_FILTERS;
  }
}

function saveFilters(f: Filters) {
  try {
    localStorage.setItem(FILTERS_KEY, JSON.stringify(f));
  } catch {
    /* storage unavailable: filters just won't persist */
  }
}

/** Driver home: the cargo feed first, with the current trip and any setup steps above it. */
export default function FindCargo() {
  const [filters, setFilters] = useState<Filters>(loadFilters);
  const [items, setItems] = useState<Advertisement[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const loadedAt = useRef(0);

  const update = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    saveFilters(next);
  };

  const load = async (nextPage: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await Ads.search({
        city_from: filters.from,
        city_to: filters.to,
        cargo_category: filters.category,
        ...(filters.sort === 'new' ? { date: 'new' } : { price: filters.sort }),
        page: nextPage,
        page_size: 20,
      });
      setItems((prev) => (nextPage === 1 ? res.results : [...prev, ...res.results]));
      setHasMore(Boolean(res.next));
      setPage(nextPage);
      if (nextPage === 1) loadedAt.current = Date.now();
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    void load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.from, filters.to, filters.category, filters.sort]);

  // Coming back to the Mini App after a while: show fresh cargo without a manual refresh.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > STALE_MS) {
        void loadRef.current(1);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const filtered = filters.from !== '' || filters.to !== '' || filters.category !== '';

  return (
    <div className="page">
      <PageHeader
        title={t('Грузы')}
        action={
          <button
            className="btn ghost icon"
            onClick={() => void load(1)}
            disabled={loading}
            aria-label={t('Обновить')}
          >
            <Icon name="refresh" size={20} />
          </button>
        }
      />

      <ActiveTrip />
      <SetupSteps />

      <div className="two" style={{ marginBottom: 12 }}>
        <CitySelect value={filters.from} onChange={(v) => update({ from: v })} placeholder={t('Откуда: все')} allowEmpty />
        <CitySelect value={filters.to} onChange={(v) => update({ to: v })} placeholder={t('Куда: все')} allowEmpty />
      </div>
      <div className="chips">
        {(
          [
            ['new', t('Новые')],
            ['expensive', t('Дороже')],
            ['cheap', t('Дешевле')],
          ] as [Sort, string][]
        ).map(([k, label]) => (
          <button key={k} className={`chip ${filters.sort === k ? 'active' : ''}`} onClick={() => update({ sort: k })}>
            {label}
          </button>
        ))}
      </div>
      <div className="chips" style={{ marginTop: 8 }}>
        <button className={`chip ${!filters.category ? 'active' : ''}`} onClick={() => update({ category: '' })}>
          {t('Все')}
        </button>
        {Object.entries(CARGO_CATEGORIES).map(([k, v]) => (
          <button
            key={k}
            className={`chip ${filters.category === k ? 'active' : ''}`}
            onClick={() => update({ category: k })}
          >
            {v}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {items.map((ad) => (
        <AdCard key={ad.id} ad={ad} />
      ))}
      {loading ? (
        items.length === 0 ? <SkeletonList /> : <Spinner />
      ) : items.length === 0 ? (
        <Empty
          icon="search"
          action={
            filtered ? (
              <button className="btn secondary" onClick={() => update({ from: '', to: '', category: '' })}>
                {t('Сбросить фильтры')}
              </button>
            ) : undefined
          }
        >
          {filtered ? t('Подходящих грузов нет. Попробуйте изменить фильтры.') : t('Пока нет новых грузов')}
        </Empty>
      ) : (
        hasMore && (
          <button className="btn secondary block" style={{ marginTop: 12 }} onClick={() => load(page + 1)}>
            {t('Показать ещё')}
          </button>
        )
      )}
    </div>
  );
}

/** The trip in progress, pinned above the feed so the driver never has to look for it. */
function ActiveTrip() {
  const active = useAsync(() => Orders.list('active'), []);
  const orders = active.data?.results ?? [];
  if (orders.length === 0) return null;
  const o: Order = orders[0];
  const st = ORDER_STATUS[o.status.code] ?? { label: o.status.name, tone: '' };
  return (
    <Link to={`/orders/${o.id}`} className="card link active-trip">
      <div className="card-head">
        <b>{t('Текущий рейс')}</b>
        <span className={`badge ${st.tone}`}>{st.label}</span>
      </div>
      {o.advertisement && <RouteLine ad={o.advertisement} />}
      {orders.length > 1 && (
        <div className="muted small mt-1">{t('И ещё {n} в «Заказах»', { n: orders.length - 1 })}</div>
      )}
    </Link>
  );
}

/** What is still missing before the driver can bid. Hidden once everything is done. */
function SetupSteps() {
  const { user } = useAuth();
  const vehicles = useAsync(() => Vehicles.list(), []);
  if (!user || !vehicles.data) return null;

  const status = user.verification_status;
  const hasVehicle = vehicles.data.length > 0;
  if (status === 'approved' && hasVehicle) return null;

  const docs =
    status === 'pending'
      ? { done: true, label: t('Документы на проверке'), hint: t('Обычно до суток. Грузы уже можно смотреть.') }
      : status === 'rejected'
        ? { done: false, label: t('Документы отклонены'), hint: t('Загрузите чёткие фото заново') }
        : status === 'approved'
          ? { done: true, label: t('Документы проверены'), hint: '' }
          : { done: false, label: t('Загрузите документы'), hint: t('Паспорт и водительское удостоверение') };

  return (
    <div className="card setup-steps">
      <b>{t('Чтобы делать ставки')}</b>
      <SetupStep to="/documents" done={docs.done} label={docs.label} hint={docs.hint} />
      <SetupStep
        to="/vehicles"
        done={hasVehicle}
        label={hasVehicle ? t('Машина добавлена') : t('Добавьте машину')}
        hint={hasVehicle ? '' : t('Госномер, тип кузова и грузоподъёмность')}
      />
    </div>
  );
}

function SetupStep({ to, done, label, hint }: { to: string; done: boolean; label: string; hint: string }) {
  const body = (
    <>
      <span className={`step-mark ${done ? 'done' : ''}`} aria-hidden="true">
        {done ? <Icon name="check" size={14} strokeWidth={3} /> : null}
      </span>
      <span className="grow">
        <span className="step-label">{label}</span>
        {hint && <span className="muted small step-hint">{hint}</span>}
      </span>
      {!done && <Icon name="chevronRight" size={18} />}
    </>
  );
  return done ? (
    <div className="setup-step">{body}</div>
  ) : (
    <Link to={to} className="setup-step todo">
      {body}
    </Link>
  );
}
