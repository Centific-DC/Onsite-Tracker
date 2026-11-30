// Clock-ins that never reached Lotus (2026-11-30, an MTV operator: "it says clocked in,
// then later it says I haven't clocked in and late arrival"). Synthetic people only.
import { describe, expect, it } from 'vitest';
import { LOST_AFTER_MS, addTry, dropTry, failTry, missedFor, reached, reconcile, triedNote } from '../src/lib/punchTries.js';

const at = '2026-11-30T15:58:00.000Z'; // 7:58 AM PT
const t0 = { id: 'tmp-1', type: 'in', email: 'avery@example.com', name: 'Avery Lin', shiftId: 'S-1', at };
const later = (ms) => new Date(Date.parse(at) + ms);
const punch = (iso, extra = {}) => ({ id: 'P-1', type: 'in', email: 'avery@example.com', ts: iso, ...extra });

describe('a clock-in that never reached Lotus', () => {
  it('is kept while sending, crossed off when Lotus has it', () => {
    const l = addTry([], t0);
    expect(l[0].state).toBe('sending');
    expect(reconcile(l, [punch('2026-11-30T15:58:04Z')], later(60e3))).toEqual([]);
    expect(dropTry(l, 'tmp-1')).toEqual([]);
  });

  it('a pending copy on screen or another person’s punch is not it', () => {
    expect(reached(t0, [punch('2026-11-30T15:58:04Z', { pending: true })])).toBe(false);
    expect(reached(t0, [punch('2026-11-30T15:58:04Z', { email: 'sky@example.com' })])).toBe(false);
    expect(reached(t0, [punch('2026-11-30T16:12:00Z')])).toBe(false); // the second try, 14 min later
  });

  it('becomes "lost" after two minutes with nothing in a fresh Read, unless still in flight here', () => {
    const l = addTry([], t0);
    expect(reconcile(l, [], later(LOST_AFTER_MS - 1000))[0].state).toBe('sending');
    expect(reconcile(l, [], later(LOST_AFTER_MS + 1000))[0].state).toBe('lost');
    expect(reconcile(l, [], later(LOST_AFTER_MS + 1000), new Set(['tmp-1']))[0].state).toBe('sending');
    expect(reconcile(l, [], later(19 * 36e5))).toEqual([]); // forgotten after 18 h
  });

  it('shows to that person only, and notes the first try on the next clock-in', () => {
    const l = failTry(addTry([], t0), 'tmp-1', 'Couldn’t reach the flow.');
    expect(missedFor(l, 'avery@example.com')).toHaveLength(1);
    expect(missedFor(l, 'sky@example.com')).toHaveLength(0);
    expect(missedFor(addTry([], t0), 'avery@example.com')).toHaveLength(0); // still sending
    const fmt = () => '7:58 AM';
    expect(triedNote(l, 'in', fmt)).toBe('First tried to clock in at 7:58 AM (phone time); that try didn\'t reach Lotus.');
    expect(triedNote(l, 'out', fmt)).toBe('');
  });
});
