import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AudioBridgeView } from './components/AudioBridgeView.tsx';
import { DedicatedDisplayView } from './components/DedicatedDisplayView.tsx';
import { HeadphoneCueView } from './components/HeadphoneCueView.tsx';
import { PhoneGuestView } from './components/PhoneGuestView.tsx';
import { QrPopoutView } from './components/QrPopoutView.tsx';
import './index.css';

const params = new URLSearchParams(window.location.search);
const isAudioBridgeRoute =
  window.location.pathname === '/audio-bridge' || params.get('audio-bridge') === '1';
const isDedicatedRoute =
  window.location.pathname === '/display' || params.get('display') === '1';
const isQrRoute =
  window.location.pathname === '/qr' || params.get('qr') === '1';
const isCueRoute =
  window.location.pathname === '/cue' || params.get('cue') === '1';
const isRemoteRoute =
  window.location.pathname === '/remote' || params.has('remote');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAudioBridgeRoute ? (
      <AudioBridgeView />
    ) : isRemoteRoute ? (
      <PhoneGuestView />
    ) : isCueRoute ? (
      <HeadphoneCueView />
    ) : isQrRoute ? (
      <QrPopoutView />
    ) : isDedicatedRoute ? (
      <DedicatedDisplayView />
    ) : (
      <App />
    )}
  </StrictMode>
);
