import { useParams } from 'react-router-dom';
import { BackHeader, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { date } from '../../format';
import { t } from '../../i18n';
import { News } from './api';

export default function NewsDetail() {
  const { id } = useParams();
  const { data, error, loading } = useAsync(() => News.get(id!), [id]);

  return (
    <div className="page">
      <BackHeader title={t('Новость')} />
      <ErrorBox error={error} />
      {loading ? (
        <Spinner />
      ) : (
        data && (
          <article className="card">
            {data.photo && <img src={data.photo} alt="" className="ce-news-photo" />}
            <h2 className="ce-news-title">{data.title}</h2>
            <div className="muted small">{date(data.date || data.created_at)}</div>
            <p className="ce-prose">{data.text}</p>
          </article>
        )
      )}
    </div>
  );
}
