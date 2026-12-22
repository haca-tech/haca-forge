import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { installFileUrlRefresh } from './lib/fileUrls';
import { captureInstallPrompt } from './hooks/useInstallApp';

// Expired signed file URLs (images, videos, downloads) get one fresh URL from the API.
installFileUrlRefresh();

// "Install the app": keep the browser's install event for the profile menu (it fires early, once).
captureInstallPrompt();

// The service worker only makes the portal installable; it caches nothing (public/sw.js).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  });
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
