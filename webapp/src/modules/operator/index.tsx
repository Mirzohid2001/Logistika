import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { ToastHost } from '../../components/ui';
import Profile from '../../screens/Profile';
import { t } from '../../i18n';
import Dashboard from './Dashboard';
import Orders from './Orders';
import OrderDetail from './OrderDetail';
import Problems from './Problems';
import Payments from './Payments';
import History from './History';
import Logs from './Logs';
import Stats from './Stats';
import Bulk from './Bulk';
import Export from './Export';
import { ComplaintDetail, Complaints } from './Complaints';
import DriverDocuments from '../dispatcher/DriverDocuments';
import './styles.css';

const icons = {
  home: 'M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z',
  truck: 'M1 4h14v12H1zM15 9h4l4 4v3h-8M5.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM18.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  alert: 'M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  flag: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7',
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

/** Full shell for the operator role ("updater" in the API): own routes and tab bar. */
export default function OperatorApp() {
  return (
    <div className="app">
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:id" element={<OrderDetail />} />
        <Route path="/problems" element={<Problems />} />
        <Route path="/payments" element={<Payments />} />
        <Route path="/history" element={<History />} />
        <Route path="/logs" element={<Logs />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/bulk" element={<Bulk />} />
        <Route path="/export" element={<Export />} />
        <Route path="/complaints" element={<Complaints />} />
        <Route path="/complaints/:id" element={<ComplaintDetail />} />
        <Route path="/drivers/documents" element={<DriverDocuments linkDrivers={false} />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <nav className="tabbar">
        <Tab to="/" icon="home" label={t('Обзор')} />
        <Tab to="/orders" icon="truck" label={t('Заказы')} />
        <Tab to="/problems" icon="alert" label={t('Проблемы')} />
        <Tab to="/complaints" icon="flag" label={t('Жалобы')} />
        <Tab to="/profile" icon="user" label={t('Профиль')} />
      </nav>
      <ToastHost />
    </div>
  );
}
