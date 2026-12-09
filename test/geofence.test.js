// The location check at clock-in and clock-out (Legal, 2026-12-03): decided on the
// phone, only the result is sent, never blocks. Synthetic positions only.
import { describe, expect, it, vi } from 'vitest';
import { checkAtLab, decide, fenceOf, metresBetween, needsGeoReview } from '../src/lib/geofence.js';
import { normPunch, punchBody, demo, setDemoActor } from '../src/lib/api.js';
import { buildSessions } from '../src/lib/hours.js';
import { reviewDays } from '../src/lib/review.js';

const MTV = fenceOf('MTV');
const near = { lat: MTV.lat + 0.0005, lon: MTV.lon, accuracy: 10 }; // ~56 m north
const far = { lat: MTV.lat + 0.02, lon: MTV.lon, accuracy: 10 }; // ~2.2 km north
const phone = (reading, err) => ({ getCurrentPosition: vi.fn((ok, bad, opts) => { phone.opts = opts; return reading ? ok({ coords: { latitude: reading.lat, longitude: reading.lon, accuracy: reading.accuracy } }) : bad(err || { code: 1 }); }) });

describe('the decision', () => {
  it('both labs have a fence', () => {
    expect(fenceOf('RED')).toMatchObject({ radiusM: 150 });
    expect(MTV).toMatchObject({ radiusM: 150 });
  });
  it('measures distance', () => {
    expect(metresBetween(MTV, { lat: MTV.lat + 0.001, lon: MTV.lon })).toBeCloseTo(111, 0);
  });
  it('inside the fence passes, far away fails', () => {
    expect(decide(near, MTV)).toBe('pass');
    expect(decide(far, MTV)).toBe('fail');
  });
  it('gives a weak indoor reading the benefit of its accuracy, up to 100 m', () => {
    const edge = { lat: MTV.lat + 0.0018, lon: MTV.lon }; // ~200 m
    expect(decide({ ...edge, accuracy: 10 }, MTV)).toBe('fail');
    expect(decide({ ...edge, accuracy: 60 }, MTV)).toBe('pass');
    expect(decide({ lat: MTV.lat + 0.01, lon: MTV.lon, accuracy: 5000 }, MTV)).toBe('fail');
  });
});

describe('asking the phone', () => {
  it('asks once, fresh, and answers only the result', async () => {
    const g = phone(near);
    const out = await checkAtLab('MTV', { geolocation: g });
    expect(g.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(phone.opts).toMatchObject({ maximumAge: 0, enableHighAccuracy: true });
    expect(out).toEqual({ geo: 'pass', geoSite: 'MTV' });
    expect(JSON.stringify(out)).not.toMatch(/\d+\.\d{3,}/);
  });
  it('a refused or failed read is "unavailable", never an error', async () => {
    await expect(checkAtLab('MTV', { geolocation: phone(null) })).resolves.toEqual({ geo: 'unavailable', geoSite: 'MTV' });
    await expect(checkAtLab('MTV', { geolocation: null })).resolves.toEqual({ geo: 'unavailable', geoSite: 'MTV' });
    const throws = { getCurrentPosition: () => { throw new Error('x'); } };
    await expect(checkAtLab('MTV', { geolocation: throws })).resolves.toMatchObject({ geo: 'unavailable' });
  });
  it('a phone that never answers still finishes', async () => {
    vi.useFakeTimers();
    const p = checkAtLab('MTV', { geolocation: { getCurrentPosition: () => {} }, timeout: 1000 });
    vi.advanceTimersByTime(3100);
    await expect(p).resolves.toEqual({ geo: 'unavailable', geoSite: 'MTV' });
    vi.useRealTimers();
  });
  it('a lab with no fence checks nothing', async () => {
    const g = phone(near);
    await expect(checkAtLab('NOWHERE', { geolocation: g })).resolves.toEqual({ geo: '', geoSite: 'NOWHERE' });
    expect(g.getCurrentPosition).not.toHaveBeenCalled();
  });
});

describe('what reaches Lotus', () => {
  it('a punch sends the result and drops anything position-like', () => {
    const b = punchBody({ type: 'in', email: 'a@example.com', geo: 'pass', geoSite: 'MTV', geoCheck: Promise.resolve(), lat: 37.4, lon: -122.1, latitude: 1, longitude: 2, coords: {}, accuracy: 9 });
    expect(Object.keys(b).sort()).toEqual(['email', 'geo', 'geoSite', 'type']);
    expect(punchBody({ geo: '37.41,-122.08' })).toEqual({});
  });
  it('a punch read back keeps only known results', () => {
    expect(normPunch({ ts: '2026-12-04T16:00:00Z', geo: 'fail', geoSite: 'MTV' })).toMatchObject({ geo: 'fail', geoSite: 'MTV' });
    expect(normPunch({ ts: '2026-12-04T16:00:00Z', Geo: '37.41,-122.08' }).geo).toBe('');
  });
  it('the demo flow saves the result, never a position', () => {
    demo.reset();
    const d = demo.load();
    const op = d.operators.find((o) => o.location === 'MTV');
    setDemoActor(op.email);
    const r = d.schedule.find((x) => x.email === op.email);
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${r.date}T${r.start}:00`));
    const p = demo.punch({ type: 'in', email: op.email, name: op.name, operatorId: op.id, shiftId: r.id, location: 'MTV', station: r.station, geo: 'fail', geoSite: 'MTV', lat: 1, lon: 2 });
    vi.useRealTimers();
    setDemoActor('');
    expect(p).toMatchObject({ geo: 'fail', geoSite: 'MTV' });
    expect(JSON.stringify(demo.load().punches)).not.toMatch(/"lat"|"lon"|latitude|longitude/);
  });
  it('saying no still lets them clock in on the phone; lab laptop only is per operator (Roster)', () => {
    demo.reset();
    const d = demo.load();
    const [a, b] = d.operators.filter((o) => o.location === 'MTV');
    const shiftOf = (op) => d.schedule.find((x) => x.email === op.email);
    const body = (op) => ({ type: 'in', email: op.email, name: op.name, operatorId: op.id, shiftId: shiftOf(op).id, location: 'MTV', station: shiftOf(op).station, device: 'phone' });
    demo.geoSetting(true);
    setDemoActor(a.email);
    demo.geoAck({ version: 'v2', choice: 'declined', site: 'MTV', device: 'phone' });
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${shiftOf(a).date}T${shiftOf(a).start}:00`));
    expect(demo.punch({ ...body(a), geo: 'not_shared', geoSite: 'MTV' }).geo).toBe('not_shared');
    vi.useRealTimers();
    demo.upsertUsers([{ email: b.email, laptopOnly: true }]);
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${shiftOf(b).date}T${shiftOf(b).start}:00`));
    setDemoActor(b.email);
    expect(() => demo.punch(body(b))).toThrow(/lab laptop/);
    expect(demo.punch({ ...body(b), device: 'laptop' }).type).toBe('in');
    vi.useRealTimers();
    setDemoActor('');
    demo.reset();
  });
});

describe('Review asks the manager, never blocks', () => {
  const at = (hm) => new Date(`2026-12-08T${hm}:00`).toISOString();
  const base = { email: 'a@example.com', name: 'A', operatorId: 'OP-1', location: 'MTV', station: 'Robot 3', shiftId: 'S-1' };
  const data = (inGeo, outGeo) => ({
    schedule: [{ id: 'S-1', date: '2026-12-08', email: 'a@example.com', name: 'A', location: 'MTV', station: 'Robot 3', start: '07:00', end: '12:00' }],
    punches: [normPunch({ ...base, id: 'p1', ts: at('07:00'), type: 'in', geo: inGeo, geoSite: 'MTV' }), normPunch({ ...base, id: 'p2', ts: at('12:00'), type: 'out', geo: outGeo, geoSite: 'MTV' })],
    operators: [{ email: 'a@example.com', name: 'A', id: 'OP-1', location: 'MTV' }],
  });
  const flags = (d) => reviewDays(d, new Date('2026-12-08T00:00'), new Date('2026-12-09T00:00'), new Date('2026-12-09T12:00'))[0].flags.map((f) => f.code);
  it('pass in and out: no flag', () => expect(flags(data('pass', 'pass'))).not.toContain('location'));
  it('no result (feature off): no flag', () => expect(flags(data('', ''))).not.toContain('location'));
  it('not at the lab, unavailable or chose another way: a flag for the manager', () => {
    expect(flags(data('fail', 'pass'))).toContain('location');
    expect(flags(data('pass', 'unavailable'))).toContain('location_off');
    expect(flags(data('not_shared', 'not_shared'))).toContain('location_off');
    expect(flags(data('not_shared', 'not_shared'))).not.toContain('location');
  });
  it('the session carries both results', () => {
    const { sessions } = buildSessions(data('fail', 'pass').punches, new Date('2026-12-09T12:00'));
    expect(sessions[0]).toMatchObject({ geoIn: 'fail', geoOut: 'pass', geoSite: 'MTV' });
    expect(needsGeoReview('pass')).toBe(false);
  });
});

describe('localhost location demo', () => {
  it('is off unless started with npm run demo:geo on localhost', async () => {
    const { GEO_DEMO } = await import('../src/lib/geoDemo.js');
    expect(GEO_DEMO()).toBe(false);
  });
});
