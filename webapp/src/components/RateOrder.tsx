import { useState } from 'react';
import { Ratings } from '../api/endpoints';
import type { User } from '../api/types';
import { ErrorBox, toast, useAsync } from './ui';
import { fullName } from '../format';
import { haptic } from '../telegram';
import { t } from '../i18n';
import Icon from './Icon';

export function Stars({ value, onChange, size = 30 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  return (
    <div className="stars" role={onChange ? 'radiogroup' : undefined} aria-label={t('Оценка {value} из 5', { value })}>
      {[1, 2, 3, 4, 5].map((n) =>
        onChange ? (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n}`}
            className={n <= value ? 'on' : ''}
            onClick={() => onChange(n)}
          >
            <Icon name="star" size={size} filled strokeWidth={1.4} />
          </button>
        ) : (
          <span key={n} className={n <= value ? 'on' : ''}>
            <Icon name="star" size={size} filled strokeWidth={1.4} />
          </span>
        ),
      )}
    </div>
  );
}

/** Rate the other side of a completed order (the API upserts, so re-rating edits the review). */
export default function RateOrder({ orderId, me, other }: { orderId: number; me: number; other: User }) {
  const existing = useAsync(() => Ratings.forOrder(orderId), [orderId]);
  const mine = existing.data?.find((r) => r.from_user.id === me);
  const [editing, setEditing] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (existing.loading) return null;

  if (mine && !editing) {
    return (
      <div className="card">
        <div className="row between">
          <b>{t('Ваш отзыв')}</b>
          <button
            className="btn ghost small"
            onClick={() => {
              setStars(mine.rating);
              setComment(mine.comment);
              setEditing(true);
            }}
          >
            {t('Изменить')}
          </button>
        </div>
        <Stars value={mine.rating} size={20} />
        {mine.comment && <p className="small" style={{ marginBottom: 0 }}>{mine.comment}</p>}
      </div>
    );
  }

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await Ratings.create({ order_id: orderId, to_user_id: other.id, rating: stars, comment: comment.trim() });
      haptic('success');
      toast(t('Спасибо за отзыв'));
      setEditing(false);
      existing.reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <b>{t('Оцените: {name}', { name: fullName(other) })}</b>
      <Stars value={stars} onChange={setStars} />
      <textarea
        className="input"
        rows={3}
        placeholder={t('Комментарий (необязательно)')}
        value={comment}
        maxLength={1000}
        onChange={(e) => setComment(e.target.value)}
      />
      <ErrorBox error={error} />
      <button className="btn block" style={{ marginTop: 10 }} disabled={busy || stars === 0} onClick={submit}>
        {t('Отправить отзыв')}
      </button>
    </div>
  );
}
