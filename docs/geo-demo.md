# Location at clock-in: localhost demo

For showing the team how location at clock-in will work before the backend is built
(2026-12-08). Demo data only: sample operators, nothing reaches SharePoint or email.
The live site is unchanged (`geoClockIn` stays `false` in `public/config.js`).

## Run it

```
git fetch origin claude/project-thread-piz35b
git checkout claude/project-thread-piz35b
npm install
npm run demo:geo
```

Open http://localhost:5173. The demo only turns on with `npm run demo:geo`, on
localhost, with no flow addresses set (`src/lib/geoDemo.js`). A plain `npm run dev` or
the GitHub Pages build never shows it.

The demo never reads a real location. A dashed **Location demo · the phone is** bar on
the operator page picks what the "phone" answers at the next tap: **At the lab**,
**Away from the lab** or **Location off**.

## Script (about 5 minutes)

**The switch** (admin): Settings › Location at clock-in › **Ask for location at clock-in**.
It starts on in this demo. Off, nobody is asked; on, every operator is asked once, on
their phone, as soon as Lotus refreshes or they sign in. The live switch is saved in
SharePoint (`Lotus_Settings.GeoClockIn`) and stays off until Legal's notice period ends.

**Operator** (narrow the window, or use the browser's phone view):

1. Sign in as `Lotus-operator` / `Testing12345` and pick **Casey Novak**. Casey's Redmond
   Afternoon shift (12:00 to 5:30 PM) is open and Casey hasn't clocked in yet. (Any
   operator with a shift now works; Casey, the Mountain View operators, Drew, Reese
   and Sky have never seen the notice.)
2. The location notice opens as soon as Casey's page loads (once per sign-in): when, why, what's kept
   (a yes or no, never GPS), who sees it, and the other ways to clock in.
3. Tap **I understand**, then **Clock in**. The phone is checked once, at the tap ("At the lab"), and Casey is in.
4. In the demo bar pick **Away from the lab**, then **Clock out** (give a reason; it's
   early). The toast says "Location not confirmed… your manager will confirm it". The
   time is saved either way: a location result never blocks.
5. Optional: **Show the notice again** and choose **Not now, keep location off**. Casey can
   still clock in on the phone; admins see **Clocked in · location off** on Today and in
   Review and follow up offline. Casey is asked again at the next sign-in.
6. Optional: pick **Reese Park**. A manager set Reese to **Lab laptop only** (Roster, the
   operator card), so Reese's phone shows "Your manager has set you to clock in on the lab laptop".

**Admin** (sign out, then `Lotus-admin` / `Testing12345`):

7. **Records**: Casey's clock-in shows **At the lab**, Casey's clock-out **Not at the lab**.
   The tags aren't in the raw CSV.
8. **Review**, previous week: Taylor Brooks has **Not at the lab** (one clock-in
   away from the lab). Lena Ross said no and Priya Raman's phone had location off once:
   both show **Clocked in · location off**. A finished day with a non-`pass` result needs a manager's check.
9. **Today → Map** (Today has two tabs: **Timeline**, the robot time-slot view, and **Map**): pick Redmond or Mountain View. The map flies to the lab and
   draws its 150 m clock-in area. It never shows where an operator is (Legal): the
   list below it gives each booked operator's status and the result Lotus kept at
   their clock-in and clock-out (At the lab, Not at the lab, Lab laptop…).
   Map tiles are OpenStreetMap's public tiles; set `mapTiles` in `public/config.js`
   to use another source.
10. **Show on map**: open an operator from Roster (their name) or a today's day in Review.
   If they're on site now or still booked later today, the card has **Show on map**,
   which opens Today › Map at their lab with their row highlighted.
11. **Reports → Location notice → Download acknowledgments**: one row per
   acknowledgment (operator ID, notice version, choice, UTC time and lab time zone).
   Sam Okafor only acknowledged v1, so Sam is asked again at the next sign-in.

To start over, clear the site's storage in the browser (or open a private window).
