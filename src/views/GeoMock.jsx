// MOCKUP ONLY (2026-12-01): live geo-tracking map for Today. Sample operators,
// illustrative map drawing (no tiles), not wired to any flow. Not for merge.
import { useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Crosshair, Eye, Laptop, LifeBuoy, UserCheck, LocateOff, MapPin, Minus, Plus, ChevronRight, Navigation, LogIn, TriangleAlert, Settings2 } from 'lucide-react';
import { Avatar, Group, Row, Segmented, Tag } from '../components/ui.jsx';
import { BigButton, Card, Label, Pill } from '../components/Soft.jsx';
import mark from '../assets/centific-mark.png';
import './geomock.css';

// ---------- Projection (Web Mercator) ----------
const R = 6378137;
const mx = (lon) => (lon * Math.PI / 180) * R;
const my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;
const FT = 0.3048;
const MI = 1609.344;

// ---------- Labs ----------
export const LABS = {
  RMD: {
    id: 'RMD', name: 'Redmond Lab', addr: '17275 NE 67th Court, Redmond, WA 98052', lat: 47.6641, lon: -122.1052, grid: 0,
    water: [
      [[47.6505, -122.112], [47.648, -122.1], [47.64, -122.088], [47.625, -122.077], [47.6, -122.065], [47.57, -122.07], [47.58, -122.095], [47.61, -122.11], [47.635, -122.118]],
    ],
    rivers: [[[47.6505, -122.112], [47.66, -122.12], [47.672, -122.126], [47.69, -122.134], [47.71, -122.15], [47.73, -122.165]]],
    parks: [
      [[47.669, -122.122], [47.666, -122.112], [47.658, -122.108], [47.6505, -122.111], [47.652, -122.122], [47.66, -122.127]],
    ],
    highways: [{ name: 'SR 520', at: 1, pts: [[47.63, -122.14], [47.645, -122.128], [47.658, -122.117], [47.6655, -122.1085], [47.6675, -122.103]] }],
    roads: [
      { name: 'Redmond Way', at: 2, pts: [[47.69, -122.14], [47.679, -122.128], [47.6735, -122.118], [47.67, -122.108], [47.6675, -122.103], [47.66, -122.085], [47.65, -122.06], [47.64, -122.03]] },
      { name: 'Avondale Rd NE', at: 2, pts: [[47.6675, -122.103], [47.675, -122.103], [47.69, -122.098], [47.71, -122.09], [47.73, -122.085]] },
      { name: 'Union Hill Rd NE', at: 2, pts: [[47.6735, -122.104], [47.675, -122.085], [47.678, -122.06], [47.68, -122.03]] },
      { name: 'W Lake Sammamish Pkwy', at: 2, pts: [[47.668, -122.125], [47.655, -122.123], [47.64, -122.119], [47.62, -122.115]] },
      { name: 'E Lake Sammamish Pkwy', at: 2, pts: [[47.66, -122.095], [47.645, -122.085], [47.625, -122.075], [47.6, -122.06]] },
      { name: 'NE 70th St', at: 1, pts: [[47.667, -122.127], [47.667, -122.108]] },
      { name: 'NE 67th Ct', at: 0, minor: true, pts: [[47.6641, -122.1085], [47.6641, -122.1015]] },
    ],
    places: [
      { name: 'Downtown Redmond', lat: 47.6765, lon: -122.1215 },
      { name: 'Marymoor Park', lat: 47.6605, lon: -122.1175, park: true },
      { name: 'Lake Sammamish', lat: 47.622, lon: -122.093, water: true },
    ],
  },
  MTV: {
    id: 'MTV', name: 'Mountain View Lab', addr: '1667 Plymouth St, Mountain View, CA 94043', lat: 37.4186, lon: -122.0862, grid: -32,
    water: [
      [[37.6, -122.3], [37.6, -121.8], [37.44, -121.8], [37.43, -121.95], [37.437, -122.02], [37.437, -122.06], [37.434, -122.09], [37.44, -122.11], [37.45, -122.15], [37.48, -122.2], [37.5, -122.3]],
      [[37.4325, -122.09], [37.4335, -122.0835], [37.4305, -122.083], [37.43, -122.088]],
    ],
    rivers: [[[37.44, -122.064], [37.42, -122.066], [37.4, -122.068], [37.38, -122.072]]],
    parks: [[[37.4345, -122.093], [37.437, -122.062], [37.428, -122.07], [37.4265, -122.086]]],
    highways: [
      { name: 'US 101', at: 3, pts: [[37.432, -122.13], [37.4245, -122.11], [37.417, -122.095], [37.412, -122.082], [37.405, -122.065], [37.398, -122.045], [37.392, -122.02]] },
      { name: 'SR 85', at: 1, pts: [[37.4055, -122.063], [37.39, -122.066], [37.37, -122.07]] },
    ],
    roads: [
      { name: 'Shoreline Blvd', at: 1, pts: [[37.44, -122.081], [37.42, -122.0805], [37.4, -122.08], [37.385, -122.079]] },
      { name: 'Rengstorff Ave', at: 1, pts: [[37.432, -122.096], [37.42, -122.095], [37.4, -122.094], [37.385, -122.092]] },
      { name: 'Charleston Rd', at: 1, pts: [[37.428, -122.118], [37.4215, -122.096], [37.4205, -122.075], [37.418, -122.06]] },
      { name: 'Amphitheatre Pkwy', at: 1, pts: [[37.4225, -122.088], [37.4235, -122.078], [37.426, -122.068]] },
      { name: 'San Antonio Rd', at: 1, pts: [[37.43, -122.112], [37.41, -122.11], [37.395, -122.108]] },
      { name: 'Central Expy', at: 2, pts: [[37.41, -122.12], [37.4, -122.09], [37.392, -122.065], [37.385, -122.04]] },
      { name: 'El Camino Real', at: 2, pts: [[37.4, -122.125], [37.39, -122.095], [37.38, -122.07], [37.372, -122.045]] },
      { name: 'Plymouth St', at: 0, minor: true, pts: [[37.4192, -122.0895], [37.4180, -122.0830]] },
    ],
    places: [
      { name: 'Downtown Mountain View', lat: 37.3935, lon: -122.0795 },
      { name: 'Shoreline Park', lat: 37.4315, lon: -122.0745, park: true },
      { name: 'SF Bay', lat: 37.455, lon: -122.07, water: true },
    ],
  },
};

// Sample operators for the mock (names match the demo roster). Offsets in metres
// from the lab (east, north); `loc` is what the map knows about them.
const NOW = '2:40 PM';
const PEOPLE = {
  RMD: [
    { name: 'Avery Lin', shift: 'Morning', robot: 'Robot 1', time: '7:00–12:30', st: 'out', in: '6:56 AM', out: '12:34 PM' },
    { name: 'Jordan Pike', shift: 'Morning', robot: 'Robot 1', time: '7:00–12:30', st: 'out', in: '7:01 AM', out: '12:31 PM' },
    { name: 'Sam Okafor', shift: 'Morning', robot: 'Robot 2', time: '7:00–12:30', st: 'out', in: '6:58 AM', out: '12:30 PM' },
    { name: 'Riley Chen', shift: 'Morning', robot: 'Robot 2', time: '7:00–12:30', st: 'out', in: '7:04 AM', out: '12:29 PM' },
    { name: 'Morgan Diaz', shift: 'Afternoon', robot: 'Robot 1', time: '12:00–5:30', st: 'in', in: '11:58 AM', loc: { e: -95, n: 55 }, seen: 'now' },
    { name: 'Casey Novak', shift: 'Afternoon', robot: 'Robot 1', time: '12:00–5:30', st: 'late', loc: { e: -1950, n: 1720 }, seen: '1 min ago' },
    { name: 'Priya Raman', shift: 'Afternoon', robot: 'Robot 2', time: '12:00–5:30', st: 'in', in: '11:55 AM', loc: { e: 70, n: -80 }, seen: 'now' },
    { name: 'Jamie Ortiz', shift: 'Afternoon', robot: 'Robot 2', time: '12:00–5:30', st: 'in', in: '12:03 PM', off: '1:15 PM' },
    { name: 'Quinn Hale', shift: 'Night', robot: 'Robot 1', time: '5:00–11:00', st: 'next' },
    { name: 'Taylor Brooks', shift: 'Night', robot: 'Robot 1', time: '5:00–11:00', st: 'next' },
    { name: 'Drew Sato', shift: 'Night', robot: 'Robot 2', time: '5:00–11:00', st: 'next' },
    { name: 'Reese Park', shift: 'Night', robot: 'Robot 2', time: '5:00–11:00', st: 'next' },
  ],
  MTV: [
    { name: 'Alex Moreno', shift: 'Morning', robot: 'Robot 3', time: '7:00–12:30', st: 'out', in: '6:52 AM', out: '12:33 PM' },
    { name: 'Blair Kim', shift: 'Morning', robot: 'Robot 3', time: '7:00–12:30', st: 'out', in: '6:59 AM', out: '12:30 PM' },
    { name: 'Cameron Wu', shift: 'Afternoon', robot: 'Robot 3', time: '12:00–5:30', st: 'in', in: '11:57 AM', loc: { e: 80, n: 75 }, seen: 'now' },
    { name: 'Dana Ito', shift: 'Afternoon', robot: 'Robot 3', time: '12:00–5:30', st: 'in', in: '12:01 PM', loc: { e: 420, n: -250 }, seen: '2 min ago', outside: true },
    { name: 'Kai Nakamura', shift: 'Afternoon', robot: 'Robot 4', time: '12:00–5:30', st: 'in', in: '11:54 AM', loc: { e: -90, n: -60 }, seen: 'now' },
    { name: 'Lena Fox', shift: 'Afternoon', robot: 'Robot 4', time: '12:00–5:30', st: 'late', loc: { e: 2600, n: -2900 }, seen: '1 min ago' },
    { name: 'Noor Haddad', shift: 'Night', robot: 'Robot 3', time: '5:00–11:00', st: 'next' },
    { name: 'Eli Brandt', shift: 'Night', robot: 'Robot 3', time: '5:00–11:00', st: 'next' },
  ],
};

const dist = (l) => Math.hypot(l.e, l.n);
const miles = (m) => (m < 0.1 * MI ? `${Math.round(m / FT / 10) * 10} ft` : `${(m / MI).toFixed(1)} mi`);
const where = (p) => {
  if (p.off) return { tone: 'muted', text: `Location off since ${p.off}`, icon: <LocateOff size={12} /> };
  if (!p.loc) return null;
  const d = dist(p.loc);
  if (d <= 500 * FT) return { tone: 'on', text: 'Inside the geofence', icon: <MapPin size={12} /> };
  return { tone: 'warn', text: `${miles(d)} from the lab`, icon: <Navigation size={12} /> };
};
const STATUS = {
  in: { tone: 'on', label: 'On site' },
  out: { tone: 'muted', label: 'Checked out' },
  late: { tone: 'warn', label: 'Not here yet' },
  next: { tone: 'muted', label: 'Upcoming' },
};
const markerTone = (p) => (p.st === 'late' || p.outside ? 'warn' : 'on');

// ---------- Map drawing ----------
function useSize() {
  const ref = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

function LabMap({ lab, zoom, selected, phone }) {
  const [ref, { w, h }] = useSize();
  const L = LABS[lab];
  const cx = mx(L.lon), cy = my(L.lat);
  const k = Math.cos(L.lat * Math.PI / 180); // mercator metres -> ground metres
  const m = Math.min(w, h) || 1;
  // ground metres per pixel: lab zoom shows the geofence at ~17% of the short side; area zoom fits 3 mi.
  const mpp = zoom === 'lab' ? (500 * FT) / (m * (phone ? 0.17 : 0.13)) : (3 * MI) / (m * 0.44);
  const P = (lat, lon) => [w / 2 + (mx(lon) - cx) * k / mpp, h / 2 - (my(lat) - cy) * k / mpp];
  const E = (e, n) => [w / 2 + e / mpp, h / 2 - n / mpp];
  const ext2 = (pts) => {
    if (pts.length < 2) return pts;
    // Only open ends far from the lab run on past the map edge; ends near it are junctions.
    const far = ([a, b]) => Math.hypot((b - L.lon) * 111320 * k, (a - L.lat) * 110540) > 2500;
    const f = (a, b) => (far(b) ? [b[0] + (b[0] - a[0]) * 6, b[1] + (b[1] - a[1]) * 6] : b);
    return [f(pts[1], pts[0]), ...pts, f(pts[pts.length - 2], pts[pts.length - 1])];
  };
  const path = (pts, close) => (close ? pts : ext2(pts)).map(([a, b], i) => `${i ? 'L' : 'M'}${P(a, b).map((v) => v.toFixed(1)).join(',')}`).join('') + (close ? 'Z' : '');

  // A light street grid, rotated to the neighbourhood, with gaps so it reads as streets.
  const grid = [];
  const step = Math.max(130, 18 * mpp);
  const ext = Math.hypot(w, h) * mpp * 0.6;
  const rot = (L.grid * Math.PI) / 180;
  const rp = (e, n) => E(e * Math.cos(rot) - n * Math.sin(rot), e * Math.sin(rot) + n * Math.cos(rot));
  for (let i = -Math.ceil(ext / step); i <= Math.ceil(ext / step); i++) {
    for (const dir of [0, 1]) {
      const seed = Math.abs(Math.sin(i * 12.9898 + dir * 78.233) * 43758.5453) % 1;
      if (seed < 0.18) continue;
      const a = -ext * (0.4 + seed * 0.6), b = ext * (0.4 + ((seed * 7) % 1) * 0.6);
      const [x1, y1] = dir ? rp(i * step, a) : rp(a, i * step);
      const [x2, y2] = dir ? rp(i * step, b) : rp(b, i * step);
      grid.push(<line key={`${dir}${i}`} x1={x1} y1={y1} x2={x2} y2={y2} />);
    }
  }
  const fence = (500 * FT) / mpp;
  const ring = (3 * MI) / mpp;
  const [px, py] = [w / 2, h / 2];
  const live = PEOPLE[lab].filter((p) => p.loc && (p.st === 'in' || p.st === 'late'));
  const atLab = live.filter((p) => dist(p.loc) <= 500 * FT);
  const people = zoom === 'area' ? live.filter((p) => dist(p.loc) > 500 * FT) : live;
  const labelAt = (r) => { const pts = r.pts; const i = Math.min(r.at, pts.length - 1); return P(...pts[i]); };

  return (
    <div className="gm-map" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} className="gm-svg" aria-hidden="true">
          <rect width={w} height={h} className="gm-land" />
          <g className="gm-grid">{grid}</g>
          {L.parks.map((p, i) => <path key={i} d={path(p, true)} className="gm-park" />)}
          {L.water.map((p, i) => <path key={i} d={path(p, true)} className="gm-water" />)}
          {L.rivers.map((p, i) => <path key={i} d={path(p)} className="gm-river" />)}
          {L.roads.filter((r) => !r.minor || zoom === 'lab').map((r) => <path key={r.name} d={r.minor ? path(r.pts, false).replace(/^/, '') : path(r.pts)} className={clsx('gm-road-case', r.minor && 'is-minor')} />)}
          {L.roads.filter((r) => !r.minor || zoom === 'lab').map((r) => <path key={r.name} d={path(r.pts)} className={clsx('gm-road', r.minor && 'is-minor')} />)}
          {L.highways.map((r) => <path key={r.name} d={path(r.pts)} className="gm-hwy-case" />)}
          {L.highways.map((r) => <path key={r.name} d={path(r.pts)} className="gm-hwy" />)}
          {L.places.map((p) => { const [x, y] = P(p.lat, p.lon); if (x < 90 || x > w - 90 || y < 80 || y > h - 70) return null; return <text key={p.name} x={x} y={y} className={clsx('gm-place', p.park && 'is-park', p.water && 'is-water')} textAnchor="middle">{p.name}</text>; })}
          {[...(zoom === 'lab' ? L.roads : []), ...L.highways].map((r) => { const [x, y] = labelAt(r); if (x < 60 || x > w - 60 || y < 80 || y > h - 70) return null; return <text key={r.name} x={x} y={y - 6} className="gm-road-label" textAnchor="middle">{r.name}</text>; })}
          {ring < Math.hypot(w, h) && <circle cx={px} cy={py} r={ring} className="gm-ring" />}
          <circle cx={px} cy={py} r={fence} className="gm-fence" />
        </svg>
      )}
      {w > 0 && (
        <>
          {ring < Math.hypot(w, h) && <span className="gm-ring-label" style={{ left: px, top: py - ring }}>3 mi</span>}
          {zoom === 'lab' && <span className="gm-fence-label" style={{ left: px + fence * 0.71, top: py - fence * 0.71 }}>500 ft geofence</span>}
          {people.map((p) => {
            const [x, y] = E(p.loc.e, p.loc.n);
            const inView = x > 34 && x < w - 34 && y > 34 && y < h - 34;
            if (!inView) {
              // Off the map: a chip on the nearest edge, pointing at them.
              const ang = Math.atan2(y - py, x - px);
              const t = Math.min((w / 2 - 70) / Math.abs(Math.cos(ang) || 1e-6), (h / 2 - 70) / Math.abs(Math.sin(ang) || 1e-6));
              const ex = px + Math.cos(ang) * t, ey = Math.max(108, py + Math.sin(ang) * t);
              return (
                <div key={p.name} className={clsx('gm-edge', `is-${markerTone(p)}`)} style={{ left: ex, top: ey }}>
                  <Navigation size={12} style={{ rotate: `${(ang * 180) / Math.PI + 45}deg` }} />
                  {p.name.split(' ')[0]} · {miles(dist(p.loc))}
                </div>
              );
            }
            return (
              <div key={p.name} className={clsx('gm-person', `is-${markerTone(p)}`, selected === p.name && 'is-selected')} style={{ left: x, top: y }}>
                <span className="gm-person-dot"><Avatar name={p.name} /></span>
                {(selected === p.name || zoom === 'area' || !phone) && <span className="gm-person-name">{p.name.split(' ')[0]}</span>}
                {selected === p.name && (
                  <div className={clsx('gm-callout', x < px ? 'is-left' : 'is-right')} role="dialog" aria-label={p.name}>
                    <div className="gm-callout-title">{p.name} <Tag tone={STATUS[p.st].tone}>{STATUS[p.st].label}</Tag></div>
                    <div className="gm-callout-sub">{p.robot} · {p.shift} {p.time}{p.st === 'late' ? ' · due 12:00 PM' : ` · in at ${p.in}`}</div>
                    <div className="gm-callout-sub"><Navigation size={12} /> {miles(dist(p.loc))} from {lab} · updated {p.seen}</div>
                  </div>
                )}
              </div>
            );
          })}
          <div className="gm-poi" style={{ left: px, top: py }}>
            <span className="gm-poi-pin"><img src={mark} alt="" /></span>
            <span className="gm-poi-label">{lab}{zoom === 'area' && atLab.length ? <span className="gm-poi-count"> · {atLab.length} inside</span> : null}</span>
          </div>
        </>
      )}
    </div>
  );
}

// Zoomed-out West Coast with the two labs (no lab chosen yet).
const COAST = [[49.0, -124.8], [48.4, -124.7], [47.9, -124.6], [46.9, -124.1], [46.25, -124.05], [45.5, -123.95], [44.6, -124.07], [43.4, -124.25], [42.8, -124.5], [42.0, -124.2], [41.0, -124.1], [40.4, -124.4], [39.8, -123.85], [38.95, -123.7], [38.3, -123.05], [37.8, -122.5], [37.5, -122.5], [37.1, -122.3], [36.95, -122.0], [36.8, -121.8], [36.6, -121.9], [36.2, -121.7], [35.6, -121.2], [34.5, -120.6], [34.0, -118.5], [33.0, -117.2], [32.5, -117.1], [30, -117], [30, -95], [52, -95], [52, -124.8]];
const SOUND = [[48.4, -124.7], [48.35, -123.4], [48.15, -122.75], [47.95, -122.55], [47.75, -122.42], [47.6, -122.36], [47.45, -122.38], [47.3, -122.45], [47.15, -122.6], [47.25, -122.75], [47.5, -122.6], [47.8, -122.65], [48.1, -122.85], [48.2, -123.4], [49.0, -123.2], [49.0, -124.8]];
const BAY = [[38.05, -122.45], [37.9, -122.33], [37.75, -122.2], [37.55, -122.12], [37.45, -122.05], [37.43, -122.1], [37.55, -122.25], [37.7, -122.38], [37.8, -122.42]];
const STATES = [{ name: 'Washington', lat: 47.3, lon: -120.6 }, { name: 'Oregon', lat: 44.0, lon: -120.6 }, { name: 'California', lat: 38.6, lon: -120.4 }];

function OverviewMap({ onPick, phone }) {
  const [ref, { w, h }] = useSize();
  const c = phone ? { lat: 41.6, lon: -122.2 } : { lat: 42.4, lon: -123.2 };
  const span = phone ? my(53.5) - my(30.5) : my(50.2) - my(35.2); // mercator metres to fit vertically
  const s = (h * 0.98) / span || 1;
  const P = (lat, lon) => [w / 2 + (mx(lon) - mx(c.lon)) * s, h / 2 - (my(lat) - my(c.lat)) * s];
  const path = (pts) => pts.map(([a, b], i) => `${i ? 'L' : 'M'}${P(a, b).map((v) => v.toFixed(1)).join(',')}`).join('') + 'Z';
  const line = (pts) => pts.map(([a, b], i) => `${i ? 'L' : 'M'}${P(a, b).map((v) => v.toFixed(1)).join(',')}`).join('');
  return (
    <div className="gm-map" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} className="gm-svg" aria-hidden="true">
          <rect width={w} height={h} className="gm-water" />
          <path d={path(COAST)} className="gm-land" />
          <path d={path(SOUND)} className="gm-water" />
          <path d={path(BAY)} className="gm-water" />
          <path d={line([[46.25, -124.0], [46.0, -118.9], [46.0, -117.0]])} className="gm-border" />
          <path d={line([[42.0, -124.2], [42.0, -117.0]])} className="gm-border" />
          <path d={line([[42.0, -120.0], [39.0, -120.0], [35.0, -114.6]])} className="gm-border" />
          {STATES.map((t) => { const [x, y] = P(t.lat, t.lon); return <text key={t.name} x={x} y={y} className="gm-state" textAnchor="middle">{t.name}</text>; })}
          <text {...(() => { const [x, y] = P(41.5, -128.2); return { x, y }; })()} className="gm-place is-water" textAnchor="middle">Pacific Ocean</text>
        </svg>
      )}
      {w > 0 && ['RMD', 'MTV'].map((id) => {
        const [x, y] = P(LABS[id].lat, LABS[id].lon);
        const on = PEOPLE[id].filter((p) => p.st === 'in').length;
        return (
          <button key={id} type="button" className="gm-poi is-small" style={{ left: x, top: y }} onClick={() => onPick(id)}>
            <span className="gm-poi-pin"><img src={mark} alt="" /></span>
            <span className="gm-poi-label">{LABS[id].name} · {on} on site</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------- Today page section ----------
export function GeoMapView({ lab: initialLab, zoom: initialZoom, selected, phone }) {
  const [lab, setLab] = useState(initialLab || null);
  const [zoom, setZoom] = useState(initialZoom || (initialLab === 'MTV' ? 'area' : 'lab'));
  const L = lab && LABS[lab];
  const people = lab ? PEOPLE[lab] : [];
  const onMap = people.filter((p) => p.loc && (p.st === 'in' || p.st === 'late'));
  const within = onMap.filter((p) => dist(p.loc) <= 3 * MI).length;
  const offCount = people.filter((p) => p.off).length;

  return (
    <div className="gm">
      <div className="gm-bar">
        <Segmented
          label="Lab"
          value={lab || ''}
          onChange={(v) => { setLab(v); setZoom(v === 'MTV' ? 'area' : 'lab'); }}
          options={[{ value: 'RMD', label: phone ? 'Redmond (RMD)' : 'Redmond Lab (RMD)' }, { value: 'MTV', label: phone ? 'Mountain View (MTV)' : 'Mountain View Lab (MTV)' }]}
        />
        <span className="gm-live"><span className="gm-live-dot" />Live · updated 12 s ago</span>
      </div>

      <div className={clsx('gm-card', !lab && 'is-overview')}>
        {lab ? <LabMap key={lab + zoom} lab={lab} zoom={zoom} selected={selected} phone={phone} /> : <OverviewMap phone={phone} onPick={(v) => { setLab(v); setZoom('lab'); }} />}

        {L ? (
          <div className="gm-addr">
            <img src={mark} alt="" className="gm-addr-mark" />
            <div>
              <div className="gm-addr-name">{L.name} ({L.id})</div>
              <div className="gm-addr-sub">{L.addr}</div>
            </div>
          </div>
        ) : (
          <div className="gm-pick">
            <div className="gm-pick-title">Choose a lab</div>
            <div className="gm-pick-sub">The map flies to it and shows operators on the clock nearby.</div>
          </div>
        )}

        {L && (
          <div className="gm-tools">
            <Segmented label="Zoom" size="sm" value={zoom} onChange={setZoom} options={[{ value: 'lab', label: 'Lab' }, { value: 'area', label: '3 mi' }]} />
            <div className="gm-zoom">
              <button type="button" className="gm-tool" aria-label="Zoom in"><Plus size={16} /></button>
              <button type="button" className="gm-tool" aria-label="Zoom out"><Minus size={16} /></button>
            </div>
            <button type="button" className="gm-tool gm-solo" aria-label="Back to the lab"><Crosshair size={16} /></button>
          </div>
        )}

        {L && (
          <div className="gm-legend">
            <span><i className="gm-key-fence" />500 ft geofence</span>
            <span><i className="gm-key-ring" />3 mi radius</span>
            <span><i className="gm-key-on" />On the clock</span>
            <span><i className="gm-key-warn" />Not in yet / outside</span>
          </div>
        )}

        {L && (offCount > 0 || onMap.length > 0) && (
          <div className="gm-counts">
            <b>{within}</b> within 3 mi{offCount ? <> · <span className="gm-off"><LocateOff size={12} /> {offCount} location off</span></> : null}
          </div>
        )}
      </div>

      {L ? <ScheduledList lab={lab} phone={phone} /> : <LabSummary onPick={(v) => { setLab(v); setZoom(v === 'MTV' ? 'area' : 'lab'); }} />}
    </div>
  );
}

function counts(list) {
  return {
    total: list.length,
    in: list.filter((p) => p.st === 'in').length,
    out: list.filter((p) => p.st === 'out').length,
    late: list.filter((p) => p.st === 'late').length,
    next: list.filter((p) => p.st === 'next').length,
  };
}

function LabSummary({ onPick }) {
  return (
    <Group title="Scheduled today">
      {['RMD', 'MTV'].map((id) => {
        const c = counts(PEOPLE[id]);
        return (
          <Row
            key={id}
            onClick={() => onPick(id)}
            leading={<span className="gm-lab-icon"><img src={mark} alt="" /></span>}
            title={<>{LABS[id].name} ({id})</>}
            subtitle={`${c.total} scheduled · ${c.in} on site · ${c.out} checked out · ${c.late} not here yet · ${c.next} upcoming`}
            trailing={<ChevronRight size={18} />}
          />
        );
      })}
    </Group>
  );
}

export function ScheduledList({ lab, phone }) {
  const list = PEOPLE[lab];
  const c = counts(list);
  const shifts = ['Morning', 'Afternoon', 'Night'].filter((s) => list.some((p) => p.shift === s));
  return (
    <section className="gm-list" data-mock="list">
      <div className="group-head"><h2 className="group-title">Scheduled today · {LABS[lab].name}</h2><span className="group-aside">as of {NOW}</span></div>
      <div className="gm-stats">
        <div className="gm-stat"><b>{c.total}</b><span>Scheduled</span></div>
        <div className="gm-stat is-on"><b>{c.in}</b><span>On site</span></div>
        <div className="gm-stat"><b>{c.out}</b><span>Checked out</span></div>
        <div className="gm-stat is-warn"><b>{c.late}</b><span>Not here yet</span></div>
        <div className="gm-stat"><b>{c.next}</b><span>Upcoming</span></div>
      </div>
      <div className="group-body">
        {shifts.map((s) => {
          const rows = list.filter((p) => p.shift === s);
          return (
            <div key={s} className="gm-shift">
              <div className="gm-shift-head"><span>{s}</span><span>{rows[0].time}</span></div>
              {rows.map((p) => {
                const wh = (p.st === 'in' || p.st === 'late') && where(p);
                return (
                  <Row
                    key={p.name}
                    leading={<Avatar name={p.name} tone={p.st === 'in' ? 'on' : p.st === 'late' ? 'warn' : 'muted'} />}
                    title={phone ? p.name : <>{p.name} <Tag tone={STATUS[p.st].tone}>{STATUS[p.st].label}</Tag></>}
                    subtitle={<span className="gm-sub">{phone && <Tag tone={STATUS[p.st].tone}>{STATUS[p.st].label}</Tag>}{p.robot}{wh && <span className={clsx('gm-where', `is-${wh.tone}`)}>{wh.icon}{wh.text}</span>}{p.outside && <span className="gm-where is-warn"><TriangleAlert size={12} />Outside the geofence</span>}</span>}
                    trailing={
                      <span className={clsx('gm-times', phone && 'is-phone')}>
                        <span className={clsx(!p.in && 'is-empty')}><small>In</small>{p.in || '—'}</span>
                        <span className={clsx(!p.out && 'is-empty')}><small>Out</small>{p.out || '—'}</span>
                      </span>
                    }
                  />
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="group-foot">Times come from the server at clock-in and clock-out. Location shows only while an operator is on the clock or within 30 minutes of their shift start.</p>
    </section>
  );
}

// ---------- Operator phone states (location permission) ----------
export function OperatorGeoMock({ state }) {
  return (
    <div className="op op-screen gm-op">
      <div className="gm-op-head">
        <Label className="op-center">Afternoon shift · 12:00–5:30 PM · Robot 1</Label>
        <h1 className="gm-op-title">Hi, Morgan</h1>
      </div>
      {state === 'ask' && (
        <>
          <Card className="gm-op-card">
            <div className="gm-op-icon is-coral"><MapPin size={22} /></div>
            <h2>Turn on location to clock in</h2>
            <p className="op-body">Lotus checks that you're at Redmond Lab when you clock in, and while you're on the clock. Your lead and admins see it only during your shift.</p>
            <button type="button" className="op-btn">Allow location</button>
          </Card>
          <div className="op-stage gm-op-stage">
            <BigButton disabled label="Clock in needs location"><LogIn size={30} /><span className="op-big-label">Clock in</span><span className="op-big-sub">Needs location</span></BigButton>
            <p className="op-hint">Your phone asks once. The time still comes from the server, not your phone.</p>
          </div>
        </>
      )}
      {state === 'off' && (
        <>
          <Card className="gm-op-card op-note is-red">
            <div className="gm-op-icon is-red"><LocateOff size={22} /></div>
            <h2>Location is off for Lotus</h2>
            <p className="op-body">You turned location off for this site, so Lotus can't check you're at the lab. Turn it back on, then come back here.</p>
            <ol className="gm-op-steps">
              <li><b>iPhone:</b> Settings › Privacy &amp; Security › Location Services › Safari Websites › While Using</li>
              <li><b>Android:</b> Chrome › ⋮ › Settings › Site settings › Location › Allow for Lotus</li>
            </ol>
            <button type="button" className="op-btn"><Settings2 size={16} /> I turned it on · try again</button>
          </Card>
          <div className="op-stage gm-op-stage">
            <BigButton disabled label="Clock in needs location"><LogIn size={30} /><span className="op-big-label">Clock in</span><span className="op-big-sub">Location is off</span></BigButton>
            <p className="op-hint">Can't turn it on? Tell your lead before your shift starts.</p>
          </div>
        </>
      )}
      {state === 'outside' && (
        <>
          <Card className="gm-op-card">
            <div className="gm-op-icon is-yellow"><Navigation size={22} /></div>
            <h2>You're 0.4 mi from Redmond Lab</h2>
            <p className="op-body">Clock in when you get to the lab. If you're already here, your phone may be off by a little: clock in anyway and it's flagged for your manager to check.</p>
          </Card>
          <div className="op-stage gm-op-stage">
            <BigButton tone="plain" label="Clock in"><LogIn size={30} /><span className="op-big-label">Clock in</span><span className="op-big-sub">Outside the lab</span></BigButton>
            <p className="op-hint is-warn">Clocking in from here adds an “Outside the geofence” flag in Review.</p>
          </div>
        </>
      )}
      {state === 'on' && (
        <div className="gm-op-on">
          <Pill tone="green" className="op-badge"><span className="op-dot is-green op-pulse" />Clocked in</Pill>
          <Pill inset tone="green"><MapPin size={13} /> At Redmond Lab · location on</Pill>
        </div>
      )}
    </div>
  );
}

// ---------- Location notice (first use, acknowledged in the app) ----------
// MOCKUP ONLY (2026-12-02). Wording is a draft for Legal to review.
const NOTICE = [
  { icon: <LogIn size={18} />, title: 'Only when you clock in or out', text: 'Lotus checks your location once, at the moment you tap Clock in or Clock out. Never in the background, and never when you’re off shift.' },
  { icon: <MapPin size={18} />, title: 'We keep a yes or no, not where you were', text: 'Lotus saves only whether you were at the lab, like “At Redmond Lab”. Your GPS location is not stored.' },
  { icon: <Eye size={18} />, title: 'Who sees it', text: 'Your lead, schedulers and admins see the result next to your clock-in. Other operators never do.' },
  { icon: <LifeBuoy size={18} />, title: 'If it doesn’t work for you', text: 'Weak signal indoors, no smartphone, or you’d rather not share? Clock in on the lab laptop, or clock in for your manager to approve. Saying no never affects your shifts.' },
];

export function LocationNotice({ state, wide }) {
  if (state === 'declined') {
    return (
      <div className={clsx('op op-screen gm-op gm-notice', wide && 'is-wide')}>
        <div className="gm-op-head">
          <Label className="op-center">Afternoon shift · 12:00–5:30 PM · Robot 1</Label>
          <h1 className="gm-op-title">Clock in another way</h1>
        </div>
        <Card className="gm-op-card">
          <div className="gm-op-icon is-coral"><LocateOff size={22} /></div>
          <h2>Location stays off</h2>
          <p className="op-body">That’s fine. Pick one of these when you get to the lab. You can turn location on later in Settings.</p>
        </Card>
        <div className="gm-fallbacks">
          <button type="button" className="gm-fallback">
            <span className="gm-fallback-icon"><Laptop size={20} /></span>
            <span><b>Use the lab laptop</b><small>Sign in on the shared laptop at Redmond Lab and clock in there.</small></span>
            <ChevronRight size={18} />
          </button>
          <button type="button" className="gm-fallback">
            <span className="gm-fallback-icon"><UserCheck size={20} /></span>
            <span><b>Clock in for approval</b><small>Clock in here. Your manager confirms you were at the lab before the time counts.</small></span>
            <ChevronRight size={18} />
          </button>
        </div>
        <p className="op-small">The time always comes from the server, not your phone.</p>
      </div>
    );
  }
  return (
    <div className={clsx('op op-screen gm-op gm-notice', wide && 'is-wide')}>
      <div className="gm-op-head">
        <Label className="op-center">Before your first clock-in</Label>
        <h1 className="gm-op-title">Location at clock-in</h1>
        <p className="op-body gm-notice-lede">Lotus uses your phone’s location to confirm you’re at the lab when you clock in. Here’s exactly what that means.</p>
      </div>
      <Card className="gm-notice-card">
        {NOTICE.map((n) => (
          <div key={n.title} className="gm-notice-item">
            <span className="gm-notice-icon">{n.icon}</span>
            <div><b>{n.title}</b><p>{n.text}</p></div>
          </div>
        ))}
      </Card>
      <div className="gm-notice-actions">
        <button type="button" className="op-btn">I understand</button>
        <button type="button" className="op-link">I’d rather not share my location</button>
        <p className="op-small">Next, your phone asks to allow location. Choose “While using the app”.<br />Notice v1 · December 2026 · <a className="gm-notice-link" href="#">Full policy</a></p>
      </div>
    </div>
  );
}
