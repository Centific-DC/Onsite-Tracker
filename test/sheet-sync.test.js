import { describe, expect, it } from 'vitest';
import { cleanSheetUrl, normScheduleSync, samePerson, syncTrouble, parseSheetTime, planSheetSync, sheetDate, sheetKey, syncIncludesToday } from '../src/lib/sheetSync.js';

// Synthetic people and rows only (demo data); the real workbook never goes in the repo.
const users = [
  { id: 'OP-1', email: 'avery.lin@example.com', name: 'Avery Lin', location: 'RED' },
  { id: 'OP-2', email: 'jordan.pike@example.com', name: 'Jordan Pike', location: 'RED' },
  { id: 'OP-3', email: 'sam.okafor@example.com', name: 'Sam Okafor', location: 'RED' },
  { id: 'OP-4', email: 'riley.chen@example.com', name: 'Riley Chen', location: 'RED' },
  { id: 'OP-5', email: 'alex.moreno@example.com', name: 'Alex Moreno', location: 'MTV' },
];
const labs = [
  { id: 'RED', templates: [{ id: 'RED-AM', start: '07:00', end: '12:30' }, { id: 'RED-PM', start: '17:00', end: '23:00' }] },
  { id: 'MTV', templates: [{ id: 'MTV-AM', start: '07:00', end: '12:00' }] },
];
const today = '2026-11-10';
const row = (date, shift, time, who, extra = {}) => ({ table: 'tblRedmondSchedule', date, shift, time, name: who ? users.find((u) => u.email.startsWith(who)).name : '', email: who ? users.find((u) => u.email.startsWith(who)).email : '', ...extra });
const AM = '7:00 AM - 12:30 PM PT';
const PM = '5:00 PM - 11:00 PM PT';
const plan = (rows, shifts = [], skips = []) => planSheetSync({ rows, shifts, users, skips, today, labs });
const saved = (p) => p.add.map((s, i) => ({ ...s, id: `S-${i}` }));

describe('reading the sheet', () => {
  it('reads the Time column', () => {
    expect(parseSheetTime('7:00 AM - 12:30 PM PT')).toEqual({ start: '07:00', end: '12:30' });
    expect(parseSheetTime('12:00 PM - 5:30 PM PT')).toEqual({ start: '12:00', end: '17:30' });
    expect(parseSheetTime('5:30 PM – 11:00 PM')).toEqual({ start: '17:30', end: '23:00' });
    expect(parseSheetTime('Lab closed')).toBeNull();
  });
  it('reads every range in the live tabs (3 Redmond, 7 Mountain View)', () => {
    const ranges = {
      '7:00 AM - 12:30 PM PT': ['07:00', '12:30'], '12:00 PM - 5:30 PM PT': ['12:00', '17:30'], '5:00 PM - 11:00 PM PT': ['17:00', '23:00'],
      '9:00 AM - 11:00 AM PT': ['09:00', '11:00'], '7:00 AM - 11:00 AM PT': ['07:00', '11:00'], '7:00 AM - 12:00 PM PT': ['07:00', '12:00'],
      '12:30 PM - 5:00 PM PT': ['12:30', '17:00'], '10:00 AM - 5:00 PM PT': ['10:00', '17:00'], '5:30 PM - 11:00 PM PT': ['17:30', '23:00'],
    };
    for (const [text, [start, end]] of Object.entries(ranges)) expect(parseSheetTime(text)).toEqual({ start, end });
    // A row whose Time can't be read is skipped and reported, never guessed.
    const p = plan([row('2026-11-12', 'Morning', 'TBD', 'avery')]);
    expect(p.add).toEqual([]);
    expect(p.skipped[0].reason).toBe('bad_time');
  });
  it('keeps the last counts while a run is under way or queued', () => {
    const s = normScheduleSync(JSON.stringify({ at: '2026-11-10T13:30:00Z', added: 3, runningSince: '2026-11-10T22:00:00Z' }));
    expect(s).toMatchObject({ at: '2026-11-10T13:30:00Z', added: 3, runningSince: '2026-11-10T22:00:00Z' });
    expect(normScheduleSync({ requestedAt: '2026-11-10T22:00:00Z' })).toMatchObject({ at: '', requestedAt: '2026-11-10T22:00:00Z' });
    expect(normScheduleSync('')).toBeNull();
  });
  it('reads Excel dates as ISO, serial numbers or m/d/yyyy', () => {
    expect(sheetDate('2026-11-12T00:00:00.000Z')).toBe('2026-11-12');
    expect(sheetDate(46338)).toBe('2026-11-12');
    expect(sheetDate('11/12/2026')).toBe('2026-11-12');
  });
});

describe('the daily sync', () => {
  it('adds only days after today, skips open slots, and pairs a shift of two', () => {
    const p = plan([
      row('2026-11-09', 'Morning', AM, 'avery'),
      row('2026-11-10', 'Morning', AM, 'avery'),
      row('2026-11-11', 'Morning', AM, 'avery'),
      row('2026-11-11', 'Morning', AM, 'jordan'),
      row('2026-11-11', 'Night', PM, ''),
    ]);
    expect(p.add.map((s) => [s.date, s.email])).toEqual([['2026-11-11', 'avery.lin@example.com'], ['2026-11-11', 'jordan.pike@example.com']]);
    expect(p.add[0]).toMatchObject({ location: 'RED', template: 'RED-AM', start: '07:00', end: '12:30', source: 'sheet', sheetKey: 'RED|2026-11-11|morning|avery.lin@example.com', station: '', operatorId: 'OP-1' });
    expect(p.add[0].pair).toBe(p.add[1].pair);
    expect(p.add[0].pair).toMatch(/^P-sheet-/);
  });

  it('includes today only for a run before the workday (the 5:30 AM run)', () => {
    expect(syncIncludesToday(new Date(2026, 10, 10, 5, 30))).toBe(true);
    expect(syncIncludesToday(new Date(2026, 10, 10, 6, 0))).toBe(false);
    expect(syncIncludesToday(new Date(2026, 10, 10, 14, 0))).toBe(false);
    const rows = [row('2026-11-09', 'Morning', AM, 'avery'), row('2026-11-10', 'Morning', AM, 'jordan'), row('2026-11-11', 'Morning', AM, 'sam')];
    const early = planSheetSync({ rows, users, today, includeToday: true, labs });
    expect(early.from).toBe('2026-11-10');
    expect(early.add.map((s) => s.date)).toEqual(['2026-11-10', '2026-11-11']);
    // Later in the day, a sheet shift for today is left as it is, even if its row is gone.
    const shifts = early.add.map((s, i) => ({ ...s, id: `S-${i}` }));
    expect(planSheetSync({ rows: [], shifts, users, today, labs, labsRead: ['RED'] }).remove).toEqual(['S-1']);
  });

  it('leaves the pair to the scheduler when 3 or more share a shift, unless the sheet has a Pair column', () => {
    const four = ['avery', 'jordan', 'sam', 'riley'];
    expect(plan(four.map((w) => row('2026-11-12', 'Night', PM, w))).add.every((s) => !s.pair)).toBe(true);
    const p = plan(four.map((w, i) => row('2026-11-12', 'Night', PM, w, { pair: i < 2 ? 'A' : 'B' })));
    expect(new Set(p.add.map((s) => s.pair)).size).toBe(2);
  });

  it('is idempotent, updates a changed time and removes a row that is gone', () => {
    const rows = [row('2026-11-11', 'Morning', AM, 'avery'), row('2026-11-11', 'Morning', AM, 'jordan'), row('2026-11-12', 'Night', PM, 'sam')];
    const shifts = saved(plan(rows));
    expect(plan(rows, shifts)).toMatchObject({ add: [], update: [], remove: [] });
    const next = plan([row('2026-11-11', 'Morning', '8:00 AM - 12:30 PM PT', 'avery'), row('2026-11-11', 'Morning', AM, 'jordan')], shifts);
    expect(next.update).toHaveLength(1);
    expect(next.update[0]).toMatchObject({ id: 'S-0', start: '08:00', template: '' });
    expect(next.remove).toEqual(['S-2']);
  });

  it('a new name on a row replaces the old one', () => {
    const shifts = saved(plan([row('2026-11-12', 'Night', PM, 'sam')]));
    const p = plan([row('2026-11-12', 'Night', PM, 'riley')], shifts);
    expect(p.add.map((s) => s.email)).toEqual(['riley.chen@example.com']);
    expect(p.remove).toEqual(['S-0']);
  });

  it('never touches shifts added or changed in Lotus, nor today or the past', () => {
    const manual = { id: 'S-m', date: '2026-11-12', email: 'sam.okafor@example.com', start: '17:00', end: '23:00', source: 'app', sheetKey: '' };
    const changed = { id: 'S-c', date: '2026-11-13', email: 'avery.lin@example.com', start: '09:00', end: '12:30', source: 'app', sheetKey: sheetKey('RED', '2026-11-13', 'Morning', 'avery.lin@example.com') };
    const todays = { id: 'S-t', date: '2026-11-10', email: 'jordan.pike@example.com', start: '07:00', end: '12:30', source: 'sheet', sheetKey: sheetKey('RED', '2026-11-10', 'Morning', 'jordan.pike@example.com') };
    const p = plan([row('2026-11-12', 'Night', PM, 'sam'), row('2026-11-13', 'Morning', AM, 'avery')], [manual, changed, todays]);
    expect(p.add).toEqual([]);
    expect(p.update).toEqual([]);
    expect(p.remove).toEqual([]);
    expect(p.kept.map((k) => k.reason).sort()).toEqual(['booked_in_lotus', 'changed_in_lotus']);
  });

  it('keeps a sheet shift that was removed in Lotus out', () => {
    const k = sheetKey('RED', '2026-11-12', 'Night', 'sam.okafor@example.com');
    const p = plan([row('2026-11-12', 'Night', PM, 'sam')], [], [k]);
    expect(p.add).toEqual([]);
    expect(p.kept[0].reason).toBe('removed_in_lotus');
  });

  it('reports rows it cannot book instead of guessing', () => {
    const p = plan([
      { table: 'tblRedmondSchedule', date: '2026-11-12', shift: 'Night', time: PM, name: 'Someone New', email: '' },
      { table: 'tblRedmondSchedule', date: '2026-11-12', shift: 'Night', time: PM, name: 'Not Yet', email: 'not.yet@example.com' },
      { table: 'tblRedmondSchedule', date: '2026-11-12', shift: 'Night', time: PM, name: 'Alex Moreno', email: 'Alex.Moreno@example.com ' },
    ]);
    expect(p.add).toEqual([]);
    expect(p.skipped.map((s) => s.reason)).toEqual(['no_email', 'not_in_lotus', 'other_lab']);
  });

  it('removes nothing when most of the sheet vanishes at once (a renamed table or column)', () => {
    const many = Array.from({ length: 12 }, (_, i) => row(`2026-11-${String(11 + i).padStart(2, '0')}`, 'Night', PM, 'sam'));
    const shifts = saved(plan(many));
    const p = plan([row('2026-11-11', 'Night', PM, 'sam')], shifts);
    expect(p.remove).toEqual([]);
    expect(p.held).toBe(11);
  });

  it('never prunes a lab whose table was not read', () => {
    const shifts = saved(planSheetSync({ rows: [{ table: 'tblMVSchedule', date: '2026-11-12', shift: 'Morning', time: '7:00 AM - 12:00 PM PT', name: 'Alex Moreno', email: 'alex.moreno@example.com' }], users, today, labs }));
    expect(shifts[0].template).toBe('MTV-AM');
    const p = planSheetSync({ rows: [row('2026-11-12', 'Night', PM, 'sam')], shifts, users, today, labs });
    expect(p.remove).toEqual([]);
  });
});

describe('loose ends found 2026-11-14', () => {
  it('reports a filled row whose date can’t be read instead of dropping it', () => {
    const p = plan([row('Mon 11/16', 'Morning', AM, 'avery')]);
    expect(p.add).toEqual([]);
    expect(p.skipped).toMatchObject([{ reason: 'bad_date', name: 'Avery Lin' }]);
  });
  it('skips a row whose email belongs to someone else (an Email cell copied down)', () => {
    const p = plan([row('2026-11-12', 'Morning', AM, 'avery', { name: 'Sam Okafor' }), row('2026-11-12', 'Night', PM, 'jordan', { name: 'Jordan P.' })]);
    expect(p.skipped).toMatchObject([{ reason: 'name_mismatch', name: 'Sam Okafor' }]);
    expect(p.add.map((s) => s.name)).toEqual(['Jordan Pike']);
  });
  it('matches names loosely', () => {
    expect(samePerson('Bri Leong', 'Brian Leong')).toBe(true);
    expect(samePerson('Eswar', 'Eswar Chand Edara')).toBe(true);
    expect(samePerson('Sam Okafor', 'Avery Lin')).toBe(false);
  });
  it('tells a one-lab problem from a failed run', () => {
    const one = normScheduleSync({ at: '2026-11-14T19:00:00Z', added: 3, errors: [{ lab: 'MTV', error: 'MV Schedule: no Email column' }] });
    expect(syncTrouble(one)).toMatchObject({ partial: true, labs: ['MTV'] });
    expect(syncTrouble(normScheduleSync({ at: '2026-11-14T19:00:00Z', error: 'Saving shifts failed' }))).toMatchObject({ partial: false });
    expect(syncTrouble(normScheduleSync({ at: '2026-11-14T19:00:00Z' }))).toBe(null);
  });
});

describe('the Master List link', () => {
  it('keeps only the document id and file name of a SharePoint link', () => {
    const shared = 'https://example.sharepoint.com/:x:/r/sites/Demo/_layouts/15/Doc.aspx?sourcedoc=%7BABC%7D&file=Demo%20List.xlsx&fromShare=true&ovuser=x%2Csomeone%40example.com&clickparams=abc&web=1';
    const out = cleanSheetUrl(shared);
    expect(out).toContain('sourcedoc=%7BABC%7D');
    expect(out).toContain('file=Demo+List.xlsx');
    expect(out).not.toMatch(/ovuser|clickparams|someone|fromShare/);
  });
  it('refuses anything that isn’t an https SharePoint link', () => {
    expect(cleanSheetUrl('http://example.sharepoint.com/x')).toBe('');
    expect(cleanSheetUrl('https://evil.example.com/sharepoint.com')).toBe('');
    expect(cleanSheetUrl('javascript:alert(1)')).toBe('');
    expect(cleanSheetUrl('')).toBe('');
  });
});

// Spencer Woods, 2026-12-21: 2–3 tracker shifts a day were missing in Lotus. Redmond's
// shifts overlap by 30 minutes, and the sync treated that handover as a clash: when
// one half of someone's double was booked in Lotus, the sheet's other half was dropped
// as "booked_in_lotus".
describe('Redmond doubles (30-minute handover)', () => {
  const MID = '12:00 PM - 5:30 PM PT';
  const inLotus = (who, start, end) => { const u = users.find((x) => x.email.startsWith(who)); return { id: `S-app-${who}-${start}`, date: '2026-11-12', email: u.email, name: u.name, operatorId: u.id, location: 'RED', start, end, source: 'app', sheetKey: '' }; };
  it('adds the sheet half of a double when the other half was booked in Lotus', () => {
    const p = plan([row('2026-11-12', 'Morning', AM, 'avery'), row('2026-11-12', 'Afternoon', MID, 'avery')], [inLotus('avery', '07:00', '12:30')]);
    expect(p.add.map((s) => [s.name, s.start, s.end])).toEqual([['Avery Lin', '12:00', '17:30']]);
    expect(p.kept.map((k) => [k.shift, k.reason])).toEqual([['Morning', 'booked_in_lotus']]);
    expect(p.skipped).toEqual([]);
  });
  it('Afternoon then Night, with the Night booked in Lotus', () => {
    const p = plan([row('2026-11-12', 'Afternoon', MID, 'sam'), row('2026-11-12', 'Night', PM, 'sam')], [inLotus('sam', '17:00', '23:00')]);
    expect(p.add.map((s) => s.start)).toEqual(['12:00']);
    expect(p.kept.map((k) => k.reason)).toEqual(['booked_in_lotus']);
  });
  it('still never books the same person twice on one shift', () => {
    const p = plan([row('2026-11-12', 'Morning', AM, 'avery')], [inLotus('avery', '07:00', '12:30')]);
    expect(p.add).toEqual([]);
    expect(p.kept.map((k) => k.reason)).toEqual(['booked_in_lotus']);
    // A Lotus shift that shares more than an hour (8:00–14:00) is still the same time.
    const q = plan([row('2026-11-12', 'Afternoon', MID, 'avery')], [inLotus('avery', '08:00', '14:00')]);
    expect(q.add).toEqual([]);
  });
  it('a third shift is still refused', () => {
    const rows = [row('2026-11-12', 'Morning', AM, 'avery'), row('2026-11-12', 'Afternoon', MID, 'avery'), row('2026-11-12', 'Night', PM, 'avery')];
    const p = plan(rows, [inLotus('avery', '07:00', '12:30')]);
    expect(p.add.map((s) => s.start)).toEqual(['12:00']);
    expect(p.skipped.map((k) => [k.shift, k.reason])).toEqual([['Night', 'third_shift']]);
  });
});

