import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { date } from '../../format';
import { t, tMap } from '../../i18n';
import { Dispatcher } from './api';

type Severity = 'all' | 'expired' | 'soon';
const FILTERS = tMap({ all: 'Все', expired: 'Просрочены', soon: 'Скоро истекают' });

/** Expiring / expired driver documents (read-only, as in the mobile app; 30-day window). */
export default function DriverDocuments({ linkDrivers = true }: { linkDrivers?: boolean }) {
  const [severity, setSeverity] = useState<Severity>('all');
  const { data, error, loading } = useAsync(() => Dispatcher.documentMonitoring({ days: 30, severity }), [severity]);

  return (
    <div className="page">
      <BackHeader title={t('Документы водителей')} />
      {data && (
        <div className="row" style={{ marginBottom: 10 }}>
          <span className="badge danger">{t('Просрочено: {n}', { n: data.expired_count })}</span>
          <span className="badge warning">{t('Истекает за 30 дней: {n}', { n: data.soon_count })}</span>
        </div>
      )}
      <div className="chips">
        {(Object.keys(FILTERS) as Severity[]).map((k) => (
          <button key={k} className={`chip ${severity === k ? 'active' : ''}`} onClick={() => setSeverity(k)}>
            {FILTERS[k]}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : data?.items.length ? (
        data.items.map((d) => {
          const body = (
            <>
              <div className="row between">
                <b className="ellipsis">{d.driver_name || d.driver_phone}</b>
                <span className={`badge ${d.status === 'expired' ? 'danger' : 'warning'}`}>
                  {d.status === 'expired' ? t('просрочен') : t('скоро истекает')}
                </span>
              </div>
              <div className="small" style={{ marginTop: 4 }}>
                {d.document_type_name}
                {d.document_number ? ` · № ${d.document_number}` : ''}
              </div>
              <div className="meta">
                {d.vehicle_number && <span>{t('ТС: {n}', { n: d.vehicle_number })}</span>}
                <span>{t('до {date}', { date: date(d.expires_at) })}</span>
                <span className={d.days_left < 0 ? 'warn-text' : ''}>
                  {d.days_left < 0
                    ? t('просрочен на {n} дн.', { n: Math.abs(d.days_left) })
                    : t('осталось {n} дн.', { n: d.days_left })}
                </span>
              </div>
            </>
          );
          return linkDrivers ? (
            <Link key={d.id} to={`/drivers/${d.driver_id}`} className="card link">
              {body}
            </Link>
          ) : (
            <div key={d.id} className="card">
              {body}
            </div>
          );
        })
      ) : (
        <Empty>{t('Нет документов с истекающим сроком')}</Empty>
      )}
    </div>
  );
}
