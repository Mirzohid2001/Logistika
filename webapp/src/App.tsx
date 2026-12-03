import { lazy, Suspense, useEffect } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth } from './auth';
import { Spinner, ToastHost } from './components/ui';
import Login from './screens/Login';
const ClientDashboard = lazy(() => import('./screens/client/ClientDashboard'));
const MyAds = lazy(() => import('./screens/client/MyAds'));
const CreateAd = lazy(() => import('./screens/client/CreateAd'));
const ClientAdDetail = lazy(() => import('./screens/client/ClientAdDetail'));
const BrowseAds = lazy(() => import('./screens/client/BrowseAds'));
const DriverDashboard = lazy(() => import('./screens/driver/DriverDashboard'));
const FindCargo = lazy(() => import('./screens/driver/FindCargo'));
const DriverAdDetail = lazy(() => import('./screens/driver/DriverAdDetail'));
const MyBids = lazy(() => import('./screens/driver/MyBids'));
const Orders = lazy(() => import('./screens/Orders'));
const OrderDetail = lazy(() => import('./screens/OrderDetail'));
const OrderTracking = lazy(() => import('./screens/OrderTracking'));
const PublicTrack = lazy(() => import('./screens/PublicTrack'));
const QrScan = lazy(() => import('./screens/QrScan'));
import Profile from './screens/Profile';
const Chats = lazy(() => import('./screens/Chats'));
const ChatRoom = lazy(() => import('./screens/ChatRoom'));
const Notifications = lazy(() => import('./screens/Notifications'));
const Wallet = lazy(() => import('./screens/Wallet'));
const Reviews = lazy(() => import('./screens/Reviews'));
const Complaint = lazy(() => import('./screens/Complaint'));
const Documents = lazy(() => import('./screens/driver/Documents'));
const Vehicles = lazy(() => import('./screens/driver/Vehicles'));
import { UnreadProvider, useUnread } from './unread';
import * as driverExtras from './modules/driverExtras';
import * as clientExtras from './modules/clientExtras';
import * as commonExtras from './modules/commonExtras';

// Staff shells are separate chunks: clients and drivers never download them.
const DispatcherApp = lazy(() => import('./modules/dispatcher'));
const OperatorApp = lazy(() => import('./modules/operator'));
import type { ModuleRoute } from './modules/types';

const moduleRoutes = (role: 'client' | 'driver') =>
  [...driverExtras.routes, ...clientExtras.routes, ...commonExtras.routes]
    .filter((r: ModuleRoute) => !r.roles || r.roles.includes(role))
    .map((r) => <Route key={r.path} path={r.path} element={r.element} />);
import { t } from './i18n';
import Icon from './components/Icon';
import { parseDeepLink, tg } from './telegram';
import { resumeDriverLocationSessions, stopDriverLocationSession } from './realtime/driverLocationSession';

type TabIcon = 'box' | 'search' | 'tag' | 'truck' | 'user' | 'chat' | 'home';

function Tab({ to, icon, label, count = 0, end }: { to: string; icon: TabIcon; label: string; count?: number; end?: boolean }) {
  return (
    <NavLink to={to} end={end ?? to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
      <span className="tab-ico">
        <Icon name={icon} size={22} />
        {count > 0 && <span className="tab-badge">{count > 99 ? '99+' : count}</span>}
      </span>
      <span>{label}</span>
    </NavLink>
  );
}

export default function App() {
  const { status, user, marketplaceRole } = useAuth();

  // Public tracking works without login.
  if (status === 'anonymous' || !user) {
    if (status === 'loading') return <Spinner />;
    return (
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/track/:token" element={<PublicTrack />} />
          <Route path="*" element={<Login />} />
        </Routes>
      </Suspense>
    );
  }

  // Staff roles get their own shells; operator = "updater" in the API.
  if (user.is_dispatcher || user.is_updater || user.is_operator) {
    return (
      <Suspense fallback={<Spinner />}>{user.is_dispatcher ? <DispatcherApp /> : <OperatorApp />}</Suspense>
    );
  }

  if (!user.is_client && !user.is_driver) {
    return (
      <div className="page unsupported-role">
        <div className="hero hero-compact">
          <div className="logo">
            <Icon name="truck" size={34} />
          </div>
          <h1 className="page-title">Logivo</h1>
        </div>
        <div className="notice mb-3">
          {t(
            'Mini App доступен клиентам и водителям. Для роли диспетчера и оператора используйте мобильное приложение или панель управления.',
          )}
        </div>
        <Profile />
      </div>
    );
  }

  const isDriver = marketplaceRole === 'driver';

  return (
    <UnreadProvider>
      <commonExtras.SubscriptionGate>
        <Shell key={isDriver ? 'driver' : 'client'} isDriver={isDriver} />
      </commonExtras.SubscriptionGate>
    </UnreadProvider>
  );
}

function Shell({ isDriver }: { isDriver: boolean }) {
  const unread = useUnread();
  const navigate = useNavigate();

  // Deep link: on first mount parse Telegram startapp param (ad_<id>, order_<id>,
  // chat_<id>, track_<token>) and navigate — once per launch, so an in-app reload
  // (e.g. switching language) does not jump back to the shared screen.
  useEffect(() => {
    const dest = parseDeepLink();
    if (!dest) return;
    const launch = `${dest}|${(tg?.initDataUnsafe as { auth_date?: number } | undefined)?.auth_date ?? ''}`;
    try {
      if (sessionStorage.getItem('lg.deeplink') === launch) return;
      sessionStorage.setItem('lg.deeplink', launch);
    } catch {
      /* storage unavailable: navigate anyway */
    }
    navigate(dest, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After OS kill / Mini App reopen: resume GPS for an active trip without waiting for OrderDetail.
  useEffect(() => {
    if (!isDriver) {
      stopDriverLocationSession();
      return;
    }
    void resumeDriverLocationSessions();
    return () => {
      /* keep session across shell remounts for dual-role switch handled above */
    };
  }, [isDriver]);
  return (
    <div className="app">
      <Suspense fallback={<Spinner />}>
      <Routes>
        {isDriver ? (
          <>
            <Route path="/" element={<DriverDashboard />} />
            <Route path="/find" element={<FindCargo />} />
            <Route path="/ads/:id" element={<DriverAdDetail />} />
            <Route path="/bids" element={<MyBids />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/vehicles" element={<Vehicles />} />
          </>
        ) : (
          <>
            <Route path="/" element={<ClientDashboard />} />
            <Route path="/ads" element={<MyAds />} />
            <Route path="/browse" element={<BrowseAds />} />
            <Route path="/ads/new" element={<CreateAd />} />
            <Route path="/ads/:id/edit" element={<CreateAd />} />
            <Route path="/ads/:id" element={<ClientAdDetail />} />
          </>
        )}
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:id" element={<OrderDetail />} />
        <Route path="/orders/:id/tracking" element={<OrderTracking />} />
        <Route path="/orders/:id/complaint" element={<Complaint />} />
        <Route path="/chats" element={<Chats />} />
        <Route path="/chats/:id" element={<ChatRoom />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/wallet" element={<Wallet />} />
        <Route path="/reviews" element={<Reviews />} />
        <Route path="/qr" element={<QrScan />} />
        <Route path="/track/:token" element={<PublicTrack />} />
        <Route path="/profile" element={<Profile />} />
        {moduleRoutes(isDriver ? 'driver' : 'client')}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      <nav className="tabbar">
        {isDriver ? (
          <>
            <Tab to="/" icon="home" label={t('Главная')} />
            <Tab to="/find" icon="search" label={t('Грузы')} />
            <Tab to="/bids" icon="tag" label={t('Ставки')} />
          </>
        ) : (
          <>
            <Tab to="/" icon="home" label={t('Главная')} />
            <Tab to="/ads" icon="box" label={t('Мои грузы')} />
            <Tab to="/browse" icon="search" label={t('Биржа')} />
          </>
        )}
        <Tab to="/orders" icon="truck" label={t('Заказы')} />
        <Tab to="/chats" icon="chat" label={t('Чаты')} count={unread.chats} />
        <Tab to="/profile" icon="user" label={t('Профиль')} count={unread.notifications} />
      </nav>
      <ToastHost />
    </div>
  );
}
