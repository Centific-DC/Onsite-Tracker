// Site settings, read at page load. Edit this file on GitHub (or in dist/ after a
// build) to reconfigure the live site; no rebuild needed.
window.ONSITE_CONFIG = {
  // Keep these three empty in the repo. The GitHub Pages deploy fills them in from the
  // repo's Actions secrets (LOTUS_READ_URL, LOTUS_WRITE_URL, LOTUS_AUTH_URL).
  // Empty = demo mode: sample data, saved only in this browser.
  readUrl: '',
  writeUrl: '',
  // Lotus Corrections flow (missed clock-in requests, strikes). Empty: they go to writeUrl.
  correctionsUrl: '',
  // Lotus Schedule Sync ("Sync now" from the Master List workbook). Empty: no button;
  // the flow still runs every day by itself.
  syncUrl: '',

  // Lotus Auth (usernames and passwords that a Lotus admin hands out). Empty = sign-ins
  // kept in this browser only, with the demo accounts Lotus-admin and Lotus-operator.
  authUrl: '',

  project: 'Google Lotus on-site',

  // Each lab, its robots and its shift templates. Robot names must be unique across
  // labs, because hours worked merge everyone's time per robot per day. To add a
  // robot (say a second one in Mountain View), add its name to that lab's list.
  // Template times are the lab's local time; overlapping templates are expected
  // handovers, never a flag. `seats` is how many operators each shift needs per day,
  // across the lab's robots (operators work in pairs, so 4 = both robots).
  // `days` are the days the lab runs: 0 = Sunday … 6 = Saturday.
  // Robot names (their host names), shown next to the robot everywhere. The robot
  // keeps its id ("Robot 3") in every saved record. Admins can change these in
  // Settings → Robots; what they save there wins over this list.
  robotNames: {
    'Robot 1': 'Stationary',
    'Robot 2': 'Mobile',
    'Robot 3': 'franka-thor-02',
    'Robot 4': 'jetson-thor-004',
  },

  locations: [
    {
      id: 'RED',
      name: 'Redmond Lab',
      robots: ['Robot 1', 'Robot 2'],
      templates: [
        { id: 'RED-AM', label: 'Morning', start: '07:00', end: '12:30', seats: 2 },
        { id: 'RED-MID', label: 'Afternoon', start: '12:00', end: '17:30', seats: 2 },
        { id: 'RED-PM', label: 'Night', start: '17:00', end: '23:00', seats: 4 },
      ],
      days: [0, 1, 2, 3, 4, 5, 6],
      // Minutes before a shift's start when clock-in opens, with a warning.
      graceMinutes: 10,
      // The lab's time zone (IANA), for local times in the location notice log.
      timeZone: 'America/Los_Angeles',
      // Location at clock-in (only while geoClockIn is on): the lab's own position and
      // how close counts as "at the lab". APPROXIMATE (17275 NE 67th Ct): confirm on site
      // before turning geoClockIn on. Operators' positions are never stored or sent.
      geofence: { lat: 47.6641, lon: -122.1052, radiusM: 150 },
    },
    {
      id: 'MTV',
      name: 'Mountain View Lab',
      robots: ['Robot 3', 'Robot 4'],
      // The times in the Master List's MV Schedule tab (2026-11-10), every day of the week.
      // Every shift is a pair on both robots: the afternoon needed 2 until 2026-11-20, which
      // showed the scheduling team's 4 bookings as "2 more than needed".
      templates: [
        { id: 'MTV-AM', label: 'Morning', start: '07:00', end: '12:00', seats: 4 },
        { id: 'MTV-MID', label: 'Afternoon', start: '12:30', end: '17:00', seats: 4 },
        { id: 'MTV-PM', label: 'Night', start: '17:30', end: '23:00', seats: 4 },
      ],
      days: [0, 1, 2, 3, 4, 5, 6],
      graceMinutes: 10,
      timeZone: 'America/Los_Angeles',
      // APPROXIMATE (1667 Plymouth St): confirm on site before turning geoClockIn on.
      geofence: { lat: 37.4186, lon: -122.0862, radiusM: 150 },
      // California daily overtime: booking someone for more than this many hours on one
      // day here is flagged (never blocked). Any double at this lab is over it. Labs
      // outside California leave it out.
      dailyOvertimeHours: 8,
    },
  ],

  // Location at clock-in (Legal sign-off 2026-12-03). Keep false on the live site
  // until the agency notice period has passed. On: operators acknowledge the location
  // notice (src/lib/geoNotice.js) before their first clock-in on a phone, and the phone
  // is asked once at each clock-in and clock-out (src/lib/geofence.js).
  geoClockIn: false,
  // Today › Map (staff only, while geoClockIn is on): the map tiles behind each lab and
  // its clock-in area. Empty = OpenStreetMap's public tiles. Any {z}/{x}/{y} tile URL
  // works; give its attribution too.
  mapTiles: '',
  mapAttribution: '',

  // Scheduling guardrails.
  weeklyHourCap: 37,
  // Overtime starts here (California, 40 hrs a week). Operators whose week (clocked plus
  // booked still ahead) goes over weeklyHourCap are shown as near it; nobody is blocked.
  overtimeHours: 40,
  // A slot where every operator has fewer completed sessions than this is a pairing risk.
  pairingMinSessions: 2,

  // Clocking out up to this many minutes after the scheduled end isn't flagged.
  // Those minutes still aren't counted as approved time.
  outsideToleranceMinutes: 5,

  // Fallback for a check-out with no shift to compare against: sooner than this after
  // check-in asks for a reason and is flagged "Left early".
  shiftHours: 6,
  earlyGraceMinutes: 15,
};
