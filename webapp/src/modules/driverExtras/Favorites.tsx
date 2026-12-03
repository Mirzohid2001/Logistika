import { useState } from 'react';
import { Link } from 'react-router-dom';
import AdCard from '../../components/AdCard';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { haptic } from '../../telegram';
import { t } from '../../i18n';
import { FavoritesApi, type Favorite } from './api';

/** Shared favorites list cache so detail screens don't refetch on every mount. */
let favoritesCache: Promise<Favorite[]> | null = null;
const loadFavorites = (force = false) => {
  if (force || !favoritesCache) {
    favoritesCache = FavoritesApi.list().catch((e) => {
      favoritesCache = null;
      throw e;
    });
  }
  return favoritesCache;
};
const writeFavoritesCache = (next: Favorite[]) => {
  favoritesCache = Promise.resolve(next);
};

export default function Favorites() {
  const { data, error, loading, reload, setData } = useAsync(() => loadFavorites(true));
  const [pending, setPending] = useState<number | null>(null);
  const items = data ?? [];

  const remove = async (fav: Favorite) => {
    setPending(fav.id);
    try {
      await FavoritesApi.remove(fav.id);
      const next = items.filter((f) => f.id !== fav.id);
      setData(next);
      writeFavoritesCache(next);
      haptic('light');
      toast(t('Удалено из избранного'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось удалить'));
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Избранное')} />
      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <>
          <ErrorBox error={error} />
          <button className="btn secondary block" onClick={reload}>
            {t('Повторить')}
          </button>
        </>
      ) : items.length === 0 ? (
        <Empty>
          {t('В избранном пока пусто. Отмечайте интересные грузы, чтобы вернуться к ним позже.')}
          <div style={{ marginTop: 12 }}>
            <Link to="/find" className="btn secondary">
              {t('Найти груз')}
            </Link>
          </div>
        </Empty>
      ) : (
        items.map((fav) => (
          <div key={fav.id} className="dx-fav-wrap">
            <AdCard
              ad={fav.advertisement}
              extra={fav.advertisement.is_closed ? <span className="warn-text">{t('Закрыто')}</span> : undefined}
            />
            <button
              className="dx-fav-btn"
              disabled={pending === fav.id}
              aria-label={t('Убрать из избранного')}
              title={t('Убрать из избранного')}
              onClick={() => remove(fav)}
            >
              <Icon name="star" size={22} filled strokeWidth={1.4} />
            </button>
          </div>
        ))
      )}
    </div>
  );
}

/**
 * Star toggle for a cargo detail screen (e.g. /ads/:id). Not mounted by this module:
 * the shell can render <FavoriteButton adId={ad.id} /> where it fits.
 */
export function FavoriteButton({ adId }: { adId: number }) {
  const { data, loading, setData } = useAsync(() => loadFavorites(), [adId]);
  const [busy, setBusy] = useState(false);
  const fav = data?.find((f) => f.advertisement?.id === adId) ?? null;

  const toggle = async () => {
    setBusy(true);
    try {
      if (fav) {
        await FavoritesApi.remove(fav.id);
        const next = (data ?? []).filter((f) => f.id !== fav.id);
        setData(next);
        writeFavoritesCache(next);
        toast(t('Удалено из избранного'));
      } else {
        const created = await FavoritesApi.add(adId);
        const next = [...(data ?? []), created];
        setData(next);
        writeFavoritesCache(next);
        toast(t('Добавлено в избранное'));
      }
      haptic('success');
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось сохранить'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button className="btn secondary" disabled={busy || loading} onClick={toggle} aria-pressed={Boolean(fav)}>
      <Icon name="star" size={18} filled={Boolean(fav)} />
      {fav ? t('В избранном') : t('В избранное')}
    </button>
  );
}
