import { DEMO } from './config.js';

// Location-at-clock-in DEMO, for showing the team how it will work before the
// backend is built (David, 2026-12-08). Runs only when all three hold:
// - started with `npm run demo:geo` (Vite mode `geodemo`, which sets VITE_GEO_DEMO),
//   so no normal or GitHub Pages build ever includes it switched on;
// - on localhost;
// - on demo data (no flow addresses), so nothing reaches SharePoint or email.
// The phone's location is never read here: the presenter picks what the "phone"
// answers (at the lab, away, or location off) from a bar on the operator page.
const LOCAL = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const GEO_DEMO = () => import.meta.env?.VITE_GEO_DEMO === '1' && LOCAL && DEMO;

export const DEMO_PHONE = [
  { id: 'pass', label: 'At the lab' },
  { id: 'fail', label: 'Away from the lab' },
  { id: 'unavailable', label: 'Location off' },
];
const KEY = 'lotus-geo-demo-phone';
export const demoPhone = () => { try { return sessionStorage.getItem(KEY) || 'pass'; } catch { return 'pass'; } };
export const setDemoPhone = (v) => { try { sessionStorage.setItem(KEY, v); } catch { /* this tab only */ } };

// Stands in for checkAtLab: answers what the presenter picked, after a short pause like
// a real phone, in the same `{ geo, geoSite }` shape.
export const demoCheckAtLab = (site) => new Promise((resolve) => setTimeout(() => resolve({ geo: demoPhone(), geoSite: site || '' }), 900));
