import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { ToastHost } from '../../components/ui';
import Profile from '../../screens/Profile';
import { t } from '../../i18n';
import Dashboard from './Dashboard';
import OrdersList from './OrdersList';
import OrderDetail from './OrderDetail';
import AssignDriver from './AssignDriver';
import { ClientDetail, ClientsList, DriverDetail, DriversList } from './People';
import DriverDocuments from './DriverDocuments';
import { ComplaintDetail, ComplaintsList } from './Complaints';
import Statistics from './Statistics';
import Monitoring from './Monitoring';
import OrdersMap from './OrdersMap';
import BulkOperations from './BulkOperations';
import Export from './Export';
import './styles.css';

const icons = {
  home: 'M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
  truck: 'M1 4h14v12H1zM15 9h4l4 4v3h-8M5.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM18.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
};

function Tab({ to, icon, label }: { to: string; icon: keyof typeof icons; label: string }) {
  return (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={icons[icon]} />
      </svg>
      {label}
    </NavLink>
  );
}

/** Full shell for the dispatcher role (own routes and tab bar). */
export default function DispatcherApp() {
  return (
    <div className="app">
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/orders" element={<OrdersList />} />
        <Route path="/orders/map" element={<OrdersMap />} />
        <Route path="/orders/bulk" element={<BulkOperations />} />
        <Route path="/orders/:id" element={<OrderDetail />} />
        <Route path="/orders/:id/assign" element={<AssignDriver />} />
        <Route path="/drivers" element={<DriversList />} />
        <Route path="/drivers/documents" element={<DriverDocuments />} />
        <Route path="/drivers/:id" element={<DriverDetail />} />
        <Route path="/clients" element={<ClientsList />} />
        <Route path="/clients/:id" element={<ClientDetail />} />
        <Route path="/complaints" element={<ComplaintsList />} />
        <Route path="/complaints/:id" element={<ComplaintDetail />} />
        <Route path="/statistics" element={<Statistics />} />
        <Route path="/monitoring" element={<Monitoring />} />
        <Route path="/export" element={<Export />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <nav className="tabbar">
        <Tab to="/" icon="home" label={t('Обзор')} />
        <Tab to="/orders" icon="box" label={t('Заказы')} />
        <Tab to="/drivers" icon="truck" label={t('Водители')} />
        <Tab to="/clients" icon="users" label={t('Клиенты')} />
        <Tab to="/profile" icon="user" label={t('Профиль')} />
      </nav>
      <ToastHost />
    </div>
  );
}
