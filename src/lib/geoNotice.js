import { CFG, locationById } from './config.js';

// Location at clock-in: the notice operators acknowledge in the app, and the log of
// those acknowledgments (Legal sign-off, Judy Huang, 2026-12-03, "Option 2": agencies
// get a notice letter, operators acknowledge this notice on first use).
//
// OFF until the agency notice period has passed: `geoClockIn` in public/config.js stays
// false on the live site. While it's off nobody sees the notice and nothing is logged.
//
// What we committed to Legal, and what this notice says:
// - Location is checked only at clock-in and clock-out. Never in the background, never
//   off shift.
// - Only the result is kept (at the lab or not, and which lab). Never GPS coordinates.
// - Anyone can clock in another way: the lab laptop, or a clock-in a manager approves.
// The switch is an admin setting (Settings › Location at clock-in, David 2026-12-08),
// saved in Lotus_Settings.GeoClockIn and read by everyone, so flipping it reaches every
// operator on their next refresh. The store tells this module where to read it.
let geoSource = () => false;
export const setGeoSource = (fn) => { geoSource = fn; };
export const GEO_ON = () => geoSource() === true;

// Bump this when the wording changes. Anyone whose latest acknowledgment is an older
// version is asked once more, on their next clock-in.
export const GEO_NOTICE_VERSION = 'v2';
export const GEO_NOTICE_DATE = 'December 2026';

// How long the yes/no result is kept: to the end of the project (David, 2026-12-03).
// Changing it changes the notice, so bump GEO_NOTICE_VERSION with it.
export const GEO_RETENTION = 'until the project ends';

// TO CONFIRM: the business still has to agree to this promise (Legal, 2026-12-03).
export const GEO_NO_PENALTY = 'Choosing another way to clock in won’t affect your shifts or standing on the project.';

export const GEO_PURPOSE = 'Used only to verify on-site attendance and keep time records accurate.';

// The notice, v2. Each item: [title, text]. Icons are added by the screen.
export const GEO_NOTICE = [
  { id: 'when', title: 'Only when you clock in or out', text: 'Lotus checks your location once, at the moment you tap Clock in or Clock out. Never in the background, and never when you’re off shift.' },
  { id: 'why', title: 'Why we ask', text: GEO_PURPOSE },
  { id: 'what', title: 'We keep a yes or no, not where you were', text: `Lotus saves only whether you were at the lab, like “At Redmond Lab”. Your GPS location is not stored. We keep that yes or no ${GEO_RETENTION}.` },
  // Agencies: no Lotus report, export, email or shared sheet carries the result (see
  // GEO_ACK_COLUMNS and the approved-hours export), so "and your agency" isn't here.
  { id: 'who', title: 'Who sees it', text: 'Your lead, schedulers and admins see the result next to your clock-in. Other operators never do.' },
  { id: 'other', title: 'If it doesn’t work for you', text: `Weak signal indoors, no smartphone, or you’d rather not share? Clock in on the lab laptop, or clock in for your manager to approve. ${GEO_NO_PENALTY}` },
];

export const geoNoticeLabel = (v = GEO_NOTICE_VERSION) => `Notice ${v} · ${GEO_NOTICE_DATE}`;

// One acknowledgment, as the Corrections flow returns it (Lotus_GeoAcks).
export const normGeoAck = (a = {}) => ({
  id: String(a.id ?? a.Title ?? ''),
  operatorId: String(a.operatorId ?? a.OperatorId ?? ''),
  email: String(a.email ?? a.Email ?? '').trim().toLowerCase(),
  name: String(a.name ?? a.Name ?? ''),
  version: String(a.version ?? a.NoticeVersion ?? ''),
  // accepted: "I understand"; declined: they'd rather clock in another way.
  choice: String(a.choice ?? a.Choice ?? '') === 'declined' ? 'declined' : 'accepted',
  at: String(a.at ?? a.AcknowledgedAt ?? ''),
  site: String(a.site ?? a.SiteId ?? ''),
  timeZone: String(a.timeZone ?? a.SiteTimeZone ?? ''),
  device: String(a.device ?? a.Device ?? ''),
});

/** An operator's latest acknowledgment, or null. */
export function latestAck(acks, email) {
  const mine = (acks || []).filter((a) => a.email === String(email || '').toLowerCase());
  return mine.sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
}

/** 'first' (never acknowledged), 'update' (an older version), or '' (up to date). */
export function ackNeeded(acks, email, version = GEO_NOTICE_VERSION) {
  const last = latestAck(acks, email);
  if (!last) return 'first';
  if (last.version !== version) return 'update';
  // Said no: asked again at each sign-in (David, 2026-12-08). Meanwhile they clock in
  // on the lab laptop, not their phone.
  return last.choice === 'declined' ? 'declined' : '';
}

export const siteTimeZone = (site) => locationById(site)?.timeZone || '';

// "2026-12-03 17:33:24" in the site's time zone, or '' when it has none.
export function siteLocal(iso, timeZone) {
  if (!iso || !timeZone) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
  } catch { return ''; }
}

// The export for Legal: every acknowledgment, oldest first. No location data: the site
// is the lab the operator works at, not where they were.
export const GEO_ACK_COLUMNS = ['ack_id', 'operator_id', 'operator_name', 'operator_email', 'notice_version', 'choice', 'acknowledged_at_utc', 'site_id', 'site_time_zone', 'acknowledged_at_site_local', 'device'];
export function geoAckRows(acks) {
  return [...(acks || [])]
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .map((a) => ({
      ack_id: a.id,
      operator_id: a.operatorId,
      operator_name: a.name,
      operator_email: a.email,
      notice_version: a.version,
      choice: a.choice,
      acknowledged_at_utc: a.at,
      site_id: a.site,
      site_time_zone: a.timeZone,
      acknowledged_at_site_local: siteLocal(a.at, a.timeZone),
      device: a.device,
    }));
}
