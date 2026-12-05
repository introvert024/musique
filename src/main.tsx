import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { DedicatedDisplayView } from './components/DedicatedDisplayView.tsx';
import { PhoneGuestView } from './components/PhoneGuestView.tsx';
import './index.css';

const params = new URLSearchParams(window.location.search);
const isDedicatedRoute =
  window.location.pathname === '/display' || params.get('display') === '1';
const isRemoteRoute =
  window.location.pathname === '/remote' || params.has('remote');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isRemoteRoute ? (
      <PhoneGuestView />
    ) : isDedicatedRoute ? (
      <DedicatedDisplayView />
    ) : (
      <App />
    )}
  </StrictMode>
);
