import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Spinner, ToastHost } from './components/ui';
import Login from './screens/Login';
import MyAds from './screens/client/MyAds';
import CreateAd from './screens/client/CreateAd';
import ClientAdDetail from './screens/client/ClientAdDetail';
import FindCargo from './screens/driver/FindCargo';
import DriverAdDetail from './screens/driver/DriverAdDetail';
import MyBids from './screens/driver/MyBids';
import Orders from './screens/Orders';
import OrderDetail from './screens/OrderDetail';
import Profile from './screens/Profile';
import Chats from './screens/Chats';
import ChatRoom from './screens/ChatRoom';
import Notifications from './screens/Notifications';
import Wallet from './screens/Wallet';
import Reviews from './screens/Reviews';
import Complaint from './screens/Complaint';
import Documents from './screens/driver/Documents';
import Vehicles from './screens/driver/Vehicles';
import { UnreadProvider, useUnread } from './unread';
import * as driverExtras from './modules/driverExtras';
import * as commonExtras from './modules/commonExtras';
import DispatcherApp from './modules/dispatcher';
import OperatorApp from './modules/operator';
import type { ModuleRoute } from './modules/types';

const moduleRoutes = (role: 'client' | 'driver') =>
  [...driverExtras.routes, ...commonExtras.routes]
    .filter((r: ModuleRoute) => !r.roles || r.roles.includes(role))
    .map((r) => <Route key={r.path} path={r.path} element={r.element} />);
import { t } from './i18n';

const icons = {
  box: 'M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.35-4.35',
  tag: 'M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01',
  truck: 'M1 4h14v12H1zM15 9h4l4 4v3h-8M5.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM18.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
};

function Tab({ to, icon, label, count = 0 }: { to: string; icon: keyof typeof icons; label: string; count?: number }) {
  return (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
      {count > 0 && <span className="tab-badge">{count > 99 ? '99+' : count}</span>}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={icons[icon]} />
      </svg>
      {label}
    </NavLink>
  );
}

export default function App() {
  const { status, user } = useAuth();

  if (status === 'loading') return <Spinner />;
  if (status === 'anonymous' || !user) return <Login />;

  // Staff roles get their own shells; operator = "updater" in the API.
  if (user.is_dispatcher) return <DispatcherApp />;
  if (user.is_updater || user.is_operator) return <OperatorApp />;

  if (!user.is_client && !user.is_driver) {
    return (
      <div className="page">
        <div className="hero">
          <h1 className="page-title">Logistika</h1>
          <p className="muted">
            {t(
              'Mini App доступен клиентам и водителям. Для роли диспетчера и оператора используйте мобильное приложение или панель управления.',
            )}
          </p>
        </div>
        <Profile />
      </div>
    );
  }

  return (
    <UnreadProvider>
      <commonExtras.SubscriptionGate>
        <Shell isDriver={user.is_driver} />
      </commonExtras.SubscriptionGate>
    </UnreadProvider>
  );
}

function Shell({ isDriver }: { isDriver: boolean }) {
  const unread = useUnread();
  return (
    <div className="app">
      <Routes>
        {isDriver ? (
          <>
            <Route path="/" element={<FindCargo />} />
            <Route path="/ads/:id" element={<DriverAdDetail />} />
            <Route path="/bids" element={<MyBids />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/vehicles" element={<Vehicles />} />
          </>
        ) : (
          <>
            <Route path="/" element={<MyAds />} />
            <Route path="/ads/new" element={<CreateAd />} />
            <Route path="/ads/:id" element={<ClientAdDetail />} />
          </>
        )}
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:id" element={<OrderDetail />} />
        <Route path="/orders/:id/complaint" element={<Complaint />} />
        <Route path="/chats" element={<Chats />} />
        <Route path="/chats/:id" element={<ChatRoom />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/wallet" element={<Wallet />} />
        <Route path="/reviews" element={<Reviews />} />
        <Route path="/profile" element={<Profile />} />
        {moduleRoutes(isDriver ? 'driver' : 'client')}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <nav className="tabbar">
        {isDriver ? (
          <>
            <Tab to="/" icon="search" label={t('Грузы')} />
            <Tab to="/bids" icon="tag" label={t('Ставки')} />
          </>
        ) : (
          <Tab to="/" icon="box" label={t('Мои грузы')} />
        )}
        <Tab to="/orders" icon="truck" label={t('Заказы')} />
        <Tab to="/chats" icon="chat" label={t('Чаты')} count={unread.chats} />
        <Tab to="/profile" icon="user" label={t('Профиль')} count={unread.notifications} />
      </nav>
      <ToastHost />
    </div>
  );
}
