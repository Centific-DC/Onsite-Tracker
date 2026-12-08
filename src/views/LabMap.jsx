// The lab map on Today (staff only), shown while location at clock-in is on (or in the
// localhost demo). What Legal allows (2026-12-02/03): the map shows each LAB and its
// geofence, never where an operator is. Operators appear only in the list below it,
// with the yes-or-no result Lotus kept at their clock-in and clock-out.
//
// Tiles: OpenStreetMap's public tiles by default, with the attribution their policy
// asks for. Swap in another source with `mapTiles` / `mapAttribution` in
// public/config.js, with no rebuild.
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Laptop, MapPin } from 'lucide-react';
import { CFG, LOCATIONS } from '../lib/config.js';
import { fenceOf, GEO } from '../lib/geofence.js';
import { fmtTime } from '../lib/time.js';
import { prefersReduced } from '../lib/hooks.js';
import { robotLabel } from '../lib/schedule.js';
import { Avatar, Group, Row, Segmented, Tag } from '../components/ui.jsx';
import mark from '../assets/centific-mark.png';

const TILES = CFG.mapTiles || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = CFG.mapAttribution || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export const MAP_LABS = () => LOCATIONS.filter((l) => fenceOf(l.id));

function LeafletMap({ lab }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  useEffect(() => {
    const m = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(m);
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(box.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const m = map.current;
    const f = fenceOf(lab.id);
    if (!m || !f) return;
    layer.current?.remove();
    const g = L.layerGroup().addTo(m);
    L.circle([f.lat, f.lon], { radius: f.radiusM, className: 'lab-fence' }).addTo(g);
    L.marker([f.lat, f.lon], {
      icon: L.divIcon({ className: 'lab-pin', html: `<img src="${mark}" alt="" />`, iconSize: [36, 36], iconAnchor: [18, 18] }),
      title: lab.name, keyboard: false,
    }).addTo(g);
    layer.current = g;
    // The clock-in area with room around it (computed from the lab, so it works before
    // the map has a view).
    const b = L.latLng(f.lat, f.lon).toBounds(f.radiusM * 5);
    if (!m._loaded || prefersReduced()) m.fitBounds(b, { animate: false });
    else m.flyToBounds(b, { duration: 0.8 });
  }, [lab]);
  return <div ref={box} className="lab-map" role="img" aria-label={`Map of ${lab.name} with its ${fenceOf(lab.id)?.radiusM} m clock-in area`} />;
}

// What Lotus kept for one shift: the clock-in and clock-out results, or the lab laptop.
function results(r) {
  const s = r.sessions || [];
  if (!s.length) return [];
  const first = s[0];
  const last = s[s.length - 1];
  if (first.source === 'laptop') return [{ key: 'laptop', label: 'Lab laptop', tone: 'muted', icon: <Laptop size={12} /> }];
  const out = [];
  if (GEO[first.geoIn]) out.push({ key: 'in', label: `In · ${GEO[first.geoIn].label}`, tone: GEO[first.geoIn].tone });
  if (!last.live && GEO[last.geoOut]) out.push({ key: 'out', label: `Out · ${GEO[last.geoOut].label}`, tone: GEO[last.geoOut].tone });
  return out;
}

const STATUS = {
  onsite: { label: 'On site', tone: 'on' },
  done: { label: 'Checked out', tone: 'muted' },
  late: { label: 'Not here yet', tone: 'warn' },
  upcoming: { label: 'Upcoming', tone: 'muted' },
  noshow: { label: 'No-show', tone: 'bad' },
  untracked: { label: 'Not tracked', tone: 'muted' },
};

export function LabMapView({ plan }) {
  const labs = MAP_LABS();
  const [labId, setLabId] = useState(labs[0]?.id || '');
  const lab = labs.find((l) => l.id === labId) || labs[0];
  const rows = useMemo(() => plan.rows.filter((r) => r.location === lab?.id), [plan, lab]);
  if (!lab) return <p className="lede">No lab has a clock-in area set yet (`geofence` in config.js).</p>;
  const n = (st) => rows.filter((r) => r.status === st).length;
  const unconfirmed = rows.filter((r) => results(r).some((x) => x.tone === 'warn')).length;
  const groups = [...new Map(rows.map((r) => [`${r.start}-${r.end}`, { key: `${r.start}-${r.end}`, start: r.startAt, end: r.endAt, rows: [] }])).values()];
  for (const r of rows) groups.find((g) => g.key === `${r.start}-${r.end}`).rows.push(r);
  groups.sort((a, b) => a.start - b.start);
  return (
    <div className="lab-map-view">
      {labs.length > 1 && <Segmented label="Lab" value={lab.id} onChange={setLabId} options={labs.map((l) => ({ value: l.id, label: l.name }))} />}
      <div className="lab-map-card">
        <LeafletMap lab={lab} />
        <p className="lab-map-note"><MapPin size={14} aria-hidden="true" /> The circle is the {fenceOf(lab.id).radiusM} m clock-in area. Lotus never shows or keeps where an operator is, only whether each clock-in was inside it.</p>
      </div>
      <div className="lab-map-counts" role="list">
        {[['Scheduled', rows.length], ['On site', n('onsite')], ['Checked out', n('done')], ['Not here yet', n('late')], ['Location not confirmed', unconfirmed]].map(([t, v]) => (
          <div key={t} role="listitem" className={t === 'Location not confirmed' && v ? 'is-warn' : ''}><b>{v}</b><span>{t}</span></div>
        ))}
      </div>
      {groups.map((g) => (
        <Group key={g.key} title={`${fmtTime(g.start)}–${fmtTime(g.end)} · ${g.rows.length}`}>
          {g.rows.map((r) => {
            const st = STATUS[r.status] || STATUS.upcoming;
            const s = r.sessions || [];
            const times = s.length ? `In ${fmtTime(s[0].start)}${s[s.length - 1].live ? '' : ` · Out ${fmtTime(s[s.length - 1].end)}`}` : `Due ${fmtTime(r.startAt)}`;
            return (
              <Row
                key={r.id}
                leading={<Avatar name={r.name} />}
                title={<>{r.name}<Tag tone={st.tone}>{st.label}</Tag></>}
                subtitle={`${robotLabel(r)} · ${times}`}
                trailing={<span className="lab-map-results">{results(r).map((x) => <Tag key={x.key} tone={x.tone}>{x.icon}{x.label}</Tag>)}</span>}
              />
            );
          })}
        </Group>
      ))}
      {!rows.length && <p className="lede">Nobody is booked at {lab.name} this day.</p>}
    </div>
  );
}
