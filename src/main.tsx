import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { checkLiveWebBundleUpdate } from './lib/appUpdate';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .catch(() => {
        /* ignore in restricted WebViews */
      });
  });
}

if (import.meta.env.PROD) {
  let lastWebCheck = Date.now();
  const reloadGuardKey = 'fs:web_reload_ts';
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastWebCheck < 45_000) return;
    lastWebCheck = Date.now();
    void checkLiveWebBundleUpdate().then((hasNew) => {
      if (!hasNew) return;
      if (document.body.classList.contains('sheet-open')) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      try {
        const prevReload = Number(sessionStorage.getItem(reloadGuardKey) || 0);
        if (Date.now() - prevReload < 30_000) return;
        sessionStorage.setItem(reloadGuardKey, String(Date.now()));
      } catch {
        /* ignore */
      }
      location.reload();
    });
  });
}
