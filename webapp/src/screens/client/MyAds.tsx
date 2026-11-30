import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ads } from '../../api/endpoints';
import AdCard from '../../components/AdCard';
import { Empty, ErrorBox, PageHeader, SkeletonList, useAsync } from '../../components/ui';
import { useAuth } from '../../auth';
import { t } from '../../i18n';

export default function MyAds() {
  const { user } = useAuth();
  const { data, error, loading } = useAsync(() => Ads.mine());
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const list = (data ?? []).filter((ad) => (tab === 'open' ? !ad.is_closed : ad.is_closed));
  const [innBefore, innAfter] = t('Чтобы публиковать грузы, укажите ИНН компании в {link}.').split('{link}');

  return (
    <div className="page">
      <PageHeader
        title={t('Мои грузы')}
        action={
          <span className="row" style={{ gap: 8 }}>
            <Link to="/browse" className="btn sm secondary">
              {t('Биржа')}
            </Link>
            <Link to="/ads/new" className="btn sm">
              {t('+ Груз')}
            </Link>
          </span>
        }
      />
      {user?.account?.company_inn_required && (
        <div className="notice">
          {innBefore}
          <Link to="/profile">{t('профиле')}</Link>
          {innAfter}
        </div>
      )}
      <div className="chips segmented">
        <button className={`chip ${tab === 'open' ? 'active' : ''}`} onClick={() => setTab('open')}>
          {t('Активные')}
        </button>
        <button className={`chip ${tab === 'closed' ? 'active' : ''}`} onClick={() => setTab('closed')}>
          {t('Закрытые')}
        </button>
      </div>
      <ErrorBox error={error} />
      {loading ? (
        <SkeletonList />
      ) : list.length === 0 ? (
        <Empty icon="box">
          {tab === 'open' ? t('Нет активных грузов. Создайте первый — водители предложат цену.') : t('Пока пусто.')}
        </Empty>
      ) : (
        list.map((ad) => <AdCard key={ad.id} ad={ad} />)
      )}
    </div>
  );
}
