import { lazy, type ReactNode } from 'react';
import type { ModuleMenuItem, ModuleRoute } from '../types';
import { useAuth } from '../../auth';
import { t } from '../../i18n';
const NewsList = lazy(() => import('./NewsList'));
const NewsDetail = lazy(() => import('./NewsDetail'));
const NotificationSettings = lazy(() => import('./NotificationSettings'));
const CompanyMembers = lazy(() => import('./CompanyMembers'));
const ContentPage = lazy(() => import('./ContentPage'));
const PasswordSettings = lazy(() => import('../../screens/account/PasswordSettings'));
const Invite = lazy(() => import('../../screens/account/Invite'));
// The paywall check runs on every load, so Subscription stays in the main bundle.
import SubscriptionPage, { needsPaywall, Paywall } from './Subscription';
import ServiceFeeGate from './ServiceFeeGate';
import './styles.css';

export { ServiceFeeGate };

/** Extras for both marketplace roles: news, notification settings, company members, subscription. */
export const routes: ModuleRoute[] = [
  { path: '/news', element: <NewsList /> },
  { path: '/news/:id', element: <NewsDetail /> },
  { path: '/settings/notifications', element: <NotificationSettings /> },
  { path: '/company', element: <CompanyMembers />, roles: ['client'] },
  { path: '/subscription', element: <SubscriptionPage /> },
  { path: '/content/:slug', element: <ContentPage /> },
  { path: '/settings/password', element: <PasswordSettings /> },
  { path: '/invite', element: <Invite /> },
];

/** "Пароль для входа" is rendered by Profile itself (its hint depends on the user). */
export const menu: ModuleMenuItem[] = [
  { to: '/invite', title: t('Пригласить друзей'), hint: t('Ваша ссылка-приглашение') },
  { to: '/news', title: t('Новости'), hint: t('Обновления платформы') },
  { to: '/settings/notifications', title: t('Настройки уведомлений'), hint: t('Push и уведомления в приложении') },
  { to: '/company', title: t('Сотрудники компании'), hint: t('Команда и реквизиты'), roles: ['client'] },
  { to: '/subscription', title: t('Подписка'), hint: t('Статус и тарифы') },
  { to: '/content/guide-clients', title: t('Руководство для клиентов'), roles: ['client'] },
  { to: '/content/guide-drivers', title: t('Руководство для водителей'), roles: ['driver'] },
  { to: '/content/public-offer', title: t('Публичная оферта') },
  { to: '/content/disclaimer', title: t('Отказ от ответственности') },
];

/** Wraps the marketplace shell; shows the subscription paywall when the account requires it. */
export function SubscriptionGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (needsPaywall(user)) return <Paywall gated />;
  return <ServiceFeeGate>{children}</ServiceFeeGate>;
}
