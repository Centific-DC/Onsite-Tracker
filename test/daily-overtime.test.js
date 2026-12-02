// California daily overtime (David, 2026-12-02): an operator booked for more than 8 hours
// in one day at Mountain View is flagged; Redmond (Washington) never is. Flag only, never
// a block. Times are Pacific. Synthetic people only.
import { describe, expect, it } from 'vitest';
import { DAILY_LABEL, checkNewShift, dailyLimit, longDays } from '../src/lib/rules.js';
import { planSwap } from '../src/lib/swaps.js';
import { demo } from '../src/lib/api.js';
import { addDays, dayKey, mondayOf, parseDay } from '../src/lib/time.js';

const alex = { id: 'OP-3', email: 'alex@example.com', name: 'Alex Moreno', location: 'MTV' };
const blair = { id: 'OP-4', email: 'blair@example.com', name: 'Blair Kim', location: 'MTV' };
const avery = { id: 'OP-1', email: 'avery@example.com', name: 'Avery Lin', location: 'RED' };
const mtv = (id, who, date, start, end, extra = {}) => ({ id, date, email: who.email, name: who.name, operatorId: who.id, location: 'MTV', station: 'Robot 3', template: '', start, end, pair: '', replaces: '', ...extra });
const red = (id, who, date, start, end, extra = {}) => ({ ...mtv(id, who, date, start, end, extra), location: 'RED', station: 'Robot 1' });
const D = '2026-12-08';

describe('the daily limit by lab', () => {
  it('is 8 hrs at Mountain View and none at Redmond', () => {
    expect(dailyLimit('MTV')).toBe(8);
    expect(dailyLimit('RED')).toBe(0);
    expect(DAILY_LABEL(8)).toBe('Over 8 hrs/day');
  });
});

describe('longDays', () => {
  it('one Mountain View shift is under 8 hrs', () => {
    expect(longDays([mtv('S-1', alex, D, '07:00', '12:00')])).toEqual([]);
  });
  it('exactly 8 hrs is not over', () => {
    expect(longDays([mtv('S-1', alex, D, '07:00', '15:00')])).toEqual([]);
  });
  it('a Morning + Afternoon double sums both shifts', () => {
    const out = longDays([mtv('S-1', alex, D, '07:00', '12:00'), mtv('S-2', alex, D, '12:30', '17:00')]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ email: alex.email, date: D, limit: 8, ids: ['S-1', 'S-2'] });
    expect(out[0].hours).toBeCloseTo(9.5);
  });
  it('a single shift over 8 hrs is flagged', () => {
    expect(longDays([mtv('S-1', alex, D, '08:00', '16:30')])[0].hours).toBeCloseTo(8.5);
  });
  it('counts an overlap once', () => {
    // 7:00–12:30 and 12:00–15:30 merge to 8.5 hrs, not 9.
    expect(longDays([mtv('S-1', alex, D, '07:00', '12:30'), mtv('S-2', alex, D, '12:00', '15:30')])[0].hours).toBeCloseTo(8.5);
  });
  it('never flags Redmond, even a 10.5 hr double', () => {
    expect(longDays([red('S-1', avery, D, '07:00', '12:30'), red('S-2', avery, D, '12:00', '17:30')])).toEqual([]);
  });
  it('keeps each person and day apart', () => {
    const rows = [mtv('S-1', alex, D, '07:00', '12:00'), mtv('S-2', blair, D, '12:30', '17:00'), mtv('S-3', alex, '2026-12-09', '12:30', '17:00')];
    expect(longDays(rows)).toEqual([]);
  });
  it('skips a shift someone else replaced', () => {
    const rows = [mtv('S-1', alex, D, '07:00', '12:00'), mtv('S-2', alex, D, '12:30', '17:00'), mtv('S-3', blair, D, '12:30', '17:00', { replaces: 'S-2' })];
    expect(longDays(rows)).toEqual([]);
  });
  it('limits to a date range', () => {
    const rows = [mtv('S-1', alex, D, '07:00', '12:00'), mtv('S-2', alex, D, '12:30', '17:00')];
    expect(longDays(rows, '2026-12-09', '2026-12-15')).toEqual([]);
    expect(longDays(rows, D, '2026-12-09')).toHaveLength(1);
  });
});

describe('booking warns but still allows it', () => {
  const wk0 = mondayOf(parseDay(D));
  it('Add shift warns on a Mountain View double', () => {
    const w = checkNewShift(mtv('', alex, D, '12:30', '17:00'), [mtv('S-1', alex, D, '07:00', '12:00')], [alex], [], wk0);
    expect(w.map((x) => x.code)).toContain('over_day');
    expect(w.find((x) => x.code === 'over_day').text).toMatch(/9\.5 hrs that day, over 8 hrs in one day/);
  });
  it('no daily warning at Redmond', () => {
    const w = checkNewShift(red('', avery, D, '12:00', '17:30'), [red('S-1', avery, D, '07:00', '12:30')], [avery], [], wk0);
    expect(w.map((x) => x.code)).not.toContain('over_day');
  });
  it('a swap that makes a double warns', () => {
    const S = mtv('S-2', blair, D, '12:30', '17:00');
    const plan = planSwap({ shiftId: 'S-2', email: blair.email }, [mtv('S-1', alex, D, '07:00', '12:00'), S], [alex, blair], alex);
    expect(plan.problem).toBe('');
    expect(plan.warnings.join(' ')).toMatch(/over 8 hrs in one day/);
  });
});

describe('demo data', () => {
  it('has a labelled Mountain View double next week', () => {
    demo.reset();
    const d = demo.load();
    const next = mondayOf(new Date());
    const out = longDays(d.schedule, dayKey(addDays(next, 7)), dayKey(addDays(next, 14)));
    expect(out.some((x) => x.name === 'Dana Ito' && x.location === 'MTV')).toBe(true);
  });
});
