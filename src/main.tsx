import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { DedicatedDisplayView } from './components/DedicatedDisplayView.tsx';
import './index.css';

const isDedicatedRoute =
  window.location.pathname === '/display' ||
  window.location.search.includes('display=1');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isDedicatedRoute ? <DedicatedDisplayView /> : <App />}
  </StrictMode>
);
