import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { BODY_TYPES, date, fullName, money, weight } from '../../format';
import { t, tMap } from '../../i18n';
import { Dispatcher, type DOrder, type StaffUser } from './api';
import { Initial, OrderCard, PersonCard, Stat, matches, rating } from './common';

const TIERS = tMap({ bronze: 'Бронза', silver: 'Серебро', gold: 'Золото', platinum: 'Платина' });

function PeopleList({
  title,
  load,
  base,
  extra,
}: {
  title: string;
  load: () => Promise<StaffUser[]>;
  base: string;
  extra?: ReactNode;
}) {
  const { data, error, loading } = useAsync(load, [base]);
  const [q, setQ] = useState('');
  const list = (data ?? []).filter((u) => matches(u, q));
  return (
    <div className="page">
      <h1 className="page-title">{title}</h1>
      {extra}
      <input
        className="input"
        type="search"
        placeholder={t('Имя или телефон')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        style={{ marginBottom: 10 }}
      />
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : list.length ? (
        <>
          <div className="muted small" style={{ margin: '0 4px 8px' }}>
            {t('Найдено: {n}', { n: list.length })}
          </div>
          {list.map((u) => (
            <PersonCard
              key={u.id}
              user={u}
              to={`${base}/${u.id}`}
              aside={
                u.is_blocked ? (
                  <span className="badge danger">{t('заблокирован')}</span>
                ) : u.has_expired_documents ? (
                  <span className="badge warning">{t('документы')}</span>
                ) : (
                  <span className="muted small">{rating(u)}</span>
                )
              }
            />
          ))}
        </>
      ) : (
        <Empty>{t('Никого не найдено')}</Empty>
      )}
    </div>
  );
}

export function DriversList() {
  return (
    <PeopleList
      title={t('Водители')}
      base="/drivers"
      load={Dispatcher.drivers}
      extra={
        <Link to="/drivers/documents" className="card link row" style={{ marginBottom: 10 }}>
          <span className="grow">
            <b>{t('Документы водителей')}</b>
            <div className="muted small">{t('Истекающие и просроченные')}</div>
          </span>
          <span className="muted">›</span>
        </Link>
      }
    />
  );
}

export function ClientsList() {
  return <PeopleList title={t('Клиенты')} base="/clients" load={Dispatcher.clients} />;
}

function ProfileCard({ user }: { user: StaffUser }) {
  return (
    <div className="card">
      <div className="row">
        <Initial user={user} />
        <div className="grow">
          <b>{fullName(user)}</b>
          <div className="muted small">{rating(user)}</div>
        </div>
        {user.is_verified ? (
          <span className="badge success">{t('проверен')}</span>
        ) : (
          <span className="badge warning">{t('не проверен')}</span>
        )}
      </div>
      <dl className="kv" style={{ marginTop: 12 }}>
        <dt>{t('Телефон')}</dt>
        <dd>
          <a href={`tel:${user.phone}`}>{user.phone}</a>
        </dd>
        {user.email && (
          <>
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </>
        )}
        {user.telegram_username && (
          <>
            <dt>Telegram</dt>
            <dd>@{user.telegram_username}</dd>
          </>
        )}
        {user.company_inn && (
          <>
            <dt>{t('ИНН')}</dt>
            <dd>{user.company_inn}</dd>
          </>
        )}
        {user.trust_tier && (
          <>
            <dt>{t('Уровень доверия')}</dt>
            <dd>
              {TIERS[user.trust_tier as keyof typeof TIERS] ?? user.trust_tier}
              {user.trust_score != null ? ` · ${user.trust_score}` : ''}
            </dd>
          </>
        )}
        {user.complaints_received_count != null && (
          <>
            <dt>{t('Жалоб получено')}</dt>
            <dd>
              {user.complaints_received_count}
              {user.complaints_pending_count ? ` (${t('открытых: {n}', { n: user.complaints_pending_count })})` : ''}
            </dd>
          </>
        )}
        {user.created_at && (
          <>
            <dt>{t('Зарегистрирован')}</dt>
            <dd>{date(user.created_at)}</dd>
          </>
        )}
      </dl>
      {user.is_blocked && <div className="error-box" style={{ margin: '12px 0 0' }}>{t('Аккаунт заблокирован')}</div>}
      {user.suspended_until && (
        <div className="notice" style={{ margin: '12px 0 0' }}>
          {t('Приостановлен до {date}', { date: date(user.suspended_until, true) })}
        </div>
      )}
      {user.has_expired_documents && (
        <div className="notice" style={{ margin: '12px 0 0' }}>
          {t('Просроченных документов: {n}', { n: user.expired_document_count ?? 1 })}
        </div>
      )}
    </div>
  );
}

function OrdersBlock({ load, deps }: { load: () => Promise<DOrder[]>; deps: unknown[] }) {
  const { data, error, loading } = useAsync(load, deps);
  if (loading && !data) return <Spinner />;
  return (
    <>
      <ErrorBox error={error} />
      {data?.length ? data.map((o) => <OrderCard key={o.id} order={o} />) : <Empty>{t('Заказов пока нет')}</Empty>}
    </>
  );
}

export function DriverDetail() {
  const { id = '' } = useParams();
  const { data, error, loading } = useAsync(() => Dispatcher.driver(id), [id]);
  if (loading && !data) return <Spinner />;
  return (
    <div className="page">
      <BackHeader title={t('Водитель')} />
      <ErrorBox error={error} />
      {data && (
        <>
          <ProfileCard user={data.driver} />
          <div className="dsp-grid three" style={{ marginTop: 10 }}>
            <Stat value={data.active_orders} label={t('Активные')} />
            <Stat value={data.completed_orders} label={t('Выполнено')} />
            <Stat value={data.total_assignments} label={t('Назначений')} />
          </div>

          <div className="section-title">{t('Транспорт')}</div>
          {data.vehicles.length ? (
            data.vehicles.map((v) => (
              <div key={v.id} className="card row">
                {v.photo ? (
                  <img className="vehicle-photo" src={v.photo} alt="" />
                ) : (
                  <div className="vehicle-photo placeholder">🚚</div>
                )}
                <div className="grow">
                  <div className="row between">
                    <b>
                      {v.make} {v.model}
                    </b>
                    {v.is_verified ? (
                      <span className="badge success">{t('проверен')}</span>
                    ) : (
                      <span className="badge warning">{t('на проверке')}</span>
                    )}
                  </div>
                  <div className="muted small">{v.number}</div>
                  <div className="meta">
                    {v.body_type && <span>{BODY_TYPES[v.body_type] ?? v.body_type}</span>}
                    <span>{weight(v.load_capacity)}</span>
                    <span>{t('{v} м³', { v: Number(v.cargo_volume) })}</span>
                    {v.has_adr && <span>ADR</span>}
                    {v.is_reefer && <span>{t('Реф')}</span>}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="card muted small">{t('Транспорт не добавлен')}</div>
          )}

          <div className="section-title">{t('Заказы водителя')}</div>
          <OrdersBlock load={() => Dispatcher.driverOrders(id)} deps={[id]} />
        </>
      )}
    </div>
  );
}

export function ClientDetail() {
  const { id = '' } = useParams();
  const { data, error, loading } = useAsync(() => Dispatcher.client(id), [id]);
  if (loading && !data) return <Spinner />;
  return (
    <div className="page">
      <BackHeader title={t('Клиент')} />
      <ErrorBox error={error} />
      {data && (
        <>
          <ProfileCard user={data.client} />
          <div className="dsp-grid three" style={{ marginTop: 10 }}>
            <Stat value={data.total_orders} label={t('Всего заказов')} />
            <Stat value={data.active_orders} label={t('Активные')} />
            <Stat value={data.completed_orders} label={t('Выполнено')} />
          </div>
          <div className="card row between" style={{ marginTop: 10 }}>
            <span className="muted">{t('Оплачено всего')}</span>
            <span className="price">{money(data.total_spent)}</span>
          </div>
          <div className="section-title">{t('Заказы клиента')}</div>
          <OrdersBlock load={() => Dispatcher.clientOrders(id)} deps={[id]} />
        </>
      )}
    </div>
  );
}
