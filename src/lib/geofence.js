import { locationById } from './config.js';

// Location at clock-in and clock-out (Legal sign-off, Judy Huang, 2026-12-03). Off
// until `geoClockIn` is on (geoNotice.js). What we committed to Legal:
// - The phone is asked once, at the tap on Clock in or Clock out. Never in the
//   background (no position watching, no repeat timers), never off shift.
// - The decision is made here, on the phone. The position never leaves this function:
//   it isn't returned, logged, stored or sent. Only the result goes to Lotus: `pass`
//   or `fail`, plus which lab it was checked against.
// - Anyone can clock in another way (the lab laptop asks nothing; a result other than
//   `pass` never blocks, it only asks a manager to confirm in Review).
//
// Each lab's geofence is in public/config.js: `geofence: { lat, lon, radiusM }`, the
// lab's own address, not anyone's position.

// The results Lotus keeps. Nothing else is ever sent.
export const GEO = {
  pass: { label: 'At the lab', tone: 'on' },
  fail: { label: 'Not at the lab', tone: 'warn' },
  // The phone couldn't say (no signal, timed out, permission off in Settings).
  unavailable: { label: 'Location unavailable', tone: 'warn' },
  // They chose another way on the notice, so the phone was never asked.
  not_shared: { label: 'Location not shared', tone: 'muted' },
};
export const GEO_RESULTS = Object.keys(GEO);
export const geoConfirmed = (g) => g === 'pass';
// A clock-in or out with one of these asks a manager to confirm in Review.
export const needsGeoReview = (g) => !!g && g !== 'pass';

export const TIMEOUT_MS = 8000;
// GPS indoors is often off by tens of metres: a reading counts as at the lab when the
// lab is within its accuracy circle, up to this much extra.
export const MAX_ACCURACY_M = 100;

export const fenceOf = (site) => {
  const f = locationById(site)?.geofence;
  return f && Number.isFinite(+f.lat) && Number.isFinite(+f.lon) && +f.radiusM > 0 ? { lat: +f.lat, lon: +f.lon, radiusM: +f.radiusM } : null;
};

// Metres between two points on the earth (haversine).
export function metresBetween(a, b) {
  const R = 6371e3, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** pass or fail for one reading against one lab's fence. Pure: nothing is kept. */
export function decide(reading, fence) {
  if (!reading || !fence) return 'unavailable';
  const slack = Math.min(Math.max(0, Number(reading.accuracy) || 0), MAX_ACCURACY_M);
  return metresBetween({ lat: reading.lat, lon: reading.lon }, fence) <= fence.radiusM + slack ? 'pass' : 'fail';
}

/**
 * Ask the phone once and answer `{ geo, geoSite }`. Never rejects. `geo` is '' when
 * the lab has no fence set (nothing to check against), so nothing is flagged.
 */
export function checkAtLab(site, { geolocation = typeof navigator !== 'undefined' ? navigator.geolocation : null, timeout = TIMEOUT_MS } = {}) {
  const fence = fenceOf(site);
  if (!fence) return Promise.resolve({ geo: '', geoSite: site || '' });
  if (!geolocation) return Promise.resolve({ geo: 'unavailable', geoSite: site });
  return new Promise((resolve) => {
    let done = false;
    const finish = (geo) => { if (!done) { done = true; resolve({ geo, geoSite: site }); } };
    // A phone that never answers (some browsers ignore `timeout` while a permission
    // prompt is up) still finishes.
    const guard = setTimeout(() => finish('unavailable'), timeout + 2000);
    try {
      geolocation.getCurrentPosition(
        (pos) => { clearTimeout(guard); finish(decide({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy }, fence)); },
        () => { clearTimeout(guard); finish('unavailable'); },
        { enableHighAccuracy: true, timeout, maximumAge: 0 },
      );
    } catch {
      clearTimeout(guard);
      finish('unavailable');
    }
  });
}
