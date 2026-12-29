import React from 'react';
import ReactDOM from 'react-dom/client';
import AppRouter from './router/appRouter';
import { AuthProvider } from './context/AuthContext';
import { GlobalAlertModal } from './components/common/GlobalAlertModal';
import { ConfirmProvider, showConfirm } from './components/ConfirmDialog';
import { trackSiteVisit } from './utils/siteVisit';
import './index.css';

Object.defineProperty(window, 'alert', {
  writable: true,
  configurable: true,
  value: (msg?: any) => {
    window.dispatchEvent(new CustomEvent('smartqueue-alert', { detail: String(msg || '') }));
  },
});

Object.defineProperty(window, 'confirm', {
  writable: true,
  configurable: true,
  value: (msg?: any) => {
    void showConfirm({
      title: 'אישור פעולה',
      message: String(msg || ''),
      confirmText: 'אישור',
      cancelText: 'ביטול',
    });
    return false;
  },
});

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Failed to find the root element. Application cannot mount.');
}

trackSiteVisit();

ReactDOM.createRoot(rootElement).render(
  <AuthProvider>
    <ConfirmProvider>
      <AppRouter />
      <GlobalAlertModal />
    </ConfirmProvider>
  </AuthProvider>
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.error('ServiceWorker registration failed:', err);
    });
  });
}
