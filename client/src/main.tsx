import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './app/App';
import { useAuthStore } from './stores/authStore';
import { UNAUTHORIZED_EVENT } from './services/api/client';
import './index.css';

// The server rejected our token (expired, rotated secret, disabled account).
// Clear the session so ProtectedRoute redirects to /login; otherwise every
// dashboard query keeps 401ing and retrying behind a "logged in" shell.
window.addEventListener(UNAUTHORIZED_EVENT, () => useAuthStore.getState().clearSession());
// Re-validate the token restored from storage and refresh the cached profile
// (name/role can change between sessions) as early as possible.
void useAuthStore.getState().hydrate();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
