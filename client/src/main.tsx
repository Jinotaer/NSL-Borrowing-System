import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './app/App';
import { useAuthStore } from './stores/authStore';
import { UNAUTHORIZED_EVENT } from './services/api/client';
import './index.css';

window.addEventListener(UNAUTHORIZED_EVENT, () => useAuthStore.getState().clearSession());
void useAuthStore.getState().hydrate();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
