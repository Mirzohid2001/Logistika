import type { ModuleMenuItem, ModuleRoute } from '../types';
import { t } from '../../i18n';
import Earnings from './Earnings';
import Analytics from './Analytics';
import Lanes from './Lanes';
import Matches from './Matches';
import SavedSearches, { SavedSearchResults } from './SavedSearches';
import Favorites from './Favorites';
import './styles.css';

export { FavoriteButton } from './Favorites';

/** Driver-only extras: earnings & analytics, lanes, matches, saved searches, favorites. */
export const routes: ModuleRoute[] = [
  { path: '/earnings', element: <Earnings />, roles: ['driver'] },
  { path: '/analytics', element: <Analytics />, roles: ['driver'] },
  { path: '/lanes', element: <Lanes />, roles: ['driver'] },
  { path: '/matches', element: <Matches />, roles: ['driver'] },
  { path: '/saved-searches', element: <SavedSearches />, roles: ['driver'] },
  { path: '/saved-searches/:id', element: <SavedSearchResults />, roles: ['driver'] },
  // Favorites open cargo via /ads/:id, which is the driver detail screen, so driver only.
  { path: '/favorites', element: <Favorites />, roles: ['driver'] },
];

export const menu: ModuleMenuItem[] = [
  { to: '/earnings', title: t('Заработок'), hint: t('Статистика, аналитика и вывод средств'), roles: ['driver'] },
  { to: '/matches', title: t('Подходящие грузы'), hint: t('Подбор по машине и направлениям'), roles: ['driver'] },
  { to: '/lanes', title: t('Направления'), hint: t('Постоянные маршруты и текущий статус'), roles: ['driver'] },
  { to: '/saved-searches', title: t('Сохранённые поиски'), hint: t('Фильтры и уведомления о новых грузах'), roles: ['driver'] },
  { to: '/favorites', title: t('Избранное'), roles: ['driver'] },
];
