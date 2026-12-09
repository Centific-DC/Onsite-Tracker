import { useEffect, useMemo, useState } from 'react';
import { Bot, CalendarX, ChevronLeft, ChevronRight, ClockAlert, LogOut, TriangleAlert, UserX } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { CFG, LOCATIONS, locOf, locationName } from '../lib/config.js';
import { buildSessions, union } from '../lib/hours.js';
import { addDays, dayKey, fmtDay, fmtLongDay, fmtTime, hoursBetween, fmtHrsU, mondayOf } from '../lib/time.js';
import { go, useHashQuery, useNow } from '../lib/hooks.js';
import { Avatar, Group, Num, Row, Segmented, Tag } from '../components/ui.jsx';
import { LayoutList, Map as MapIcon } from 'lucide-react';
import { GEO_ON } from '../lib/geoNotice.js';
import { LabMapView, MAP_LABS } from './LabMap.jsx';
import { RobotLanes } from '../components/RobotLanes.jsx';
import { ShiftSheet } from '../components/ShiftSheet.jsx';
import { backfillStart, backfills, dayPlan, robotLabel } from '../lib/schedule.js';
import { robotTitle } from '../lib/robots.js';
import { hoursWatch } from '../lib/overtime.js';
import { DAILY_LABEL, longDays } from '../lib/rules.js';

export const ISSUE = {
  early: { label: 'Left early', tone: 'bad', icon: <LogOut size={12} /> },
  noout: { label: 'No check-out', tone: 'warn', icon: <ClockAlert size={12} /> },
  noin: { label: 'No check-in', tone: 'warn', icon: <TriangleAlert size={12} /> },
  late: { label: 'Not here yet', tone: 'warn', icon: <UserX size={12} /> },
  noshow: { label: 'No-show', tone: 'bad', icon: <UserX size={12} /> },
  untracked: { label: 'Not tracked', tone: 'muted', icon: <UserX size={12} /> },
  unscheduled: { label: 'Not on the schedule', tone: 'warn', icon: <CalendarX size={12} /> },
  provisional: { label: 'Provisional clock-in', tone: 'warn', icon: <CalendarX size={12} /> },
  hours: { label: 'Near 40 hrs', tone: 'warn', icon: <ClockAlert size={12} /> },
  hours_over: { label: '40 hrs or more', tone: 'bad', icon: <ClockAlert size={12} /> },
  long_day: { label: DAILY_LABEL(8), tone: 'bad', icon: <ClockAlert size={12} /> },
  swap: { label: 'Swap request', tone: 'warn', icon: <CalendarX size={12} /> },
};

export function issueDetail(i) {
  if (i.kind === 'early') return `Out at ${fmtTime(i.at)} after ${fmtHrsU(i.hours)}${i.note ? ` · “${i.note}”` : ''}`;
  if (i.kind === 'noout') return `In at ${fmtTime(i.at)}, never checked out · hours not counted`;
  if (i.kind === 'unscheduled') return `In at ${fmtTime(i.at)} with no shift booked that day`;
  if (i.kind === 'provisional') return `In at ${fmtTime(i.at)} with no shift booked · counts once a manager accepts it in Review${i.reason ? ` · “${i.reason}”` : ''}`;
  return `Out at ${fmtTime(i.at)} with no check-in`;
}

export function Today() {
  const { data } = useStore();
  const now = useNow(30000);
  const [offset, setOffset] = useState(0);
  const day = addDays(now, offset);
  const k = dayKey(day);
  const isToday = offset === 0;

  const { sessions, issues } = useMemo(() => buildSessions(data.punches, now), [data.punches, now]);
  const daySessions = sessions.filter((s) => s.day === k);
  const live = sessions.filter((s) => s.live);
  const stations = CFG.stations.length ? CFG.stations : [...new Set(sessions.map((s) => s.station))];
  const running = new Set(live.map((s) => s.station)).size;
  const schedule = data.schedule || [];
  const plan = useMemo(() => dayPlan(schedule, sessions, issues, day, now), [schedule, sessions, issues, k, now]);
  const needFill = isToday ? backfills(plan.rows) : [];
  const [fill, setFill] = useState(null); // the missing shift being backfilled

  // Needs attention: check-in problems, people missing from the plan, and check-ins
  // nobody scheduled. Today looks back a week; another day shows only that day.
  const attention = useMemo(() => {
    const out = issues
      .filter((i) => (isToday ? now - i.at < 7 * 864e5 : dayKey(i.at) === k))
      .map((i) => ({ key: `${i.kind}-${i.email}-${+i.at}`, kind: i.kind, name: i.name, at: i.at, sub: `${fmtDay(i.at)} · ${robotTitle(i.station)} · ${issueDetail(i)}` }));
    const days = isToday ? [...Array(7)].map((_, n) => addDays(now, -n)) : [day];
    for (const d of days) {
      const p = dayKey(d) === k ? plan : dayPlan(schedule, sessions, issues, d, now);
      for (const r of p.rows) {
        if (r.status !== 'late' && r.status !== 'noshow') continue;
        out.push({ key: `${r.status}-${r.id}`, kind: r.status, name: r.name, at: r.startAt, sub: `${fmtDay(r.startAt)} · ${robotLabel(r)} · due ${fmtTime(r.startAt)}–${fmtTime(r.endAt)}${r.status === 'late' ? ', no check-in yet' : ', never checked in'}` });
      }
      for (const u of p.unscheduled) {
        if (u.provisional) { out.push({ key: `prov-${u.email}-${+u.start}`, kind: 'provisional', name: u.name, at: u.start, sub: `${fmtDay(u.start)} · ${robotTitle(u.station)} · ${issueDetail({ kind: 'provisional', at: u.start, reason: u.reason })}` }); continue; }
        if (!schedule.length) continue;
        out.push({ key: `unsch-${u.email}-${dayKey(d)}`, kind: 'unscheduled', name: u.name, at: u.start, sub: `${fmtDay(u.start)} · ${robotTitle(u.station)} · in at ${fmtTime(u.start)}` });
      }
    }
    if (isToday) {
      // Approaching 40 hrs this week (clocked plus booked still ahead), and swaps waiting.
      for (const x of hoursWatch(data, mondayOf(now), now)) out.push({ key: `ot-${x.email}`, kind: x.level === 'over' ? 'hours_over' : 'hours', name: x.name, at: now, sub: `This week · ${fmtHrsU(x.worked)} clocked + ${fmtHrsU(x.ahead)} booked = ${fmtHrsU(x.total)} · 40 hrs is overtime` });
      // Booked over 8 hrs in one day at a California lab, today through Sunday (daily overtime).
      for (const x of longDays(schedule, k, dayKey(addDays(mondayOf(now), 7)))) out.push({ key: `day-${x.email}-${x.date}`, kind: 'long_day', name: x.name, at: now, sub: `${fmtDay(new Date(`${x.date}T12:00`))} · ${locationName(x.location)} · ${fmtHrsU(x.hours)} booked · over ${x.limit} hrs in one day is overtime in California` });
      for (const w of (data.swaps || []).filter((y) => y.status === 'open')) out.push({ key: `swap-${w.id}`, kind: 'swap', name: w.name, at: now, sub: `${fmtDay(new Date(`${w.date}T12:00`))} · ${w.start}–${w.end} · to ${w.taker || 'someone'} · make the change on Schedule` });
    }
    const rank = { late: 0, noshow: 1, early: 2, noout: 3, noin: 4, provisional: 5, unscheduled: 6, hours_over: 7, long_day: 8, hours: 9, swap: 10 };
    // People missing right now first, then the rest newest first.
    return out.sort((a, b) => (a.kind === 'late' ? 0 : 1) - (b.kind === 'late' ? 0 : 1) || b.at - a.at || rank[a.kind] - rank[b.kind]);
  }, [issues, plan, schedule, sessions, isToday, k, now, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const missingNow = plan.rows.filter((r) => r.status === 'late').length;
  // The lab map (LabMap.jsx): only while location at clock-in is on, and only for labs
  // with a clock-in area set. It shows labs, never operators' positions.
  // "Show on map" from an operator card or Review opens #/admin/today?map=RED&who=email.
  const hq = new URLSearchParams(useHashQuery());
  const mapLab = hq.get('map') || '';
  const mapWho = hq.get('who') || '';
  const [tab, setTab] = useState(mapLab ? 'map' : 'timeline');
  useEffect(() => { if (mapLab) { setTab('map'); setOffset(0); } }, [mapLab, mapWho]);
  const showMap = GEO_ON() && MAP_LABS().length > 0;
  const view = showMap && tab === 'map' ? 'map' : 'timeline';
  const tabs = showMap ? <Segmented label="Today view" value={view} onChange={setTab} options={[{ value: 'timeline', label: 'Timeline', icon: <LayoutList size={15} /> }, { value: 'map', label: 'Map', icon: <MapIcon size={15} /> }]} /> : null;

  return (
    <div className="view view-enter">
      <header className="page-head">
        <div>
          <h1 className="large-title">{isToday ? 'Today' : fmtDay(day)}</h1>
          <p className="lede">
            {isToday
              ? live.length
                ? `${live.length} on site · ${running} of ${stations.length} robots running${missingNow ? ` · ${missingNow} not here yet` : ''}`
                : 'No one is on site right now'
              : fmtLongDay(day)}
          </p>
        </div>
        <div className="today-head-tools">
          {tabs}
          <div className="stepper" role="group" aria-label="Day">
            <button type="button" className="icon-btn" aria-label="Previous day" onClick={() => setOffset((o) => o - 1)}><ChevronLeft size={18} /></button>
            <button type="button" className="btn btn-plain btn-sm" disabled={isToday} onClick={() => setOffset(0)}>Today</button>
            <button type="button" className="icon-btn" aria-label="Next day" disabled={isToday} onClick={() => setOffset((o) => o + 1)}><ChevronRight size={18} /></button>
          </div>
        </div>
      </header>

      {view === 'map' ? <LabMapView plan={plan} lab={mapLab} focus={mapWho} /> : <>

      {needFill.length > 0 && (
        <Group title="Needs a replacement" className="group-urgent" tour="today-backfill">
          {needFill.flatMap((b) => b.missing.map((r) => (
            <Row
              key={r.id}
              className="row-in"
              leading={<span className="row-icon icon-warn"><Bot size={18} /></span>}
              title={<>{locationName(b.location)} · {robotLabel(b)} <Tag tone="warn">{b.here} of {b.planned} on site</Tag></>}
              subtitle={`${r.name} isn't here · due ${fmtTime(r.startAt)}–${fmtTime(r.endAt)}`}
              trailing={<button type="button" className="btn btn-primary btn-sm" onClick={() => setFill(r)}>Replace</button>}
            />
          )))}
        </Group>
      )}

      {LOCATIONS.map((l, i) => {
        const mine = daySessions.filter((x) => l.robots.includes(x.station));
        let worked = 0;
        for (const r of l.robots) for (const [a, b] of union(mine.filter((x) => x.station === r))) worked += (b - a) / 36e5;
        return (
          <Group
            key={l.id}
            title={l.name}
            action={<span className="group-aside"><Num value={worked} format={(v) => `${fmtHrsU(v)}`} /> worked · {live.filter((x) => l.robots.includes(x.station)).length} on site</span>}
            footer={i === LOCATIONS.length - 1 ? "Thin lines are each operator's time. The bar beneath is the robot's hours worked, so two operators working together count once. Overlapping handovers are expected." : undefined}
          >
            <RobotLanes day={day} sessions={mine} planned={plan.rows.filter((r) => locOf(r) === l.id && (r.status === 'late' || r.status === 'noshow' || r.status === 'upcoming'))} stations={l.robots} now={now} pairSize={2} />
          </Group>
        );
      })}

      <div className="split">
        <Group
          title="Needs attention"
          action={attention.length > 0 && <button type="button" className="link" onClick={() => go('admin/records?flags')}>See all</button>}
        >
          {attention.length ? attention.slice(0, 8).map((i, n) => (
            <Row
              key={i.key}
              className="row-in"
              style={{ animationDelay: `${n * 30}ms` }}
              leading={<Avatar name={i.name} tone={ISSUE[i.kind].tone} />}
              title={<>{i.name} <Tag tone={ISSUE[i.kind].tone} icon={ISSUE[i.kind].icon}>{ISSUE[i.kind].label}</Tag></>}
              subtitle={i.sub}
            />
          )) : <div className="empty-row">{isToday ? 'Nothing in the last 7 days. Missing operators, early check-outs and missed check-outs land here.' : 'Nothing on this day.'}</div>}
        </Group>
        {isToday && (
          <Group title="On site" tour="today-onsite">
            {live.length ? live.sort((a, b) => a.start - b.start).map((s, i) => (
              <Row
                key={s.email}
                className="row-in"
                style={{ animationDelay: `${i * 30}ms` }}
                leading={<Avatar name={s.name} tone="on" />}
                title={<>{s.name}{s.geoIn === 'fail' ? <Tag tone="warn">Not at the lab</Tag> : (s.geoIn === 'unavailable' || s.geoIn === 'not_shared') && <Tag tone="warn">Clocked in · location off</Tag>}</>}
                subtitle={`${locationName(locOf(s))} · ${robotTitle(s.station)} · since ${fmtTime(s.start)}`}
                trailing={<span className="mono-num">{fmtHrsU(hoursBetween(s.start, now))}</span>}
              />
            )) : <div className="empty-row">Check-ins show up here as operators arrive.</div>}
          </Group>
        )}
      </div>

      <ShiftSheet
        open={!!fill}
        onOpenChange={(o) => !o && setFill(null)}
        backfill={fill?.name}
        initial={fill && { date: fill.date, location: locOf(fill), station: fill.station, start: backfillStart(fill, now), end: fill.end, note: `Replacing ${fill.name}`, replaces: fill.id }}
      />
      </>}
    </div>
  );
}
