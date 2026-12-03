import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './auth';
import { ThemeProvider } from './theme/ThemeContext';
import { initTelegram, insideTelegram } from './telegram';
import './styles.css';

initTelegram();
if (insideTelegram) document.documentElement.dataset.tg = '1';
try {
  const stored = localStorage.getItem('lg.theme-preference');
  if (stored === 'light' || stored === 'dark') document.documentElement.setAttribute('data-theme', stored);
} catch {
  /* ignore */
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* Hash routing: Telegram opens one fixed URL, and static hosting needs no rewrites. */}
    <HashRouter>
      <ThemeProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ThemeProvider>
    </HashRouter>
  </React.StrictMode>,
);
