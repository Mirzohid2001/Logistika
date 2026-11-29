import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './auth';
import { initTelegram, insideTelegram } from './telegram';
import './styles.css';

initTelegram();
if (insideTelegram) document.documentElement.dataset.tg = '1';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* Hash routing: Telegram opens one fixed URL, and static hosting needs no rewrites. */}
    <HashRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </HashRouter>
  </React.StrictMode>,
);
