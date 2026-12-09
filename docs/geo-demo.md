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

**Operator** (narrow the window, or use the browser's phone view):

1. Sign in as `Lotus-operator` / `Testing12345` and pick **Casey Novak**. Her Redmond
   Afternoon shift (12:00 to 5:30 PM) is open and she hasn't clocked in yet. (Any
   operator with a shift now works; Casey, the Mountain View operators, Drew, Reese
   and Sky have never seen the notice.)
2. Tap **Clock in**. The location notice opens first, once: when, why, what's kept
   (a yes or no, never GPS), who sees it, and the other ways to clock in.
3. Tap **I understand**. The phone is checked once ("At the lab") and she's in.
4. In the demo bar pick **Away from the lab**, then **Clock out** (give a reason; it's
   early). The toast says "Location not confirmed… your manager will confirm it". The
   time is saved either way: a location result never blocks.
5. Optional: **Show the notice again**, then tap Clock in and choose **I'd rather clock
   in another way**. Lotus never asks her phone again; her clock-ins show "Location not
   shared".

**Admin** (sign out, then `Lotus-admin` / `Testing12345`):

6. **Records**: Casey's clock-in shows **At the lab**, her clock-out **Not at the lab**.
   The tags aren't in the raw CSV.
7. **Review**, previous week: Taylor Brooks has **Location not confirmed** (one
   clock-in away from the lab). Lena Ross chose another way; Priya Raman's phone
   couldn't say once. A finished day with a non-`pass` result needs a manager's check.
8. **Today → Map** (Today has two tabs: **Timeline**, the robot time-slot view, and **Map**): pick Redmond or Mountain View. The map flies to the lab and
   draws its 150 m clock-in area. It never shows where an operator is (Legal): the
   list below it gives each booked operator's status and the result Lotus kept at
   their clock-in and clock-out (At the lab, Not at the lab, Lab laptop…).
   Map tiles are OpenStreetMap's public tiles; set `mapTiles` in `public/config.js`
   to use another source.
9. **Show on map**: open an operator from Roster (their name) or a today's day in Review.
   If they're on site now or still booked later today, the card has **Show on map**,
   which opens Today › Map at their lab with their row highlighted.
10. **Reports → Location notice → Download acknowledgments**: one row per
   acknowledgment (operator ID, notice version, choice, UTC time and lab time zone).
   Sam Okafor only acknowledged v1, so he is asked again on his next clock-in.

To start over, clear the site's storage in the browser (or open a private window).
