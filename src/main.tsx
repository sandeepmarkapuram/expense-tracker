import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import PrivacyPolicy from './components/PrivacyPolicy';
import './index.css';

// The only other route. It needs no sign-in, so Google's reviewers can open it.
const isPrivacy = /^\/privacy\/?$/.test(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPrivacy ? <PrivacyPolicy /> : <App />}
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
