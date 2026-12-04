import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { APPROVED_COLUMNS, approvedRows, reviewDays } from '../lib/review.js';
import { download } from '../lib/csv.js';
import { addDays, dayKey, mondayOf, parseDay, fmtHrsU, fmtDay } from '../lib/time.js';
import { Group, Row, Segmented, Tag } from '../components/ui.jsx';
import { DatePicker } from '../components/DatePicker.jsx';
import { GEO_ACK_COLUMNS, GEO_ON, geoAckRows } from '../lib/geoNotice.js';

const firstOfMonth = (d, n = 0) => new Date(d.getFullYear(), d.getMonth() + n, 1);
// "Mon, Nov 2 – Sun, Nov 8, 2026": the downloader's check that it's the right range.
const fullDay = (d, year) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
const rangeLabel = (a, b) => (a.getFullYear() === b.getFullYear() ? `${fullDay(a)} – ${fullDay(b, true)}` : `${fullDay(a, true)} – ${fullDay(b, true)}`);

// Approved hours by operator and day, in the fixed format the agency-reporting
// sheet imports. Raw clock-ins are on Records and never mixed in here.
export function Reports() {
  const { data } = useStore();
  const now = new Date();
  const ranges = {
    lastweek: [addDays(mondayOf(now), -7), mondayOf(now)],
    month: [firstOfMonth(now), addDays(now, 1)],
    lastmonth: [firstOfMonth(now, -1), firstOfMonth(now)],
  };
  const [preset, setPreset] = useState('lastweek');
  const [custom, setCustom] = useState({ from: dayKey(ranges.lastweek[0]), to: dayKey(addDays(ranges.lastweek[1], -1)) });
  const [from, to] = preset === 'custom' ? [parseDay(custom.from), addDays(parseDay(custom.to), 1)] : ranges[preset];
  const rows = useMemo(() => approvedRows(data, from, to, now), [data, dayKey(from), dayKey(to)]); // eslint-disable-line react-hooks/exhaustive-deps
  const pending = useMemo(() => reviewDays(data, from, to, now).filter((d) => d.status === 'needs_review' || d.status === 'ready'), [data, dayKey(from), dayKey(to)]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = rows.reduce((a, r) => a + Number(r.approved_hours), 0);
  const byOp = [...rows.reduce((m, r) => m.set(r.operator_id || r.operator_email, { name: r.operator_name, id: r.operator_id, days: (m.get(r.operator_id || r.operator_email)?.days || 0) + 1, hours: (m.get(r.operator_id || r.operator_email)?.hours || 0) + Number(r.approved_hours) }), new Map()).values()].sort((a, b) => a.name.localeCompare(b.name));
  // Location notice acknowledgments, for Legal: every one ever logged, not just this range.
  const acks = data.geoAcks || [];
  const exportAcks = () => download(`lotus-location-notice-acks_${dayKey(now)}.csv`, [GEO_ACK_COLUMNS, ...geoAckRows(acks).map((r) => GEO_ACK_COLUMNS.map((c) => r[c]))]);
  const exportCsv = () => download(`lotus-approved-hours_${dayKey(from)}_${dayKey(addDays(to, -1))}.csv`, [APPROVED_COLUMNS, ...rows.map((r) => APPROVED_COLUMNS.map((c) => r[c]))]);

  return (
    <div className="view view-enter">
      <header className="page-head">
        <div>
          <h1 className="large-title">Reports</h1>
          <p className="lede">Approved hours only, {fmtDay(from)} – {fmtDay(addDays(to, -1))}</p>
        </div>
      </header>
      <div className="toolbar">
        <Segmented label="Range" value={preset} onChange={setPreset} options={[{ value: 'lastweek', label: 'Last week' }, { value: 'month', label: 'This month' }, { value: 'lastmonth', label: 'Last month' }, { value: 'custom', label: 'Custom' }]} />
      </div>
      {preset === 'custom' && (
        <Group>
          <label className="field-row"><span>From</span><DatePicker label="From" value={custom.from} max={custom.to} onChange={(v) => setCustom((c) => ({ ...c, from: v }))} /></label>
          <label className="field-row"><span>To</span><DatePicker label="To" value={custom.to} min={custom.from} onChange={(v) => setCustom((c) => ({ ...c, to: v }))} /></label>
        </Group>
      )}
      <Group tour="reports-export" title="Approved hours export" footer="One row per operator per day, with stable operator IDs and fixed column names for the agency-reporting sheet. No rates or pay.">
        <Row title="Approved" subtitle={`${rows.length} operator-days · ${byOp.length} operators`} trailing={<span className="mono-num">{fmtHrsU(total)}</span>} />
        {pending.length > 0 && <Row title={<>Not approved yet <Tag tone="warn">{pending.length} days</Tag></>} subtitle="Left out of the export until a manager approves them on Review" />}
        <Row leading={<span className="row-icon"><Download size={18} /></span>} title="Download approved hours" subtitle={rangeLabel(from, addDays(to, -1))} trailing="CSV" onClick={exportCsv} />
      </Group>
      {(GEO_ON() || acks.length > 0) && (
        <Group title="Location notice" footer="Every acknowledgment of the location-at-clock-in notice: operator ID, notice version, choice, and the time in UTC and the lab’s time zone. No location data. Separate from the approved hours.">
          <Row leading={<span className="row-icon"><Download size={18} /></span>} title="Download acknowledgments" subtitle={`${acks.length} logged · ${new Set(acks.map((a) => a.email)).size} operators`} trailing="CSV" onClick={exportAcks} />
        </Group>
      )}
      <Group title="By operator">
        {byOp.map((o) => <Row key={o.id || o.name} title={o.name} subtitle={`${o.id || 'No ID'} · ${o.days} ${o.days === 1 ? 'day' : 'days'}`} trailing={<span className="mono-num">{fmtHrsU(o.hours)}</span>} />)}
        {!byOp.length && <div className="empty-row">No approved hours in this range.</div>}
      </Group>
    </div>
  );
}
