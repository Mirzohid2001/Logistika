import { useParams } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { date } from '../../format';
import { t, tMap } from '../../i18n';
import { Content, type ContentSlug } from './api';

const TITLES: Record<ContentSlug, string> = tMap({
  'public-offer': 'Публичная оферта',
  disclaimer: 'Отказ от ответственности',
  'guide-clients': 'Руководство для клиентов',
  'guide-drivers': 'Руководство для водителей',
});

const isSlug = (s: string | undefined): s is ContentSlug => Boolean(s && s in TITLES);

/** Static texts from /content/<slug>/ (mobile ContentScreen). */
export default function ContentPage() {
  const { slug } = useParams();
  const valid = isSlug(slug);
  const { data, error, loading } = useAsync(
    () => (valid ? Content.get(slug) : Promise.resolve(null)),
    [slug],
  );

  return (
    <div className="page">
      <BackHeader title={valid ? TITLES[slug] : t('Документ')} />
      <ErrorBox error={error} />
      {!valid ? (
        <Empty>{t('Документ не найден.')}</Empty>
      ) : loading ? (
        <Spinner />
      ) : data?.content ? (
        <div className="card">
          <p className="ce-prose">{data.content}</p>
          <div className="muted small">{t('Обновлено: {date}', { date: date(data.updated_at) })}</div>
        </div>
      ) : (
        !error && <Empty>{t('Документ пока не заполнен.')}</Empty>
      )}
    </div>
  );
}
