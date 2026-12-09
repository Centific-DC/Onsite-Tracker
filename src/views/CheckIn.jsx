import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { toast } from 'sonner';
import { Check, Clock, Eye, Info, LifeBuoy, LogIn, MapPin, Users } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { CFG, DEMO, LOCATIONS, locationName, locationOfRobot, locOf } from '../lib/config.js';
import { hasRole } from '../lib/auth.js';
import { SignIn } from './SignIn.jsx';
import { statusOf } from '../lib/hours.js';
import { alreadyClockedIn, geoDemoReset } from '../lib/api.js';
import { getAuth } from '../lib/auth/session.js';

// Which sign-in has already been shown the location notice (once per sign-in).
const GEO_ASKED_KEY = 'lotus-geo-asked';
import { missedFor, triedNote } from '../lib/punchTries.js';
import { THIRD_SHIFT_TEXT, clockWindow, myShiftsToday, nextShift, provisionalCheck, provisionalSlot } from '../lib/attendance.js';
import { nextBackToBack, openSpots, partnersOf, robotLabel, shiftTimes } from '../lib/schedule.js';
import { FLAG, reviewDays } from '../lib/review.js';
import { addDays, dayKey, firstName, fmtDay, fmtLongDay, fmtTime, greeting, initials, mondayOf, fmtHrsU } from '../lib/time.js';
import { useNow } from '../lib/hooks.js';
import { Group, Segmented, Sheet } from '../components/ui.jsx';
import { Bar, BigButton, Card, Detail, Dial, Label, Pill, Well } from '../components/Soft.jsx';
import { robotName, robotTitle } from '../lib/robots.js';
import { MISSED, RESET_DAYS, standing } from '../lib/strikes.js';
import { SWAP_CUTOFF_HOURS, SWAP_STATUS, TOO_LATE_TEXT, swapCheck } from '../lib/swaps.js';
import { OVERTIME_HOURS, weekOutlook, wouldReach } from '../lib/overtime.js';
import { longDays } from '../lib/rules.js';
import { GEO_NOTICE, GEO_NOTICE_VERSION, GEO_ON, ackNeeded, geoNoticeLabel, latestAck, siteTimeZone } from '../lib/geoNotice.js';
import { checkAtLab } from '../lib/geofence.js';
import { DEMO_PHONE, GEO_DEMO, demoCheckAtLab, demoPhone, setDemoPhone } from '../lib/geoDemo.js';

// The operator's page. Everyone signs in as themselves, on their phone or on the
// lab laptop; the laptop signs the operator out again after each clock-in or out.
export function CheckIn() {
  const { session, authStage, device, data, signOut } = useStore();
  const [done, setDone] = useState(null);
  const laptop = device === 'shared';

  useEffect(() => {
    if (!done || !laptop) return undefined;
    const id = setTimeout(() => { setDone(null); signOut({ everywhere: false }); }, 6000);
    return () => clearTimeout(id);
  }, [done, laptop, signOut]);

  if (authStage !== 'signedIn') return <SignIn />;
  if (!data) return <div className="view"><div className="skeleton tall" /></div>;
  if (!hasRole(session, 'operator')) return <StaffHere />;

  const person = { name: session.name, email: session.email, operatorId: session.operatorId };
  const primary = done
    ? <Done done={done} onNext={() => { setDone(null); if (laptop) signOut({ everywhere: false }); }} laptop={laptop} />
    : <Person person={person} onDone={setDone} laptop={laptop} />;
  return (
    <div className="checkin-layout">
      <div className="checkin-primary">{primary}{GEO_DEMO() && !laptop && <GeoDemoBar email={person.email} />}</div>
      <aside className="checkin-aside" aria-label="Your time"><MyTime person={person} /></aside>
    </div>
  );
}

function StaffHere() {
  const { session, signOut } = useStore();
  return (
    <div className="view view-narrow view-enter center-col">
      <h1 className="large-title">Hi, {firstName(session.name)}</h1>
      <p className="lede">Your account has staff roles only, so there's nothing to clock in to here.</p>
      <div className="dock">
        <a className="btn btn-primary btn-block" href="#/admin">Open admin</a>
        <button type="button" className="link-quiet" onClick={signOut}>Sign out</button>
      </div>
    </div>
  );
}

// Time on the clock as "1:26" plus ":08", counted from the server's clock-in time.
const clockParts = (ms) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return [`${h}:${String(m).padStart(2, '0')}`, `:${String(sec).padStart(2, '0')}`];
};
const andList = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const hm = (ms) => { const m = Math.max(0, Math.round(ms / 6e4)); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const shiftLabel = (r) => LOCATIONS.find((l) => l.id === locOf(r))?.templates.find((t) => t.id === r.template || (t.start === r.start && t.end === r.end))?.label || 'Shift';

// The operator's hours this week (their own time, recorded so far, plus the
// session running now) against the weekly limit.
function useMyWeek(email, now) {
  const { data } = useStore();
  return useMemo(() => {
    const wk0 = mondayOf(now);
    const mine = { ...data, punches: data.punches.filter((p) => p.email === email), schedule: (data.schedule || []).filter((r) => r.email === email) };
    const days = reviewDays(mine, wk0, addDays(wk0, 7), now);
    return { wk0, days, recorded: days.reduce((a, d) => a + d.recorded, 0) };
  }, [data, email, dayKey(now), Math.floor(now / 6e4)]); // eslint-disable-line react-hooks/exhaustive-deps
}

function WeekWell({ hours, outlook, long }) {
  const cap = CFG.weeklyHourCap;
  return (
    <Well className="op-week">
      <div className="op-row-between">
        <Label>Your hours this week</Label>
        <Label className="is-coral op-num">{(Math.round(hours * 10) / 10).toFixed(1)} / {cap}h</Label>
      </div>
      <Bar value={hours / cap} tone={hours > cap ? 'red' : 'coral'} label="Your hours this week" />
      <OvertimeNote outlook={outlook} />
      <LongDayNote long={long} />
    </Well>
  );
}

// Approaching 40 hours (2026-11-23): what they've clocked plus what's still booked.
function OvertimeNote({ outlook }) {
  if (!outlook?.level) return null;
  const ot = OVERTIME_HOURS();
  const t = fmtHrsU(outlook.total);
  return (
    <p className={clsx('op-small op-ot', outlook.level === 'over' ? 'is-red' : 'is-warn')} role="status">
      {outlook.level === 'over'
        ? `With your booked shifts you'd reach ${t} this week, at or over ${ot} hrs (overtime). Check with your lead before working more.`
        : `You're on track for ${t} this week (${fmtHrsU(outlook.worked)} clocked, ${fmtHrsU(outlook.ahead)} booked). ${ot} hrs is overtime, so check with your lead before taking more.`}
    </p>
  );
}

// California daily overtime (2026-12-02): their own days booked over 8 hrs at Mountain View.
function LongDayNote({ long }) {
  if (!long?.length) return null;
  const days = long.map((x) => `${fmtDay(new Date(`${x.date}T12:00`))} (${fmtHrsU(x.hours)})`).join(', ');
  return (
    <p className="op-small op-ot is-red" role="status">
      {`You're booked over ${long[0].limit} hrs in one day on ${days}. In California that's overtime, so check with your lead.`}
    </p>
  );
}

function Person({ person, onDone, laptop }) {
  const { data, punch, signOut, fillIn, geoAck, error: syncError, loadedAt, sync, syncing, punchTries, dismissTry } = useStore();
  // A failed refresh used to show only as a red icon; say it in words, with the time of
  // the copy on screen, so nobody trusts an old page (2026-11-17).
  const stale = syncError && !DEMO ? (
    <p className="op-stale" role="status" title={syncError}>
      Couldn’t refresh{loadedAt ? `: showing what Lotus had at ${fmtTime(loadedAt)}` : ''}.{' '}
      <button type="button" className="link" disabled={syncing} onClick={() => sync({ manual: true }).catch(() => {})}>{syncing ? 'Refreshing…' : 'Try again'}</button>
    </p>
  ) : null;
  const now = useNow(1000);
  const st = statusOf(data.punches, person.email, now);
  const open = st.open;
  const today = useMemo(() => myShiftsToday(data.schedule, data.punches, person.email, now), [data.schedule, data.punches, person.email, now]);
  const next = nextShift(data.schedule, data.punches, person.email, now);
  const week = useMyWeek(person.email, now);
  const outlook = useMemo(() => weekOutlook(data, person.email, mondayOf(now), now), [data, person.email, Math.floor(now / 6e4)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Only their own days, today through Sunday.
  const long = useMemo(() => longDays(data.schedule, dayKey(now), dayKey(addDays(mondayOf(now), 7))).filter((x) => x.email === person.email), [data.schedule, person.email, dayKey(now)]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [askReason, setAskReason] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  // A shift with no robot set asks which robot at clock-in, so hours merge per robot.
  const [robotFor, setRobotFor] = useState(null); // { shift } or { spot }
  const [forgot, setForgot] = useState(false);
  const [askProvisional, setAskProvisional] = useState(false);
  // Late for a booked shift (2026-11-30, David): an optional reason that goes with
  // the clock-in and shows on the Late arrival flag in Review. Never required, so it
  // never holds up the clock-in.
  const [lateWhy, setLateWhy] = useState('');
  // Lotus clocked them out at the end of the shift (Auto clock-out). Say so, instead of
  // a bare Clock in and 0 hours, so someone who stayed on knows how to add the time.
  const autoOut = !st.open && st.last?.type === 'out' && st.last.flag === 'auto' && now - Date.parse(st.last.ts) < 12 * 36e5 ? st.last : null;
  const home = (data.operators || []).find((o) => o.email === person.email)?.location || data.me?.location || '';
  // Location notice (Legal, 2026-12-03), only while an admin has location at clock-in
  // switched on (Settings) and only on the operator's own phone. Asked once, as soon as
  // they open Lotus after it's switched on (David, 2026-12-08), and again when the
  // notice version changes. Someone who says no can still clock in on their phone: their
  // clock-ins show "Clocked in · location off" to admins, who follow up offline, and
  // they're asked again at their next sign-in. Asking never reads the phone's location:
  // that happens only at the Clock in or Clock out tap (Legal).
  const geoNeed = GEO_ON() && !laptop ? ackNeeded(data.geoAcks, person.email) : '';
  const geoOk = useRef(false);
  const geoChoice = useRef('');
  // One look at the phone's location for this tap (geofence.js): on the phone only,
  // never for someone who chose another way on the notice. Answers the result only.
  const geoFor = (site) => {
    if (!GEO_ON() || laptop) return undefined;
    const choice = geoChoice.current || latestAck(data.geoAcks, person.email)?.choice;
    return choice === 'declined' ? Promise.resolve({ geo: 'not_shared', geoSite: site || '' }) : (GEO_DEMO() ? demoCheckAtLab(site) : checkAtLab(site));
  };
  // Asked again (a new notice version, a decline, or the localhost demo's "Show the
  // notice again"): forget this page's earlier answer.
  useEffect(() => { if (geoNeed) { geoOk.current = false; geoChoice.current = ''; } }, [geoNeed]);
  const [geoPending, setGeoPending] = useState(null); // { run }
  // Once per sign-in: open the notice without waiting for a Clock in tap.
  const signInKey = `${person.email}|${getAuth()?.expiresAt || ''}`;
  useEffect(() => {
    if (!geoNeed || geoPending) return;
    let seen = '';
    try { seen = sessionStorage.getItem(GEO_ASKED_KEY) || ''; } catch { /* storage off */ }
    if (seen === signInKey) return;
    try { sessionStorage.setItem(GEO_ASKED_KEY, signInKey); } catch { /* storage off */ }
    setGeoPending({ run: null });
  }, [geoNeed, signInKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const geoGate = (run) => {
    if (laptopOnly) { toast('Clock in on the lab laptop', { description: 'Your manager has set you to clock in on the lab laptop, not your phone.' }); return; }
    return geoNeed && !geoOk.current ? setGeoPending({ run }) : run();
  };
  const answerGeo = async (choice) => {
    const run = geoPending?.run;
    try {
      await geoAck({ version: GEO_NOTICE_VERSION, choice, site: home, timeZone: siteTimeZone(home), device: 'phone' });
    } catch (e) {
      toast.error('Couldn’t save that', { description: `${e.message} Try again.` });
      return;
    }
    geoChoice.current = choice;
    setGeoPending(null);
    geoOk.current = true;
    if (choice === 'declined') {
      toast('Location stays off', { description: 'You can still clock in. Your manager sees “location off” next to it. You’ll be asked again next time you sign in.', duration: 8000 });
      run?.();
      return;
    }
    if (!run) toast.success('Thanks, you’re set', { description: 'Your phone will ask to share location the first time you tap Clock in. Tap Allow.' });
    run?.();
  };
  // Location blocked for this site in the phone's settings: say how to turn it on. This
  // asks the browser for the permission's state only; it never reads a location.
  const [geoBlocked, setGeoBlocked] = useState(false);
  useEffect(() => {
    if (!GEO_ON() || laptop || geoNeed) { setGeoBlocked(false); return undefined; }
    let alive = true;
    let st = null;
    const upd = () => alive && setGeoBlocked(st?.state === 'denied');
    navigator.permissions?.query({ name: 'geolocation' }).then((x) => { st = x; upd(); x.onchange = upd; }).catch(() => {});
    return () => { alive = false; if (st) st.onchange = null; };
  }, [geoNeed, laptop, data.geoClockIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lab laptop only (set by a manager on Roster): no clock-in on the phone at all.
  const laptopOnly = !laptop && !!(data.operators || []).find((o) => o.email === person.email)?.laptopOnly;

  const shift = open ? (data.schedule || []).find((r) => r.id === open.shiftId) : null;
  // A provisional clock-in has no shift, but it has the lab shift it falls in, so the
  // timer, the end time and Auto clock-out work the same way.
  const provisional = !!open && open.flag === 'provisional';
  const since = open ? new Date(open.ts) : null;
  const times = shift ? shiftTimes(shift) : provisional && open.until ? { start: since, end: new Date(open.until) } : null;
  const elapsedMs = open ? now - since : 0;
  const elapsed = elapsedMs / 36e5;
  const lengthMs = times ? times.end - times.start : CFG.shiftHours * 36e5;
  const early = open && !provisional && (times ? now < new Date(times.end.getTime() - CFG.earlyGraceMinutes * 6e4) : elapsed < CFG.shiftHours - CFG.earlyGraceMinutes / 60);
  const past = times && now > times.end;

  // A clock-in or out from this browser that never reached Lotus (the phone locked
  // mid-send, 2026-11-30). Say so plainly, and note the first try on the next one.
  const missed = missedFor(punchTries, person.email);
  const missedCard = missed.length ? (
    <Card className="op-note is-red op-missed" role="alert">
      {missed.map((t) => {
        const what = t.type === 'in' ? 'clock-in' : 'clock-out';
        const still = t.type === 'in' ? !open : !!open;
        return (
          <p key={t.id}>
            Your {what} at {fmtTime(new Date(t.at))} didn't reach Lotus{t.state === 'failed' && t.error ? ` (${t.error.replace(/\.$/, '')})` : ''}.{' '}
            {still ? `${t.type === 'in' ? 'Clock in' : 'Clock out'} now: Lotus adds a note with ${fmtTime(new Date(t.at))} so your manager sees when you first tried.` : `Lotus has a later ${t.type === 'in' ? 'clock-in' : 'clock-out'} for you, so nothing to do now. Tell your lead if the time matters.`}{' '}
            <button type="button" className="link" onClick={() => dismissTry(t.id)}>Got it</button>
          </p>
        );
      })}
    </Card>
  ) : null;

  // The punch shows at once and the flow records it in the background with the
  // server's time. If the flow turns it down, the screen goes back and says why.
  function doPunch(type, extra = {}, savedNote = '') {
    if (type === 'in' && (laptopOnly || (geoNeed && !geoOk.current))) return geoGate(() => doPunch(type, extra, savedNote));
    setErr('');
    const who = person.name;
    const tried = triedNote(missed, type, fmtTime);
    const note = [extra.note, tried].filter(Boolean).join(' · ');
    const geoCheck = extra.geoCheck || geoFor(extra.location || open?.location || home);
    const { shown, saved } = punch({ type, name: person.name, email: person.email, operatorId: person.operatorId, device: laptop ? 'laptop' : 'phone', source: laptop ? 'laptop' : 'phone', ...extra, ...(note ? { note } : {}), ...(geoCheck ? { geoCheck } : {}) });
    const t = new Date(shown.ts);
    // On a phone a clock-in goes straight to the running timer; the laptop shows a
    // confirmation and signs out for the next operator.
    if (type === 'out' || laptop) onDone({ type, at: t, since, station: shown.station || open?.station, location: shown.location || open?.location, name: person.name, hours: type === 'out' ? (t - since) / 36e5 : 0, early: !!extra.flag, grace: 0, week: week.recorded + (type === 'out' ? (t - since) / 36e5 : 0), pending: true });
    setAskReason(false);
    setReason('');
    saved.then((p) => {
      const at = new Date(p.ts);
      // Never a block: the time is saved; a manager confirms they were at the lab.
      const geoNote = p.geo === 'fail' ? 'Location not confirmed: your phone didn’t place you at the lab. Your time is saved; your manager will confirm it.' : p.geo === 'unavailable' ? 'Location not confirmed: your phone couldn’t share it. Your time is saved; your manager will confirm it.' : '';
      toast.success(type === 'in' ? `${laptop ? `${who}: c` : 'C'}locked in at ${fmtTime(at)}` : `${laptop ? `${who}: c` : 'C'}locked out at ${fmtTime(at)}`, {
        ...(geoNote ? { duration: 10000 } : {}),
        description: geoNote || (type === 'out' && extra.flag ? (DEMO ? 'Demo mode: no email was sent to your manager.' : 'Your manager has been told.') : savedNote || (p.grace ? `${p.grace} min before your shift, logged for review.` : 'Saved.')),
      });
    }, (e) => {
      // Already clocked in on the server: the screen switches to Clock out by itself.
      if (type === 'in' && alreadyClockedIn(e)) {
        toast(`${laptop ? `${firstName(who)} is` : 'You’re'} already clocked in`, { description: 'Lotus has your earlier clock-in. Clock out when you’re done.', duration: 10000 });
        return;
      }
      const why = e.code === 'early' || e.code === 'over' || e.code === 'laptop' ? e.message : `${e.message}. Try again, or tell your lead the time.`;
      setErr(`Didn't save: ${why}`);
      toast.error(e.code === 'early' ? `Too early to clock in${laptop ? `, ${firstName(who)}` : ''}` : `${laptop ? `${who}’s ` : 'Your '}${type === 'in' ? 'clock-in' : 'clock-out'} didn't save`, { description: why, duration: 15000 });
    });
  }

  // A back-to-back double (2026-11-13): once the operator's next shift is open, one
  // tap clocks them out of this shift and into the next, so each shift keeps its own
  // record and the handover isn't flagged as leaving early or arriving late.
  const robotsAt = (loc) => LOCATIONS.find((l) => l.id === loc)?.robots || [];
  const following = shift ? nextBackToBack(data.schedule, shift) : null;
  const followingWin = following ? clockWindow(following, now) : null;
  const canSwitch = !!following && !open?.pending && (followingWin.state === 'grace' || followingWin.state === 'open')
    && !data.punches.some((p) => p.email === person.email && p.type === 'in' && p.shiftId === following.id);
  function switchTo(r, station) {
    setErr('');
    setRobotFor(null);
    const from = fmtTime(times.start);
    // One location look covers both: the tap is one moment at one lab.
    const geoCheck = geoFor(locOf(r));
    const { saved } = punch({ type: 'out', name: person.name, email: person.email, operatorId: person.operatorId, device: laptop ? 'laptop' : 'phone', source: laptop ? 'laptop' : 'phone', ...(geoCheck ? { geoCheck } : {}) });
    saved.catch((e) => {
      setErr(`Didn't save: ${e.message}. Try again, or tell your lead the time.`);
      toast.error(`${laptop ? `${person.name}’s ` : 'Your '}clock-out from the ${from} shift didn't save`, { description: e.message, duration: 15000 });
    });
    doPunch('in', { shiftId: r.id, location: locOf(r), station, ...(geoCheck ? { geoCheck } : {}) }, `Clocked out of your ${from} shift first. Each shift is recorded on its own.`);
  }
  const startSwitch = () => {
    const r = following;
    if (!r.station && robotsAt(locOf(r)).length > 1) return setRobotFor({ shift: r, switching: true });
    switchTo(r, r.station || robotsAt(locOf(r))[0] || '');
  };
  const switchCard = canSwitch && (
    <div className="op-switch">
      <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={startSwitch}>Switch to your {fmtTime(shiftTimes(following).start)} shift</button>
      <p className="op-hint">You're booked back to back. This clocks you out of this shift and into the next one, so each shift is recorded on its own.</p>
    </div>
  );

  const signOutLink = <button type="button" className="op-link" onClick={signOut}>{laptop ? `Not ${firstName(person.name)}? Sign out` : 'Sign out'}</button>;

  if (open) {
    // The server said we're clocked in, but this screen hasn't loaded that clock-in yet.
    const [main, sec] = open.unknownTime ? ['–:––', ''] : clockParts(past ? now - times.end : elapsedMs);
    const clockOut = () => (early ? setAskReason(true) : doPunch('out'));
    return (
      <div className="op op-screen op-enter" key="on">
        {past ? (
          <>
            <Pill tone="red" className="op-badge"><span className="op-dot is-red op-pulse" />Past your shift</Pill>
            <Label className="op-center">{provisional ? 'Shift slot' : 'Shift'} ended at {fmtTime(times.end)}</Label>
            <Dial value={1} tone="red" className="is-over" onClick={() => doPunch('out')} busy={busy} label={`Clock out. ${main} past the end of your shift`}>
              <Label className="is-red">Extra time</Label>
              <div className="op-timer is-red op-num">+{main}<span className="op-timer-sec">{sec}</span></div>
              <Pill inset tone="red" className="op-plate-action">{busy ? 'Saving…' : 'Clock out'}</Pill>
            </Dial>
            <Card className="op-note is-red">
              <p>{canSwitch ? `Your next shift has started. Switch to it below so your time counts on that shift.` : `Time after ${fmtTime(times.end)} isn't counted unless your manager approves it. Clock out now, or tell your lead why you're staying.`}</p>
            </Card>
          </>
        ) : (
          <>
            <Pill tone="green" className="op-badge"><span className="op-dot is-green op-pulse" />Clocked in</Pill>
            <Label className="op-center">{open.unknownTime ? 'You clocked in earlier · loading the time' : <>{open.pending ? 'Saving your clock-in · ' : ''}On the clock since {fmtTime(since)}</>} · {robotTitle(open.station)}{shift && partnersOf(data, shift).length ? ` · with ${andList(partnersOf(data, shift))}` : ''}</Label>
            <Dial value={shift && !open.unknownTime ? elapsedMs / lengthMs : 0} tone="green" onClick={clockOut} busy={busy} label={`Clock out. ${main} on the clock`}>
              <div className="op-timer op-num" aria-live="off">{main}<span className="op-timer-sec">{sec}</span></div>
              <Label>{shift ? `of ${clockParts(lengthMs)[0]} shift` : provisional ? 'For review' : 'Not on the schedule'}</Label>
              <Pill inset tone="coral" className="op-plate-action">{busy ? 'Saving…' : 'Clock out'}</Pill>
            </Dial>
            {provisional && (
              <Card className="op-note"><p>You clocked in without a booked shift. Your manager reviews this time before it counts{times ? `. If you forget to clock out, Lotus does it at ${fmtTime(times.end)} and notes it` : ''}.</p></Card>
            )}
            {times ? (
              <div className="op-stats">
                <Card className="op-stat"><Label>Time left</Label><div className="op-stat-val op-num">{hm(times.end - now)}</div></Card>
                <Card className="op-stat"><Label>Shift ends</Label><div className="op-stat-val op-num">{fmtTime(times.end)}</div></Card>
              </div>
            ) : !provisional && (
              <Card className="op-note"><p>You clocked in without a shift. Your manager reviews this time before it counts.</p></Card>
            )}
            {open.grace > 0 && (
              <Well className="op-row-between">
                <Label>Grace period used</Label>
                <Pill className="op-pill-sm">{open.grace} min</Pill>
              </Well>
            )}
          </>
        )}
        {open.pending && <p className="op-hint is-warn" role="status">Keep this page open until it says “Clocked in at…”. Locking your phone now can stop the clock-in reaching Lotus.</p>}
        {switchCard}
        {missedCard}
        {err && <p className="op-err" role="alert">{err}</p>}
        {stale}
        <div className="op-foot">{signOutLink}</div>
        <RobotSheet
          open={!!robotFor?.switching}
          onOpenChange={(o) => !o && setRobotFor(null)}
          busy={busy}
          lab={robotFor?.switching ? locOf(robotFor.shift) : ''}
          title="Which robot?"
          description={`Your next shift isn't tied to a robot. Pick the one you're on${robotFor?.switching && partnersOf(data, robotFor.shift).length ? ` with ${andList(partnersOf(data, robotFor.shift))}` : ''}.`}
          onConfirm={(station) => switchTo(robotFor.shift, station)}
        />
        <Sheet
          open={askReason}
          onOpenChange={setAskReason}
          title="Leaving early?"
          description={`${times ? `Your shift runs until ${fmtTime(times.end)}.` : `You've been on site ${fmtHrsU(elapsed)}.`} ${DEMO ? 'In the live app your manager gets an email with your reason. This is demo mode, so none is sent.' : 'Your manager will be told, so let them know why.'}`}
          footer={<button type="button" className="btn btn-danger btn-block" disabled={busy || !reason.trim()} onClick={() => doPunch('out', { flag: 'early', note: reason.trim() })}>{busy ? 'Saving…' : 'Clock out early'}</button>}
        >
          <textarea className="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: unwell, told Kate at 1:10 PM" aria-label="Reason for leaving early" autoFocus />
        </Sheet>
      </div>
    );
  }

  const w = next?.window;
  const card = next || today[today.length - 1] || null;
  let pill = null;
  let note = null;
  if (next && w.state === 'early') {
    pill = <Pill inset tone="coral"><Clock size={12} aria-hidden="true" />Opens {fmtTime(w.opensAt)}</Pill>;
    note = `Clock-in opens ${w.grace} min before your shift starts.`;
  } else if (next && w.state === 'grace') {
    pill = <Pill inset tone="yellow">Starts {fmtTime(w.start)}</Pill>;
    note = `You're ${w.graceUsed} min early. The minutes before ${fmtTime(w.start)} are logged and reviewed by your manager.`;
  } else if (next) {
    pill = <Pill inset tone={w.lateMin >= 5 ? 'red' : 'green'}>{w.lateMin >= 5 ? `Started ${fmtTime(w.start)}` : 'Open now'}</Pill>;
    if (w.lateMin >= 5) note = `Your shift started at ${fmtTime(w.start)}. Clocking in now is flagged as a late arrival.`;
  } else if (card) {
    pill = <Pill inset>{card.clocked ? 'Worked' : 'Missed'}</Pill>;
  }
  const canClock = next && w.state !== 'early';
  const isLate = !!canClock && w.lateMin >= 5;
  const lateNote = isLate ? lateWhy.trim().slice(0, 300) : '';
  // Someone in this lab didn't show: an operator without a shift to clock into now can
  // take the spot. Live, the Read flow lists these (no names); the demo works them out.
  const spots = canClock ? [] : DEMO ? openSpots(data, person.email, home, now) : (data.openSpots || []);
  const clockInto = (r) => {
    if (!r.station && robotsAt(locOf(r)).length > 1) return setRobotFor({ shift: r });
    doPunch('in', { shiftId: r.id, location: locOf(r), station: r.station || robotsAt(locOf(r))[0] || '', ...(lateNote ? { note: lateNote } : {}) });
    setLateWhy('');
  };
  const takeSpot = async (spot, station) => {
    setBusy(true);
    setErr('');
    try {
      const r = await fillIn(spot.shiftId);
      setRobotFor(null);
      doPunch('in', { shiftId: r.id, location: locOf(r), station: station || r.station || robotsAt(locOf(r))[0] || '' });
    } catch (e) {
      setErr(`Didn't save: ${e.message}`);
      toast.error("Couldn't take that spot", { description: e.message });
    } finally {
      setBusy(false);
    }
  };
  const pickSpot = (spot) => geoGate(() => (!spot.station && robotsAt(spot.location).length > 1 ? setRobotFor({ spot }) : takeSpot(spot, '')));

  // Provisional clock-in (Spencer, John and David, 2026-11-23): not on the schedule
  // (a last-minute swap, a schedule slip-up, covering someone) but here to work. It
  // never blocks the operator; the time counts only once a manager accepts it in Review.
  const prov = canClock ? { allowed: false, reason: 'has_shift' } : provisionalCheck({ schedule: data.schedule, punches: data.punches, email: person.email }, now);
  const clockInProvisional = ({ station, reason: why }) => {
    const location = home || locationOfRobot(station)?.id || '';
    const slot = provisionalSlot(location, new Date());
    setAskProvisional(false);
    doPunch('in', { provisional: true, location, station, note: why, template: slot?.template.id || '', until: slot ? slot.end.toISOString() : '' }, 'Your manager reviews this time before it counts.');
  };

  return (
    <div className="op op-screen op-enter" key="off">
      <header className="op-head">
        <div>
          <Label>{laptop ? 'Lab laptop' : greeting(now)}</Label>
          <h1 className="op-h1">{laptop ? person.name : `Hi, ${firstName(person.name)}`}</h1>
        </div>
        <span className="op-avatar" aria-hidden="true">{initials(person.name)}</span>
      </header>

      <Card className="op-shift">
        <div className="op-row-between op-shift-top">
          <Label>{next ? (w.state === 'early' ? 'Upcoming shift' : 'Your shift') : card ? "Today's shift" : 'No shift today'}</Label>
          {pill}
        </div>
        {card ? (
          <div className="op-details">
            <Detail icon={<Clock size={18} />}><strong>{shiftLabel(card)}</strong> · {fmtTime(card.window.start)}–{fmtTime(card.window.end)}</Detail>
            <Detail icon={<MapPin size={18} />}>{locationName(locOf(card))} · {robotLabel(card)}</Detail>
            {partnersOf(data, card).length > 0 && <Detail icon={<Users size={18} />}>With {andList(partnersOf(data, card))}</Detail>}
          </div>
        ) : (
          <p className="op-body">Nothing booked for today. If you swapped or were asked to cover, clock in without a shift below: your manager reviews the time.</p>
        )}
      </Card>

      {spots.length > 0 && (
        <Card className="op-shift op-spots">
          <div className="op-row-between op-shift-top">
            <Label>Open {spots.length === 1 ? 'spot' : 'spots'} now</Label>
            <Pill inset tone="yellow">Partner needed</Pill>
          </div>
          <p className="op-body">Someone booked here didn't show. If your lead asked you to cover, take the spot: you're booked with their partner until the shift ends, and clocked in.</p>
          {spots.map((x) => (
            <div key={x.shiftId} className="op-spot">
              <Detail icon={<Clock size={18} />}><strong>{shiftLabel(x)}</strong> · until {fmtTime(shiftTimes(x).end)}</Detail>
              <Detail icon={<MapPin size={18} />}>{locationName(x.location)} · {robotLabel(x)}</Detail>
              <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => pickSpot(x)}>{busy ? 'Saving…' : 'Take this spot and clock in'}</button>
            </div>
          ))}
        </Card>
      )}

      <div className="op-stage">
        {next ? (
          <BigButton
            onClick={() => clockInto(next)}
            disabled={!canClock}
            busy={busy}
            label={canClock ? `Clock in for ${shiftLabel(next)} on ${robotLabel(next)}` : `Clock-in opens at ${fmtTime(w.opensAt)}`}
          >
            <LogIn size={34} strokeWidth={2} aria-hidden="true" />
            <span className="op-big-label">{busy ? 'Saving…' : canClock ? 'Clock in' : 'Not yet'}</span>
            <span className="op-big-sub op-num">{canClock ? `${shiftLabel(next)} shift` : `Opens ${fmtTime(w.opensAt)}`}</span>
          </BigButton>
        ) : (
          // No shift, nothing to clock into (user rule, 2026-11-06). The flows refuse it
          // too. An open spot above books a shift first.
          <BigButton tone="plain" disabled label={card ? 'No shift to clock into now' : 'No shift to clock into today'}>
            <LogIn size={30} strokeWidth={2} aria-hidden="true" />
            <span className="op-big-label">Clock in</span>
            <span className="op-big-sub">{card ? 'No shift now' : 'No shift today'}</span>
          </BigButton>
        )}
        {note && <p className={clsx('op-hint', next && w.state !== 'early' && 'is-warn')} role="status">{note}</p>}
        {laptopOnly && <p className="op-hint is-warn" role="status">Your manager has set you to clock in on the lab laptop, not your phone.</p>}
        {geoBlocked && (
          <p className="op-hint is-warn geo-blocked" role="status">
            Location is turned off for Lotus on this phone, so your manager will have to confirm each clock-in. To turn it on:
            <span>iPhone: Settings › Privacy &amp; Security › Location Services › Safari Websites › While Using the App.</span>
            <span>Android: Chrome › ⋮ › Settings › Site settings › Location › allow this site.</span>
            <span>Then refresh Lotus.</span>
          </p>
        )}
        {isLate && (
          <label className="op-late-why">
            <span className="op-small">Running late? Add why before you tap Clock in (optional)</span>
            <textarea className="reason" rows={2} maxLength={300} value={lateWhy} onChange={(e) => setLateWhy(e.target.value)} placeholder="For example: bus was late, badge didn't work at the door" />
          </label>
        )}
        {!note && <p className="op-hint">{next ? 'The time comes from the server, not your phone.' : spots.length ? 'You can clock in by taking an open spot above.' : 'Not on the schedule but here to work? Clock in for review below.'}</p>}
        {prov.allowed && (
          <button type="button" className="btn btn-plain btn-block op-provisional" data-tour="op-provisional" disabled={busy} onClick={() => geoGate(() => setAskProvisional(true))}>Clock in without a shift</button>
        )}
        {!canClock && prov.reason === 'third_shift' && <p className="op-hint is-warn" role="status">{THIRD_SHIFT_TEXT}</p>}
        {autoOut && (
          <p className="op-hint is-warn" role="status">
            Lotus clocked you out at {fmtTime(new Date(autoOut.ts))} when your shift ended. Worked later?{' '}
            <button type="button" className="link" onClick={() => setForgot(true)}>Tell your manager the time</button>
          </p>
        )}
        {missedCard}
        {err && <p className="op-err" role="alert">{err}</p>}
        {stale}
      </div>

      <WeekWell hours={week.recorded} outlook={outlook} long={long} />
      <div className="op-foot">{signOutLink}</div>
      <ForgotSheet open={forgot} onOpenChange={setForgot} person={person} now={now} />
      <GeoNoticeSheet open={!!geoPending} mode={geoNeed} onOpenChange={(v) => !v && setGeoPending(null)} onAnswer={answerGeo} />
      <ProvisionalSheet open={askProvisional} onOpenChange={setAskProvisional} home={home} now={now} busy={busy} outlook={outlook} onConfirm={clockInProvisional} />
      <RobotSheet
        open={!!robotFor}
        onOpenChange={(o) => !o && setRobotFor(null)}
        busy={busy}
        lab={robotFor ? (robotFor.shift ? locOf(robotFor.shift) : robotFor.spot.location) : ''}
        title={robotFor?.spot ? 'Take this spot' : 'Which robot?'}
        description={robotFor?.spot ? 'Pick the robot you’re working on. You’ll see your partner’s name once you’re in.' : `Your shift isn't tied to a robot. Pick the one you're on${partnersOf(data, robotFor?.shift).length ? ` with ${andList(partnersOf(data, robotFor.shift))}` : ''}.`}
        onConfirm={(station) => (robotFor.spot ? takeSpot(robotFor.spot, station) : (doPunch('in', { shiftId: robotFor.shift.id, location: locOf(robotFor.shift), station, ...(lateNote ? { note: lateNote } : {}) }), setLateWhy(''), setRobotFor(null)))}
      />
    </div>
  );
}

// Clock in with no shift booked: which robot, and why. The reason goes to the approvers
// with the clock-in, and the time counts only once one of them accepts it.
// Localhost demo only (geoDemo.js): the presenter picks what the "phone" answers at the
// next tap. Nothing reads a real location in the demo.
function GeoDemoBar({ email }) {
  const sync = useStore((st) => st.sync);
  const [v, setV] = useState(demoPhone());
  const onReset = async () => {
    await geoDemoReset(email);
    await sync();
    toast('Notice reset', { description: 'The next clock-in on this phone shows the location notice again.' });
  };
  return (
    <div className="geo-demo" role="group" aria-label="Demo: what the phone answers">
      <span className="geo-demo-label">Location demo · the phone is</span>
      <div className="geo-demo-pick">
        {DEMO_PHONE.map((o) => (
          <button key={o.id} type="button" aria-pressed={v === o.id} className={v === o.id ? 'is-on' : ''} onClick={() => { setDemoPhone(o.id); setV(o.id); }}>{o.label}</button>
        ))}
      </div>
      <button type="button" className="link geo-demo-reset" onClick={onReset}>Show the notice again</button>
    </div>
  );
}

// The location notice, acknowledged before the first clock-in on a phone. Wording is
// in src/lib/geoNotice.js (v2, Legal 2026-12-03).
const GEO_ICONS = { when: LogIn, why: Info, what: MapPin, who: Eye, other: LifeBuoy };
function GeoNoticeSheet({ open, mode, onOpenChange, onAnswer }) {
  const [busy, setBusy] = useState('');
  useEffect(() => { if (open) setBusy(''); }, [open]);
  const answer = async (choice) => { setBusy(choice); try { await onAnswer(choice); } finally { setBusy(''); } };
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Location at clock-in"
      description={mode === 'update' ? 'We updated this notice. Please read it once more before you clock in.' : mode === 'declined' ? 'Last time you kept location off, so your manager sees “location off” next to your clock-ins. Here’s what sharing it means.' : 'Lotus now uses your phone’s location to confirm you’re at the lab when you clock in. Here’s exactly what that means.'}
      footer={(
        <div className="geo-notice-actions">
          <button type="button" className="btn btn-primary btn-block" disabled={!!busy} onClick={() => answer('accepted')}>{busy === 'accepted' ? 'Saving…' : 'I understand'}</button>
          <button type="button" className="op-link" disabled={!!busy} onClick={() => answer('declined')}>{busy === 'declined' ? 'Saving…' : 'Not now, keep location off'}</button>
        </div>
      )}
    >
      <ul className="geo-notice">
        {GEO_NOTICE.map((n) => {
          const Icon = GEO_ICONS[n.id] || Info;
          return (
            <li key={n.id}>
              <span className="geo-notice-icon" aria-hidden="true"><Icon size={18} /></span>
              <div><b>{n.title}</b><p>{n.text}</p></div>
            </li>
          );
        })}
      </ul>
      <p className="op-small geo-notice-version">{geoNoticeLabel()}</p>
    </Sheet>
  );
}

function ProvisionalSheet({ open, onOpenChange, onConfirm, busy, home, now, outlook }) {
  const labs = home ? LOCATIONS.filter((l) => l.id === home) : LOCATIONS;
  const [pick, setPick] = useState('');
  const [why, setWhy] = useState('');
  useEffect(() => { if (open) { setPick(''); setWhy(''); } }, [open]);
  const slot = provisionalSlot(home || locationOfRobot(pick)?.id || '', now);
  const ok = pick && why.trim();
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Clock in without a shift"
      description={`You're not booked right now. Clock in anyway and your manager reviews the time: it counts once they accept it. ${DEMO ? 'In the live app the approvers get an email. This is demo mode, so none is sent.' : 'The approvers get an email with your reason.'}`}
      footer={<button type="button" className="btn btn-primary btn-block" disabled={!ok || busy} onClick={() => onConfirm({ station: pick, reason: why.trim() })}>{busy ? 'Saving…' : 'Clock in for review'}</button>}
    >
      {slot && <p className="op-small op-prov-slot">Counts as the {slot.template.label} shift, {fmtTime(slot.start)}–{fmtTime(slot.end)}. If you forget to clock out, Lotus does it at {fmtTime(slot.end)}.</p>}
      {slot && outlook && wouldReach(outlook, (slot.end - Math.max(+now, +slot.start)) / 36e5) === 'over' && <p className="op-small op-prov-slot is-red" role="status">This would take you to {OVERTIME_HOURS()} hrs or more this week (overtime). Check with your lead first.</p>}
      {labs.map((L) => (
        <Group key={L.id} title={L.name}>
          <div className="robots" role="radiogroup" aria-label={`Robot at ${L.name}`}>
            {L.robots.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={pick === r} className={clsx('robot', pick === r && 'is-on')} onClick={() => setPick(r)}>
                <span className="robot-name">{r}</span>{robotName(r) && <span className="robot-who">{robotName(r)}</span>}
                {pick === r && <span className="robot-check"><Check size={14} strokeWidth={3} /></span>}
              </button>
            ))}
          </div>
        </Group>
      ))}
      <Group title="Why are you here without a shift?">
        <textarea className="reason" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="For example: swapped with Sam for today, Kate asked me to cover" aria-label="Why you're clocking in without a shift" />
      </Group>
    </Sheet>
  );
}

// Ask for a swap on a booked shift (2026-11-23). At least 24 hours ahead; after that
// the operator talks to their lead. They type who's taking it: Lotus never lists other
// operators to an operator.
function SwapSheet({ shift, onClose, now }) {
  const { data, requestSwap } = useStore();
  const [taker, setTaker] = useState('');
  const [why, setWhy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { if (shift) { setTaker(''); setWhy(''); setErr(''); } }, [shift]);
  const check = shift ? swapCheck(shift, data.swaps, now) : null;
  const t = shift ? shiftTimes(shift) : null;
  const send = () => {
    setErr('');
    requestSwap({ shiftId: shift.id, taker: taker.trim(), message: why.trim() }).then(
      () => toast.success('Swap request sent', { description: `A scheduler checks it and makes the change.${DEMO ? ' Demo mode: no email was sent.' : ''}` }),
      (e) => toast.error('Your swap request didn’t send', { description: e.message, duration: 15000 }),
    );
    onClose();
  };
  return (
    <Sheet
      open={!!shift}
      onOpenChange={(o) => !o && onClose()}
      title="Swap this shift"
      description={t ? `${fmtLongDay(t.start)} · ${shiftLabel(shift)} ${fmtTime(t.start)}–${fmtTime(t.end)} · ${locationName(locOf(shift))}` : ''}
      footer={check?.allowed ? <button type="button" className="btn btn-primary btn-block" disabled={!taker.trim()} onClick={send}>Send swap request</button> : null}
    >
      {check && !check.allowed ? (
        <p className="op-body" role="status">{check.reason === 'too_late' ? TOO_LATE_TEXT : 'You already asked to swap this shift. A scheduler will make the change or tell you why not.'}</p>
      ) : (
        <>
          <p className="op-small op-prov-slot">Agree it with a teammate first. A scheduler checks it and moves the shift to them; you're booked until then. Swaps close {SWAP_CUTOFF_HOURS} hours before the shift.</p>
          <Group title="Who is taking it?">
            <input className="reason" value={taker} onChange={(e) => setTaker(e.target.value)} placeholder="Their name" aria-label="Who is taking the shift" autoComplete="off" />
          </Group>
          <Group title="Anything the scheduler should know?">
            <textarea className="reason" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Optional" aria-label="Note for the scheduler" />
          </Group>
          {err && <p className="op-err" role="alert">{err}</p>}
        </>
      )}
    </Sheet>
  );
}

// Which robot, for a shift or open spot that doesn't name one.
function RobotSheet({ open, onOpenChange, onConfirm, busy, lab, title, description }) {
  const L = LOCATIONS.find((l) => l.id === lab);
  const [pick, setPick] = useState('');
  useEffect(() => { if (open) setPick(''); }, [open]);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={<button type="button" className="btn btn-primary btn-block" disabled={!pick || busy} onClick={() => onConfirm(pick)}>{busy ? 'Saving…' : 'Clock in'}</button>}
    >
      <Group title={L?.name}>
        <div className="robots" role="radiogroup" aria-label="Robot">
          {(L?.robots || []).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={pick === s} className={clsx('robot', pick === s && 'is-on')} onClick={() => setPick(s)}>
              <span className="robot-name">{s}</span>{robotName(s) && <span className="robot-who">{robotName(s)}</span>}
              {pick === s && <span className="robot-check"><Check size={14} strokeWidth={3} /></span>}
            </button>
          ))}
        </div>
      </Group>
    </Sheet>
  );
}

const DAY_STATUS = {
  approved: { label: 'Approved', tone: 'green' },
  ready: { label: 'Pending', tone: null },
  needs_review: { label: 'Under review', tone: 'yellow' },
  in_progress: { label: 'Today', tone: 'coral' },
};

// The operator's own week as a timesheet: each day's shift, robot and hours (the
// approved hours once a manager confirms them), and anything still under review.
function MyTime({ person }) {
  const { data } = useStore();
  const now = useNow(60000);
  const [forgot, setForgot] = useState(false);
  const [swapFor, setSwapFor] = useState(null);
  const { wk0, days } = useMyWeek(person.email, now);
  const upcoming = (data.schedule || []).filter((r) => r.email === person.email && r.date > dayKey(now) && r.date < dayKey(addDays(now, 8))).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const byDay = new Map(days.map((d) => [d.day, d]));
  const list = [...Array(7)].map((_, i) => addDays(wk0, i)).filter((d) => dayKey(d) <= dayKey(now) || byDay.has(dayKey(d)));
  const shown = days.filter((d) => d.day <= dayKey(now));
  const total = shown.reduce((a, d) => a + (d.approved ?? d.recorded), 0);
  const allApproved = shown.length > 0 && shown.every((d) => d.status === 'approved');
  const review = shown.some((d) => d.status === 'needs_review');
  return (
    <div className="op op-sheet">
      <header className="op-head">
        <div>
          <Label>Week of {wk0.toLocaleDateString([], { month: 'short', day: 'numeric' })}</Label>
          <h2 className="op-h1">Timesheet</h2>
        </div>
        <Pill inset tone={allApproved ? 'green' : review ? 'yellow' : null}>{allApproved ? 'Approved' : review ? 'Under review' : 'In progress'}</Pill>
      </header>
      <MyStanding email={person.email} now={now} />
      <div className="op-days">
        {list.map((d, i) => {
          const k = dayKey(d);
          const day = byDay.get(k);
          const future = k > dayKey(now);
          const hrs = day ? (day.approved ?? day.recorded) : 0;
          const st = day && !future ? DAY_STATUS[day.status] : null;
          const robots = day ? [...new Set([...day.shifts.map((r) => r.station), ...day.sessions.map((s) => s.station)].filter(Boolean))].map(robotTitle).join(', ') : '';
          return (
            <Card key={k} className={clsx('op-day', (!day || future) && 'is-off', 'op-rise')} style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }}>
              <div className="op-day-col">
                <span className="op-day-name">{k === dayKey(now) ? 'Today' : d.toLocaleDateString([], { weekday: 'long' })}</span>
                <Label>{d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · {day ? (future ? `Booked · ${robots}` : robots || 'No robot') : 'No shift'}</Label>
                {day && !future && day.flags.filter((f) => !f.info).map((f) => <span key={f.key} className="op-flag">{FLAG[f.code].label}{f.resolution ? ' · resolved' : ''}</span>)}
                {day && day.requests.map((c) => <span key={c.id} className="op-flag">{MISSED[c.missed].label} · sent to admins</span>)}
                {day && day.fixes.map((c) => <span key={c.id} className="op-flag is-muted">Corrected by an admin</span>)}
              </div>
              <div className="op-day-right">
                {st && <Pill inset tone={st.tone} className="op-pill-sm">{st.label}</Pill>}
                <div className={clsx('op-day-hrs op-num', (!day || future) && 'is-dim')}>{day && !future && (hrs > 0 || day.status !== 'in_progress') ? <>{hrs.toFixed(1)}<span>h</span></> : '—'}</div>
              </div>
            </Card>
          );
        })}
      </div>
      <Well className="op-total">
        <div className="op-row-between op-total-top">
          <Label>Week so far</Label>
          <div className="op-total-num op-num">{(Math.round(total * 10) / 10).toFixed(1)}<span>h</span></div>
        </div>
        <Bar value={total / CFG.weeklyHourCap} tone="ink" label="Week so far" />
        <p className="op-small">Your manager approves each week by Monday. Approved hours replace what you clocked once they're confirmed. Limit {CFG.weeklyHourCap}h a week.</p>
      </Well>
      <MyRequests email={person.email} now={now} />
      <div className="op-foot op-forgot">
        <button type="button" className="op-link" data-tour="op-forgot" onClick={() => setForgot(true)}>Forgot to clock in or out?</button>
        <a className="op-link" href="#/guide" data-tour="op-guide">How Lotus works: the guide</a>
      </div>
      <ForgotSheet open={forgot} onOpenChange={setForgot} person={person} now={now} />
      <SwapSheet shift={swapFor} onClose={() => setSwapFor(null)} now={now} />
      {upcoming.length > 0 && (
        <>
          <Label className="op-section">Coming up</Label>
          <div className="op-days">
            {upcoming.map((r) => {
              const t = shiftTimes(r);
              return (
                <Card key={r.id} className="op-day">
                  <div className="op-day-col">
                    <span className="op-day-name">{t.start.toLocaleDateString([], { weekday: 'long' })}</span>
                    <Label>{fmtDay(t.start).split(', ').slice(1).join(', ')} · {locationName(locOf(r))} · {robotLabel(r)}</Label>
                    {partnersOf(data, r).length > 0 && <span className="op-day-with">With {andList(partnersOf(data, r))}</span>}
                  </div>
                  <div className="op-day-right">
                    <span className="op-upcoming-time op-num">{shiftLabel(r)} · {fmtTime(t.start)}</span>
                    {(data.swaps || []).some((x) => x.shiftId === r.id && x.status === 'open')
                      ? <span className="op-flag">Swap asked</span>
                      : <button type="button" className="op-link op-swap-link" onClick={() => setSwapFor(r)}>Swap</button>}
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function Done({ done, onNext, laptop }) {
  const out = done.type === 'out';
  return (
    <div className="op op-screen op-enter op-done">
      <span className={clsx('op-medal', done.early && 'is-red')}><Check size={36} strokeWidth={2.5} aria-hidden="true" /></span>
      <h1 className="op-h1 op-center">{out ? 'Shift logged' : 'Clocked in'}</h1>
      <p className="op-body op-center">{fmtLongDay(done.at)} · {locationName(done.location)} · {robotTitle(done.station)}</p>
      {done.pending && <p className="op-body op-small-body op-center" role="status">Saving in the background. Lotus records the exact time as it arrives.</p>}
      {out ? (
        <Well className="op-total-well">
          <Label>Time on the clock</Label>
          <div className="op-big-num op-num">{(Math.round(done.hours * 10) / 10).toFixed(1)}<span>h</span></div>
          <p className="op-body op-small-body op-num">{done.since ? `${fmtTime(done.since)} – ${fmtTime(done.at)}` : fmtTime(done.at)}</p>
        </Well>
      ) : (
        <Well className="op-total-well">
          <Label>Clocked in at</Label>
          <div className="op-big-num op-num">{fmtTime(done.at).replace(/\s?[AP]M$/i, '')}<span>{/PM$/i.test(fmtTime(done.at)) ? 'pm' : 'am'}</span></div>
        </Well>
      )}
      {(done.early || done.grace > 0) && (
        <div className="op-tags">
          {done.early && <Pill inset tone="red">{DEMO ? 'Left early · demo, manager not emailed' : 'Left early · manager notified'}</Pill>}
          {done.grace > 0 && <Pill inset>{done.grace} min early · logged</Pill>}
        </div>
      )}
      {out && (
        <Card>
          <div className="op-row-between op-shift-top">
            <Label>Your hours this week</Label>
            <Label className="is-green op-num">{(Math.round(done.week * 10) / 10).toFixed(1)} / {CFG.weeklyHourCap}h</Label>
          </div>
          <Bar value={done.week / CFG.weeklyHourCap} tone="green" label="Your hours this week" />
        </Card>
      )}
      <div className="op-foot">
        <button type="button" className="op-btn" onClick={onNext}>{laptop ? 'Sign out for the next operator' : 'Done'}</button>
      </div>
    </div>
  );
}

// The operator's own warnings and strikes, only when there's something to show.
// Partners never see each other's.
function MyStanding({ email, now }) {
  const { data } = useStore();
  const st = standing(data.strikes, email, now);
  if (!st.count) return null;
  const tone = st.count >= 4 ? 'red' : st.count >= 2 ? 'yellow' : null;
  return (
    <Card className="op-standing">
      <div className="op-row-between">
        <span className="op-day-name">Missed clock-ins</span>
        <Pill inset tone={tone}>{st.text}</Pill>
      </div>
      <p className="op-small op-left">Clears on {st.clearsOn.toLocaleDateString([], { month: 'short', day: 'numeric' })} if you don't miss a clock-in or out before then. {st.count >= 4 ? 'Your PM will talk with you about this.' : st.count >= 3 ? 'Your lead will talk with you about this.' : 'Each miss is a step toward a strike.'}</p>
    </Card>
  );
}

// "I forgot to clock in or out": pick the shift, say what happened. Lotus emails the
// admins and copies the operator. They can't enter a time: an admin checks with the
// partner and sets it.
function ForgotSheet({ open, onOpenChange, person, now }) {
  const { data, requestCorrection } = useStore();
  const [pick, setPick] = useState('');
  const [missed, setMissed] = useState('in');
  const [message, setMessage] = useState('');
  const [err, setErr] = useState('');
  const asked = new Set((data.corrections || []).filter((c) => c.status !== 'declined').map((c) => c.shiftId));
  const shifts = (data.schedule || [])
    .filter((r) => r.email === person.email && r.date >= dayKey(addDays(now, -7)) && shiftTimes(r).start <= now && !asked.has(r.id))
    .sort((a, b) => b.date.localeCompare(a.date) || b.start.localeCompare(a.start));
  useEffect(() => { if (open) { setPick(shifts[0]?.id || ''); setMissed('in'); setMessage(''); setErr(''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => {
    setErr('');
    if (!pick) return setErr('Pick the shift.');
    if (!message.trim()) return setErr('Say what happened.');
    requestCorrection({ shiftId: pick, missed, message: message.trim() }).then(
      () => toast.success('Request sent', { description: DEMO ? 'Demo: no email was sent. Live, the admins get it and you get a copy.' : 'The admins have it, and a copy is in your email.' }),
      (e) => toast.error('Your request wasn’t sent', { description: e.message }),
    );
    onOpenChange(false);
  };
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Forgot to clock in or out?"
      description="Send this to the admins. They'll check with your partner and fix your hours."
      footer={<button type="button" className="btn btn-primary btn-block" disabled={!shifts.length} onClick={send}>Send to the admins</button>}
    >
      <Group title="Which shift">
        {shifts.map((r) => (
          <button key={r.id} type="button" role="radio" aria-checked={pick === r.id} className="row row-btn" onClick={() => setPick(r.id)}>
            <span className="row-main"><span className="row-title">{r.date === dayKey(now) ? 'Today' : fmtDay(shiftTimes(r).start)}</span><span className="row-sub">{fmtTime(shiftTimes(r).start)}–{fmtTime(shiftTimes(r).end)} · {robotLabel(r)}</span></span>
            <span className="row-trail">{pick === r.id && <Check size={18} strokeWidth={2.5} aria-hidden="true" />}</span>
          </button>
        ))}
        {!shifts.length && <div className="empty-row">No shifts in the last 7 days that still need this.</div>}
      </Group>
      <Group title="What did you miss">
        <div className="pad"><Segmented label="What you missed" value={missed} onChange={setMissed} options={[{ value: 'in', label: 'Clock-in' }, { value: 'out', label: 'Clock-out' }, { value: 'both', label: 'Both' }]} /></div>
      </Group>
      <Group title="What happened" footer={`Each missed clock-in or out counts toward a warning, and a request more than a day late counts too. The count clears after ${RESET_DAYS} days with no misses.`}>
        <div className="pad"><textarea className="reason" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="For example: my phone died, I was there the whole shift with Avery" aria-label="What happened" /></div>
      </Group>
      {err && <p className="err" role="alert">{err}</p>}
    </Sheet>
  );
}

// The operator's own missed clock-in or out requests from the last two weeks.
function MyRequests({ email, now }) {
  const { data, cancelSwap } = useStore();
  const list = (data.corrections || []).filter((c) => c.email === email && c.date >= dayKey(addDays(now, -14))).sort((a, b) => b.date.localeCompare(a.date));
  const swaps = (data.swaps || []).filter((x) => x.email === email && x.date >= dayKey(addDays(now, -14)) && x.status !== 'cancelled').sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length && !swaps.length) return null;
  const label = { open: ['Sent to admins', 'yellow'], approved: ['Corrected', 'green'], declined: ['Declined', 'red'] };
  return (
    <>
      <Label className="op-section">Your requests</Label>
      <div className="op-days">
        {swaps.map((x) => (
          <Card key={x.id} className="op-day">
            <div className="op-day-col">
              <span className="op-day-name">{fmtDay(new Date(`${x.date}T12:00`))}</span>
              <Label>Swap · {x.taker ? `to ${x.taker}` : 'shift swap'}</Label>
              {x.status !== 'open' && x.note && <span className="op-day-with">“{x.note}”</span>}
              {x.status === 'open' && <button type="button" className="op-link op-swap-link" onClick={() => cancelSwap(x.id).then(() => toast.success('Swap request cancelled'), (e) => toast.error('Couldn’t cancel the swap request', { description: e.message }))}>Cancel request</button>}
            </div>
            <div className="op-day-right"><Pill inset tone={SWAP_STATUS[x.status].tone} className="op-pill-sm">{SWAP_STATUS[x.status].label}</Pill></div>
          </Card>
        ))}
        {list.map((c) => (
          <Card key={c.id} className="op-day">
            <div className="op-day-col">
              <span className="op-day-name">{fmtDay(new Date(`${c.date}T12:00`))}</span>
              <Label>{MISSED[c.missed].label}</Label>
              {c.status !== 'open' && c.note && <span className="op-day-with">“{c.note}”</span>}
            </div>
            <div className="op-day-right"><Pill inset tone={label[c.status][1]} className="op-pill-sm">{label[c.status][0]}</Pill></div>
          </Card>
        ))}
      </div>
    </>
  );
}
