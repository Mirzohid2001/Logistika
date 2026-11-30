import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AdCard from '../../components/AdCard';
import CitySelect from '../../components/CitySelect';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { CARGO_CATEGORIES, date, money, weight } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t } from '../../i18n';
import { SavedSearchApi, type SavedSearch, type SavedSearchInput } from './api';
import { Switch, parseAmount } from './shared';

/** Human-readable filter summary of a saved search. */
function describe(s: SavedSearch): string[] {
  const parts: string[] = [];
  if (s.query) parts.push(`«${s.query}»`);
  if (s.departure_city || s.destination_city)
    parts.push(`${s.departure_city?.name ?? t('Любой город')} → ${s.destination_city?.name ?? t('Любой город')}`);
  const cat = s.filters?.cargo_category;
  if (typeof cat === 'string' && cat) parts.push(CARGO_CATEGORIES[cat] ?? cat);
  if (s.min_weight != null || s.max_weight != null)
    parts.push(
      `${t('Вес')}: ${s.min_weight != null ? weight(s.min_weight) : '0'} – ${s.max_weight != null ? weight(s.max_weight) : '∞'}`,
    );
  if (s.min_cost != null || s.max_cost != null)
    parts.push(
      `${t('Цена')}: ${s.min_cost != null ? money(s.min_cost) : '0'} – ${s.max_cost != null ? money(s.max_cost) : '∞'}`,
    );
  return parts;
}

function CreateForm({ onCreated, onCancel }: { onCreated: (s: SavedSearch) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState<number | ''>('');
  const [to, setTo] = useState<number | ''>('');
  const [category, setCategory] = useState('');
  const [minWeight, setMinWeight] = useState('');
  const [maxWeight, setMaxWeight] = useState('');
  const [minCost, setMinCost] = useState('');
  const [maxCost, setMaxCost] = useState('');
  const [alerts, setAlerts] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async () => {
    if (!name.trim()) return setError(t('Введите название'));
    const nums = [minWeight, maxWeight, minCost, maxCost].map(parseAmount);
    if ([minWeight, maxWeight, minCost, maxCost].some((raw, i) => raw.trim() && nums[i] === null))
      return setError(t('Проверьте числовые поля'));
    const body: SavedSearchInput = {
      name: name.trim(),
      query: query.trim(),
      departure_city: from === '' ? null : from,
      destination_city: to === '' ? null : to,
      min_weight: nums[0],
      max_weight: nums[1],
      min_cost: nums[2],
      max_cost: nums[3],
      filters: category ? { cargo_category: category } : {},
      alerts_enabled: alerts,
    };
    setBusy(true);
    setError(null);
    try {
      const created = await SavedSearchApi.create(body);
      haptic('success');
      toast(t('Поиск сохранён'));
      onCreated(created);
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <label className="field">
        <span>{t('Название')}</span>
        <input
          className="input"
          value={name}
          maxLength={100}
          placeholder={t('Например: Ташкент — Самарканд, тент')}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="two">
        <label className="field">
          <span>{t('Откуда')}</span>
          <CitySelect value={from} onChange={setFrom} allowEmpty placeholder={t('Любой город')} />
        </label>
        <label className="field">
          <span>{t('Куда')}</span>
          <CitySelect value={to} onChange={setTo} allowEmpty placeholder={t('Любой город')} />
        </label>
      </div>
      <label className="field">
        <span>{t('Категория')}</span>
        <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t('Все категории')}</option>
          {Object.entries(CARGO_CATEGORIES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t('Ключевые слова')}</span>
        <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <div className="two">
        <label className="field">
          <span>{t('Вес от, кг')}</span>
          <input className="input" inputMode="decimal" value={minWeight} onChange={(e) => setMinWeight(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Вес до, кг')}</span>
          <input className="input" inputMode="decimal" value={maxWeight} onChange={(e) => setMaxWeight(e.target.value)} />
        </label>
      </div>
      <div className="two">
        <label className="field">
          <span>{t('Цена от, сум')}</span>
          <input className="input" inputMode="numeric" value={minCost} onChange={(e) => setMinCost(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Цена до, сум')}</span>
          <input className="input" inputMode="numeric" value={maxCost} onChange={(e) => setMaxCost(e.target.value)} />
        </label>
      </div>
      <div className="row between" style={{ margin: '0 4px 12px' }}>
        <span>{t('Уведомлять о новых грузах')}</span>
        <Switch checked={alerts} onChange={setAlerts} label={t('Уведомлять о новых грузах')} />
      </div>
      <ErrorBox error={error} />
      <div className="btn-row">
        <button className="btn secondary" onClick={onCancel} disabled={busy}>
          {t('Отмена')}
        </button>
        <button className="btn" onClick={submit} disabled={busy}>
          {busy ? t('Сохранение…') : t('Сохранить')}
        </button>
      </div>
    </div>
  );
}

export default function SavedSearches() {
  const { data, error, loading, reload, setData } = useAsync(() => SavedSearchApi.list());
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const items = data ?? [];

  const toggleAlerts = async (s: SavedSearch, next: boolean) => {
    setPending(s.id);
    setData(items.map((x) => (x.id === s.id ? { ...x, alerts_enabled: next } : x)));
    try {
      await SavedSearchApi.update(s.id, { alerts_enabled: next });
      haptic('light');
    } catch (e) {
      setData(items.map((x) => (x.id === s.id ? { ...x, alerts_enabled: !next } : x)));
      toast(e instanceof Error ? e.message : t('Не удалось сохранить'));
    } finally {
      setPending(null);
    }
  };

  const remove = async (s: SavedSearch) => {
    if (!(await confirmDialog(t('Удалить сохранённый поиск «{name}»?', { name: s.name })))) return;
    setPending(s.id);
    try {
      await SavedSearchApi.remove(s.id);
      setData(items.filter((x) => x.id !== s.id));
      toast(t('Поиск удалён'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось удалить'));
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Сохранённые поиски')} />
      <p className="muted small" style={{ margin: '0 4px 12px' }}>
        {t('Сохраните фильтры, чтобы быстро находить грузы и получать уведомления о новых.')}
      </p>

      {creating ? (
        <CreateForm
          onCancel={() => setCreating(false)}
          onCreated={(s) => {
            setCreating(false);
            setData([s, ...items]);
          }}
        />
      ) : (
        <button className="btn secondary block" onClick={() => setCreating(true)}>
          <Icon name="plus" size={18} />
          {t('Новый поиск')}
        </button>
      )}

      <div className="section-title">{t('Мои поиски')}</div>
      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <>
          <ErrorBox error={error} />
          <button className="btn secondary block" onClick={reload}>
            {t('Повторить')}
          </button>
        </>
      ) : items.length === 0 ? (
        <Empty>{t('Сохранённых поисков пока нет')}</Empty>
      ) : (
        items.map((s) => {
          const parts = describe(s);
          return (
            <div key={s.id} className="card">
              <div className="row between">
                <b className="grow ellipsis">{s.name}</b>
                <Switch
                  checked={s.alerts_enabled}
                  disabled={pending === s.id}
                  label={t('Уведомлять о новых грузах')}
                  onChange={(next) => toggleAlerts(s, next)}
                />
              </div>
              <div className="meta">
                {parts.length ? parts.map((p) => <span key={p}>{p}</span>) : <span>{t('Все грузы')}</span>}
              </div>
              <div className="muted small" style={{ marginTop: 6 }}>
                {s.alerts_enabled ? t('Уведомления включены') : t('Уведомления выключены')} ·{' '}
                {t('Создан {date}', { date: date(s.created_at) })}
              </div>
              <div className="dx-actions">
                <Link to={`/saved-searches/${s.id}`} className="btn">
                  {t('Показать грузы')}
                </Link>
                <button className="btn danger" disabled={pending === s.id} onClick={() => remove(s)}>
                  {t('Удалить')}
                </button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

/** Results of one saved search (GET /advertisements/saved-searches/:id/apply/). */
export function SavedSearchResults() {
  const { id = '' } = useParams();
  const search = useAsync(() => SavedSearchApi.get(id), [id]);
  const results = useAsync(() => SavedSearchApi.apply(id), [id]);
  const parts = search.data ? describe(search.data) : [];

  return (
    <div className="page">
      <BackHeader title={search.data?.name ?? t('Сохранённый поиск')} />
      {parts.length > 0 && (
        <div className="meta" style={{ margin: '0 4px 12px' }}>
          {parts.map((p) => (
            <span key={p}>{p}</span>
          ))}
        </div>
      )}
      <ErrorBox error={search.error} />
      {results.loading && !results.data ? (
        <Spinner />
      ) : results.error ? (
        <>
          <ErrorBox error={results.error} />
          <button className="btn secondary block" onClick={results.reload}>
            {t('Повторить')}
          </button>
        </>
      ) : !results.data?.length ? (
        <Empty>{t('Подходящих грузов нет. Попробуйте изменить фильтры.')}</Empty>
      ) : (
        <>
          <div className="muted small" style={{ margin: '0 4px 8px' }}>
            {t('Найдено: {count}', { count: results.data.length })}
          </div>
          {results.data.map((ad) => (
            <AdCard key={ad.id} ad={ad} />
          ))}
        </>
      )}
    </div>
  );
}
