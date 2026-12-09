// Location at clock-in: the notice (v2) and the acknowledgment log, from Legal's sign-off
// (Judy Huang, 2026-12-03). The feature stays off on the live site. Synthetic people only.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GEO_ACK_COLUMNS, GEO_NOTICE, GEO_NOTICE_VERSION, GEO_NO_PENALTY, GEO_ON, GEO_PURPOSE, GEO_RETENTION, ackNeeded, geoAckRows, geoNoticeLabel, normGeoAck, siteLocal, siteTimeZone } from '../src/lib/geoNotice.js';
import { APPROVED_COLUMNS } from '../src/lib/review.js';
import { demo, setDemoActor } from '../src/lib/api.js';

const text = GEO_NOTICE.map((n) => `${n.title} ${n.text}`).join(' ');

describe('the notice, v2', () => {
  it('is off on the live site', () => {
    expect(GEO_ON()).toBe(false);
  });
  it('says v2 on screen', () => {
    expect(GEO_NOTICE_VERSION).toBe('v2');
    expect(geoNoticeLabel()).toMatch(/^Notice v2 · /);
  });
  it('keeps the result until the project ends (David, 2026-12-03)', () => {
    expect(GEO_RETENTION).toBe('until the project ends');
    expect(text).toContain('We keep that yes or no until the project ends.');
    expect(text).not.toContain('[X months]');
  });
  it('has the purpose line', () => {
    expect(GEO_PURPOSE).toBe('Used only to verify on-site attendance and keep time records accurate.');
    expect(text).toContain(GEO_PURPOSE);
  });
  it('replaces the old promise with the new one, from a single constant', () => {
    expect(GEO_NO_PENALTY).toBe('Choosing another way to clock in won’t affect your shifts or standing on the project.');
    expect(text).toContain(GEO_NO_PENALTY);
    expect(text).not.toMatch(/Saying no never affects/);
  });
  it('keeps what we committed to Legal', () => {
    expect(text).toMatch(/Never in the background, and never when you’re off shift/);
    expect(text).toMatch(/GPS location is not stored/);
    expect(text).toMatch(/lab laptop/);
  });
  it('never says fraud or incidents', () => {
    expect(text).not.toMatch(/fraud|incident/i);
    expect(readFileSync('src/views/CheckIn.jsx', 'utf8')).not.toMatch(/fraud|incident/i);
  });
});

describe('who has to acknowledge', () => {
  const a = (version, at) => normGeoAck({ id: `G-${at}`, email: 'kai@example.com', version, at });
  it('everyone, the first time', () => expect(ackNeeded([], 'kai@example.com')).toBe('first'));
  it('again once, after v1', () => expect(ackNeeded([a('v1', '2026-12-01T10:00:00Z')], 'kai@example.com')).toBe('update'));
  it('not after v2', () => expect(ackNeeded([a('v1', '2026-12-01T10:00:00Z'), a('v2', '2026-12-04T10:00:00Z')], 'Kai@example.com')).toBe(''));
  // David, 2026-12-08: someone who says no is asked again at their next sign-in.
  const d = (at, choice) => normGeoAck({ id: `G-${at}`, email: 'kai@example.com', version: 'v2', choice, at });
  it('again after a decline', () => expect(ackNeeded([d('2026-12-08T10:00:00Z', 'declined')], 'kai@example.com')).toBe('declined'));
  it('not once they accept later', () => expect(ackNeeded([d('2026-12-08T10:00:00Z', 'declined'), d('2026-12-09T10:00:00Z', 'accepted')], 'kai@example.com')).toBe(''));
});

describe('the admin switch', () => {
  it('reads from the loaded settings, off by default', async () => {
    const { setGeoSource } = await import('../src/lib/geoNotice.js');
    expect(GEO_ON()).toBe(false);
    setGeoSource(() => true);
    expect(GEO_ON()).toBe(true);
    setGeoSource(() => false);
    expect(GEO_ON()).toBe(false);
  });
});

describe('the acknowledgment log', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-04T01:33:24Z')); demo.reset(); });
  it('records operator ID, version, choice, UTC time and the lab’s time zone', () => {
    const op = demo.load().operators.find((o) => o.location === 'MTV');
    setDemoActor(op.email);
    const x = demo.geoAck({ version: 'v2', choice: 'accepted', site: 'MTV', timeZone: siteTimeZone('MTV'), device: 'phone' });
    expect(x).toMatchObject({ operatorId: op.id, email: op.email, version: 'v2', choice: 'accepted', at: '2026-12-04T01:33:24.000Z', site: 'MTV', timeZone: 'America/Los_Angeles' });
    expect(demo.load().geoAcks).toHaveLength(1);
    setDemoActor('');
    vi.useRealTimers();
  });
  it('refuses an unknown version', () => {
    expect(() => demo.geoAck({ version: 'v9', choice: 'accepted' })).toThrow(/version/);
  });
  it('exports for Legal with UTC and site-local time, and no location columns', () => {
    const rows = geoAckRows([normGeoAck({ id: 'G-1', operatorId: 'OP-1', email: 'a@example.com', name: 'A', version: 'v2', choice: 'declined', at: '2026-12-04T01:33:24.000Z', site: 'MTV', timeZone: 'America/Los_Angeles', device: 'phone' })]);
    expect(Object.keys(rows[0])).toEqual(GEO_ACK_COLUMNS);
    expect(rows[0]).toMatchObject({ acknowledged_at_utc: '2026-12-04T01:33:24.000Z', acknowledged_at_site_local: '2026-12-03 17:33:24', choice: 'declined' });
    expect(GEO_ACK_COLUMNS.join(' ')).not.toMatch(/lat|lon|coord|gps/i);
    expect(siteLocal('x', 'America/Los_Angeles')).toBe('');
  });
  it('never reaches the approved-hours (agency) export', () => {
    expect(APPROVED_COLUMNS.join(' ')).not.toMatch(/geo|notice|ack|lat|lon|coord|gps/i);
  });
});

// Legal's rule: location only at clock-in and clock-out, decided on the phone, never
// stored. Only src/lib/geofence.js may ask for it, once per tap, and never watch it.
describe('location APIs only in the geofence check', () => {
  const files = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.(js|jsx)$/.test(p) ? [p] : []; });
  const all = [...files('src'), ...files('public')];
  it('nobody else asks the browser for a location', () => {
    for (const f of all.filter((x) => !x.endsWith(join('lib', 'geofence.js')))) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/navigator\.geolocation|getCurrentPosition|watchPosition|\.coords\b/);
    }
  });
  it('the check never watches in the background', () => {
    expect(readFileSync('src/lib/geofence.js', 'utf8')).not.toMatch(/watchPosition|setInterval|console\./);
  });
});
