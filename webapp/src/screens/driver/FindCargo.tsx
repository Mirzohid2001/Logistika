import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ads } from '../../api/endpoints';
import type { Advertisement } from '../../api/types';
import AdCard from '../../components/AdCard';
import CitySelect from '../../components/CitySelect';
import { Empty, ErrorBox, PageHeader, SkeletonList, Spinner } from '../../components/ui';
import { CARGO_CATEGORIES } from '../../format';
import { useAuth } from '../../auth';
import { t } from '../../i18n';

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
  const [verifyBefore, verifyAfter] = t('Ставки доступны после проверки документов и автомобиля. Статус — в {link}.').split('{link}');

  return (
    <div className="page">
      <PageHeader title={t('Поиск грузов')} />
      {needsVerification && (
        <div className="notice">
          {verifyBefore}
          <Link to="/profile">{t('профиле')}</Link>
          {verifyAfter}
        </div>
      )}
      <div className="two" style={{ marginBottom: 12 }}>
        <CitySelect value={from} onChange={setFrom} placeholder={t('Откуда: все')} allowEmpty />
        <CitySelect value={to} onChange={setTo} placeholder={t('Куда: все')} allowEmpty />
      </div>
      <div className="chips">
        {(
          [
            ['new', t('Новые')],
            ['expensive', t('Дороже')],
            ['cheap', t('Дешевле')],
          ] as [Sort, string][]
        ).map(([k, label]) => (
          <button key={k} className={`chip ${sort === k ? 'active' : ''}`} onClick={() => setSort(k)}>
            {label}
          </button>
        ))}
      </div>
      <div className="chips" style={{ marginTop: 8 }}>
        <button className={`chip ${!category ? 'active' : ''}`} onClick={() => setCategory('')}>
          {t('Все')}
        </button>
        {Object.entries(CARGO_CATEGORIES).map(([k, v]) => (
          <button key={k} className={`chip ${category === k ? 'active' : ''}`} onClick={() => setCategory(k)}>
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
        <Empty icon="search">{t('Подходящих грузов нет. Попробуйте изменить фильтры.')}</Empty>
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
