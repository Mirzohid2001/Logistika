import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Complaints, Orders } from '../api/endpoints';
import type { ComplaintCategory } from '../api/types';
import { BackHeader, ErrorBox, Spinner, toast, useAsync } from '../components/ui';
import { fullName } from '../format';
import { useAuth } from '../auth';
import { haptic } from '../telegram';
import { t, tMap } from '../i18n';

export const COMPLAINT_CATEGORIES: Record<ComplaintCategory, string> = tMap({
  payment: 'Оплата',
  behavior: 'Поведение',
  cargo_damage: 'Повреждение груза',
  communication: 'Связь',
  other: 'Другое',
});

export default function Complaint() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: order, error: loadError, loading } = useAsync(() => Orders.get(id!), [id]);
  const [category, setCategory] = useState<ComplaintCategory>('other');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (loading) return <Spinner />;
  const other = order ? (order.driver?.id === user?.id ? order.client : order.driver) : null;

  const submit = async () => {
    if (!order || !other) return;
    setBusy(true);
    setError(null);
    try {
      await Complaints.create({ order_id: order.id, to_user_id: other.id, category, description: description.trim() });
      haptic('success');
      toast(t('Жалоба отправлена'));
      navigate(-1);
    } catch (e) {
      setError(e);
      haptic('error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Жалоба')} />
      <ErrorBox error={loadError} />
      {order && other && (
        <>
          <p className="muted small" style={{ marginTop: 0 }}>
            {t('Заказ №{id}. Жалоба на: {name}. Её рассмотрит модератор, по одному заказу можно подать одну жалобу.', {
              id: order.id,
              name: fullName(other),
            })}
          </p>
          <div className="chips wrap">
            {Object.entries(COMPLAINT_CATEGORIES).map(([k, v]) => (
              <button
                key={k}
                className={`chip ${category === k ? 'active' : ''}`}
                onClick={() => setCategory(k as ComplaintCategory)}
              >
                {v}
              </button>
            ))}
          </div>
          <label className="field">
            <span>{t('Что произошло')}</span>
            <textarea
              className="input"
              rows={6}
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('Опишите ситуацию: даты, суммы, что именно пошло не так')}
            />
          </label>
          <ErrorBox error={error} />
          <button className="btn block danger" disabled={busy || description.trim().length < 10} onClick={submit}>
            {busy ? t('Отправляем…') : t('Отправить жалобу')}
          </button>
        </>
      )}
    </div>
  );
}
