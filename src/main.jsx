import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { LocationNotice, OperatorGeoMock } from './views/GeoMock.jsx';
import './styles.css';
import './operator.css';
import './soft.css';
import './email.css';

// Fit scaling: laid out for 1536x864; smaller desktop windows scale the root font down to 0.8.
// Touch screens (tablets, phones) never scale: they're read at arm's length.
let raf = 0;
const fit = () => {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    const w = innerWidth, h = innerHeight;
    const s = w < 768 || matchMedia('(pointer: coarse)').matches ? 1 : Math.round(Math.min(1, Math.max(0.8, Math.min(w / 1536, h / 864))) * 1000) / 1000;
    document.documentElement.style.fontSize = `${16 * s}px`;
    document.documentElement.style.setProperty('--fit', s);
  });
};
fit();
addEventListener('resize', fit);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {new URLSearchParams(location.search).get('geomock') ? <div style={{ minHeight: '100dvh', background: 'var(--op-bg)', padding: '0 16px' }}>{(() => { const g = new URLSearchParams(location.search).get('geomock'); return g === 'notice' || g === 'declined' ? <LocationNotice state={g} wide={innerWidth > 700} /> : <OperatorGeoMock state={g} />; })()}</div> : <App />}
  </StrictMode>,
);

// Installable app (PWA): the service worker caches only the app's own files, never
// live data. Built site only, so the dev server always serves fresh code.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => { navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {}); });
}
