import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import './styles/globals.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';

// ── Narrowly-scoped console filters for uncatchable native/library logs ──
const originalWarn = console.warn;
console.warn = (...args) => {
  if (typeof args[0] === 'string' && args[0].includes('Cross-Origin-Opener-Policy policy would block the window.closed call.')) {
    return;
  }
  originalWarn(...args);
};
// ───────────────────────────────────────────────────────────────────────

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

import { registerSW } from 'virtual:pwa-register';

let updateReady = false;
const updateSW = registerSW({
  onNeedRefresh() {
    // Do NOT reload here. A reload would kill a running AR session or an in-progress design.
    updateReady = true;
  },
});

// Install the waiting update (without reloading) when the tab is hidden and the person is not
// in the middle of AR or a generation. The new version is used on the next open.
document.addEventListener('visibilitychange', () => {
  if (
    document.visibilityState === 'hidden' &&
    updateReady &&
    !location.pathname.startsWith('/measure-live') &&
    !location.pathname.startsWith('/analysis')
  ) {
    updateReady = false;
    updateSW(false);
  }
});
