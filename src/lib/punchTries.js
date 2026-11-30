// Clock-ins and outs this browser sent, kept until Lotus answers (2026-11-30).
//
// An operator at Mountain View tapped Clock in, saw the timer start, put the phone
// away, and found later that Lotus had no clock-in, so the second try was marked
// late. A phone that locks or switches apps can drop a request before the flow
// answers, and the error toast then has no one to show it to. So each try is
// written down here first. When Lotus confirms it, it's crossed off. When the page
// comes back and a fresh Read still doesn't have it, the operator page says so
// plainly, and the next clock-in carries a note with the first try's time for the
// approvers. The device time is only ever a note: Lotus still records the server's.
//
// A try: { id, type: 'in'|'out', email, name, shiftId, at (ISO, tap time),
//          state: 'sending' | 'failed' | 'lost', error }.
// Everything here is pure; the store keeps the list in localStorage.

export const TRIES_KEY = 'lotus-punch-tries';
// A request still in flight may land a little later; after this long with no
// answer and nothing in a fresh Read, it didn't reach Lotus.
export const LOST_AFTER_MS = 2 * 60e3;
// Tries older than this are dropped: by then the day's review has it.
const FORGET_AFTER_MS = 18 * 36e5;
// A clock-in Lotus recorded within this window of the tap is that try.
const MATCH_BEFORE_MS = 60e3;
const MATCH_AFTER_MS = 5 * 60e3;

export const addTry = (list, t) => [...(list || []).filter((x) => x.id !== t.id), { ...t, state: 'sending' }];
export const dropTry = (list, id) => (list || []).filter((x) => x.id !== id);
export const failTry = (list, id, error) => (list || []).map((x) => (x.id === id ? { ...x, state: 'failed', error: error || '' } : x));

// Lotus has this try: a confirmed punch of the same kind for the same person, at
// about the tap time.
export function reached(t, punches) {
  const at = Date.parse(t.at);
  return (punches || []).some((p) => !p.pending && p.email === t.email && p.type === t.type
    && Date.parse(p.ts) >= at - MATCH_BEFORE_MS && Date.parse(p.ts) <= at + MATCH_AFTER_MS);
}

// After a fresh Read: drop the tries Lotus has, and mark the ones it never got.
// A try still in flight on this page (`live`) is left alone.
export function reconcile(list, punches, now = new Date(), live = new Set()) {
  return (list || []).flatMap((t) => {
    if (now - Date.parse(t.at) > FORGET_AFTER_MS) return [];
    if (reached(t, punches)) return [];
    if (t.state === 'sending' && !live.has(t.id) && now - Date.parse(t.at) > LOST_AFTER_MS) return [{ ...t, state: 'lost' }];
    return [t];
  });
}

// The tries to tell this person about: refused, or never reached Lotus.
export const missedFor = (list, email) => (list || []).filter((t) => t.email === email && (t.state === 'failed' || t.state === 'lost'));

// The note the next clock-in (or out) carries, so the approvers see the first try.
export function triedNote(missed, type, fmt) {
  const t = (missed || []).filter((x) => x.type === type).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  if (!t) return '';
  return `First tried to clock ${type === 'in' ? 'in' : 'out'} at ${fmt(new Date(t.at))} (phone time); that try didn't reach Lotus.`;
}
