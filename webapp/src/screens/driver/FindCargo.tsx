import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ads } from '../../api/endpoints';
import type { Advertisement } from '../../api/types';
import AdCard from '../../components/AdCard';
import CitySelect from '../../components/CitySelect';
import { Empty, ErrorBox, Spinner } from '../../components/ui';
import { CARGO_CATEGORIES } from '../../format';
import { useAuth } from '../../auth';

type Sort = 'new' | 'expensive' | 'cheap';

export default function FindCargo() {
  const { user } = useAuth();
  const [from, setFrom] = useState<number | ''>('');
  const [to, setTo] = useState<number | ''>('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const [items, setItems] = useState<Advertisement[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = async (nextPage: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await Ads.search({
        city_from: from,
        city_to: to,
        cargo_category: category,
        ...(sort === 'new' ? { date: 'new' } : { price: sort }),
        page: nextPage,
        page_size: 20,
      });
      setItems((prev) => (nextPage === 1 ? res.results : [...prev, ...res.results]));
      setHasMore(Boolean(res.next));
      setPage(nextPage);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, category, sort]);

  const needsVerification = user?.account?.driver_verification_required;

  return (
    <div className="page">
      <h1 className="page-title">Поиск грузов</h1>
      {needsVerification && (
        <div className="notice">
          Ставки доступны после проверки документов и автомобиля. Статус — в{' '}
          <Link to="/profile">профиле</Link>.
        </div>
      )}
      <div className="two" style={{ marginBottom: 10 }}>
        <CitySelect value={from} onChange={setFrom} placeholder="Откуда: все" allowEmpty />
        <CitySelect value={to} onChange={setTo} placeholder="Куда: все" allowEmpty />
      </div>
      <div className="chips">
        {(
          [
            ['new', 'Новые'],
            ['expensive', 'Дороже'],
            ['cheap', 'Дешевле'],
          ] as [Sort, string][]
        ).map(([k, label]) => (
          <button key={k} className={`chip ${sort === k ? 'active' : ''}`} onClick={() => setSort(k)}>
            {label}
          </button>
        ))}
        <select
          className="chip"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Категория"
        >
          <option value="">Все категории</option>
          {Object.entries(CARGO_CATEGORIES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <ErrorBox error={error} />
      {items.map((ad) => (
        <AdCard key={ad.id} ad={ad} />
      ))}
      {loading ? (
        <Spinner />
      ) : items.length === 0 ? (
        <Empty>Подходящих грузов нет. Попробуйте изменить фильтры.</Empty>
      ) : (
        hasMore && (
          <button className="btn secondary block" style={{ marginTop: 12 }} onClick={() => load(page + 1)}>
            Показать ещё
          </button>
        )
      )}
    </div>
  );
}
