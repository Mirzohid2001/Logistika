import { lazy } from 'react';
import type { ModuleMenuItem, ModuleRoute } from '../types';
import { t } from '../../i18n';
const Earnings = lazy(() => import('./Earnings'));
const Analytics = lazy(() => import('./Analytics'));
const Lanes = lazy(() => import('./Lanes'));
const Matches = lazy(() => import('./Matches'));
const SavedSearches = lazy(() => import('./SavedSearches'));
const SavedSearchResults = lazy(() => import('./SavedSearches').then((m) => ({ default: m.SavedSearchResults })));
const Favorites = lazy(() => import('./Favorites'));
import './styles.css';

export { FavoriteButton } from './Favorites';

/** Driver-only extras: earnings & analytics, lanes, matches, saved searches, favorites. */
export const routes: ModuleRoute[] = [
  { path: '/earnings', element: <Earnings />, roles: ['driver'] },
  { path: '/analytics', element: <Analytics />, roles: ['driver'] },
  { path: '/lanes', element: <Lanes />, roles: ['driver'] },
  { path: '/matches', element: <Matches />, roles: ['driver'] },
  { path: '/saved-searches', element: <SavedSearches />, roles: ['client', 'driver'] },
  { path: '/saved-searches/:id', element: <SavedSearchResults />, roles: ['client', 'driver'] },
  // Favorites and saved searches available for both client and driver roles.
  { path: '/favorites', element: <Favorites />, roles: ['client', 'driver'] },
];

export const menu: ModuleMenuItem[] = [
  { to: '/earnings', title: t('Заработок'), hint: t('Статистика, аналитика и вывод средств'), roles: ['driver'] },
  { to: '/matches', title: t('Подходящие грузы'), hint: t('Подбор по машине и направлениям'), roles: ['driver'] },
  { to: '/lanes', title: t('Направления'), hint: t('Постоянные маршруты и текущий статус'), roles: ['driver'] },
  { to: '/saved-searches', title: t('Сохранённые поиски'), hint: t('Фильтры и уведомления о новых грузах'), roles: ['client', 'driver'] },
  { to: '/favorites', title: t('Избранное'), roles: ['client', 'driver'] },
];
