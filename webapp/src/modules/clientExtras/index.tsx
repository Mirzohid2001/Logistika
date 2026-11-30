import { lazy } from 'react';
import type { ModuleMenuItem, ModuleRoute } from '../types';
import { t } from '../../i18n';

const Statistics = lazy(() => import('./Statistics'));
const Analytics = lazy(() => import('./Analytics'));

/** Client-only extras: statistics and advanced analytics. */
export const routes: ModuleRoute[] = [
  { path: '/statistics', element: <Statistics />, roles: ['client'] },
  { path: '/client-analytics', element: <Analytics />, roles: ['client'] },
];

export const menu: ModuleMenuItem[] = [
  { to: '/statistics', title: t('Статистика'), hint: t('Заказы и расходы'), roles: ['client'] },
  { to: '/client-analytics', title: t('Аналитика'), hint: t('Динамика и маршруты'), roles: ['client'] },
  { to: '/browse', title: t('Биржа грузов'), hint: t('Смотреть объявления на платформе'), roles: ['client'] },
];
