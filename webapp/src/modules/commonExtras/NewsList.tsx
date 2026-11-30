import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { date } from '../../format';
import { t } from '../../i18n';
import { News, type NewsItem } from './api';

export default function NewsList() {
  const { data, error, loading, setData } = useAsync(() => News.list(1));
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);
  const items: NewsItem[] = data?.results ?? [];

  const loadMore = async () => {
    setMore(true);
    setMoreError(null);
    try {
      const next = await News.list(page + 1);
      setPage(page + 1);
      setData((d) => (d ? { ...next, results: [...d.results, ...next.results] } : next));
    } catch (e) {
      setMoreError(e);
    } finally {
      setMore(false);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Новости')} />
      <ErrorBox error={error} />
      {loading ? (
        <Spinner />
      ) : items.length === 0 ? (
        !error && <Empty>{t('Новостей пока нет.')}</Empty>
      ) : (
        <>
          {items.map((n) => (
            <Link key={n.id} to={`/news/${n.id}`} className="card link ce-news">
              {n.photo && <img src={n.photo} alt="" className="ce-news-photo" loading="lazy" />}
              <b>{n.title}</b>
              <div className="muted small">{date(n.date || n.created_at)}</div>
            </Link>
          ))}
          <ErrorBox error={moreError} />
          {data?.next && (
            <button className="btn secondary block" disabled={more} onClick={loadMore}>
              {more ? t('Загрузка…') : t('Показать ещё')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
