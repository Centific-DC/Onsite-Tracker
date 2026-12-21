# Lotus on-site time tracking: SharePoint lists and Power Automate flows

Prompt for the bot that builds the backend. Copy everything below the line into the bot as one message.

---

You are building the backend for **Lotus**, an on-site time-tracking web app used by Centific on the Google Lotus project. The app is a static React page (GitHub Pages). Everyone signs in with a **username and password that a Lotus admin hands out** (the same pattern as the Project Atlas app), through the **Lotus Auth** flow below. Sign-in returns a token, and every call to the other two HTTP flows carries it in the body. Build the SharePoint lists, the flows and the reminder email exactly as specified, because the app depends on these names and JSON shapes. When something here can't be done as written, stop and report what and why. Don't substitute something else.

## Ground rules

- **Site:** SharePoint site `DataCollectionUSHUB` (https://digitaltechedge.sharepoint.com/sites/DataCollectionUSHUB). Create every list there.
- **Identity comes from the sign-in token, never from anything else in the request body.** No Microsoft accounts are involved. All three HTTP triggers (Lotus Auth, Lotus Read, Lotus Write) are set to **Who can trigger: Anyone**, because the app is a public page and the token is the check.
    - Every Read and Write body has `"token": "<64 hex characters>"`. The app sends it as `Content-Type: text/plain` (to avoid a CORS preflight), so parse the body with `json(triggerBody())` and don't set a schema that requires `application/json`.
    - **Token check** (first step of Read and Write, and of the Auth ops that need it): get the `Lotus_Users` row where `Token` = the body's `token` (top 1). If there's no row, `Active` = No, or `TokenExpires` is before `utcNow()`, respond **401** `{"error":"Please sign in again."}`. Respond 401 **only** when the lookup succeeded: if the lookup itself fails, is throttled (429) or times out, respond **503** `{"error":"Lotus is busy. Try again in a moment."}` (the token-check condition must never run on a failed or empty lookup body). A 401 makes the app sign the person out. If `MustChangePassword` = Yes, respond **403** `{"error":"Choose your own password first."}`.
    - Put the row's `Title` (the email, lower case) in one Compose named `callerEmail`. Everything below uses it.
- **Roles** come from that same row: `Roles`, split on `;`.
- **Passwords never reach the flows.** The app hashes them in the browser (PBKDF2-SHA256, 210,000 iterations, 16-byte salt, base64) and sends only the hash. The flow stores and compares hashes and salts; it never computes one.
- **Time:**
    - Every timestamp the server records is `utcNow()` in ISO 8601 UTC.
    - Site-local date and time use `convertFromUtc(..., 'Pacific Standard Time', ...)`. Both labs (Redmond and Mountain View) are on Pacific time.
    - Never accept a client-supplied time for a clock-in or clock-out.
- **Append only:** `Lotus_Punches`, `Lotus_Approvals` and `Lotus_Audit` are only ever added to. Nobody edits or deletes their rows. Set list permissions so only the flow's connection account can edit them, and staff can read.
- **Every write action adds one `Lotus_Audit` row** (below), in the same run.
- **No money:** no rates, pay, markups or agency fields anywhere.
- **Responses:**
    - Always `Content-Type: application/json`.
    - Errors are `{"error":"<message a person can read>"}` with status 400, 403, 404 or 409.
    - Success is status 200.
- **Speed** (user ask, 2026-11-05: adding an operator and sending emails took far too long). The app waits up to 110 s, then gives up. Targets:
    - Under 3 s: `signin`, `salt`, a one-user `users_upsert`, `user.create`, `user.reset_link`, `reset`, one welcome or reset `email_send`, `punch`, `fill_in`.
    - Under 5 s: Read for an operator; under 10 s: Read `all` for staff; under 15 s: a 20-row `users_upsert` or a 10-message `email_send`.
    - **The app never waits on Write for everyday edits** (the Atlas pattern, 2026-11-05). Shift adds and changes, shift deletes, edits to people already on the roster, flag decisions and the client's successful hours show at once and go through a save queue in the browser, up to 3 calls at a time, retried after 5, 15, 30, 60 and 120 s on no answer, 429, 5xx or 503. So each of these must be safe to receive twice: `shift_delete` of a missing id is 200, `users_upsert` matches by email, `resolve_flag` replaces by key, `client` replaces by week. For new shifts (no `id`) the app checks a fresh Read before resending after a timeout or 502/504, so it doesn't book a shift twice. A 4xx other than 401/408/429 is final, and the app undoes the change on screen. Approvals, clock-ins, fill-ins, new users, imports and emails are not queued: those still wait for the flow's answer.
    - **One-job flows** (2026-11-06). Each takes the same `text/plain` body and token and answers the same way as Write (or Auth) for its op; only the URL changes. The app picks the flow by op (src/lib/routes.js); a flow whose secret is unset falls back to Write, and the reset ops fall back to Auth. URLs come only from these Actions secrets, filled into the built config.js:
        | Op | Flow | Actions secret | Config key |
        |---|---|---|---|
        | `users_upsert` with 1 user | Save User | `LOTUS_SAVE_USER_URL` | `saveUserUrl` |
        | `users_upsert` with 2+ users | Save Users | `LOTUS_SAVE_USERS_URL` | `saveUsersUrl` |
        | `shift_upsert` | Save Shift | `LOTUS_SAVE_SHIFT_URL` | `saveShiftUrl` |
        | `shift_delete` | Delete Shift | `LOTUS_DELETE_SHIFT_URL` | `deleteShiftUrl` |
        | `punch` (clock in and out) | Punch | `LOTUS_PUNCH_URL` | `punchUrl` |
        | `email_send` | Send Email | `LOTUS_SEND_EMAIL_URL` | `sendEmailUrl` |
        | `change-password`, `user.reset`, `user.reset_link`, `reset` (Auth ops) | Reset Password | `LOTUS_RESET_PASSWORD_URL` | `resetPasswordUrl` |
        | `user_delete` (§4) | Delete User | `LOTUS_DELETE_USER_URL` | `deleteUserUrl` |

        Everything else (`fill_in`, `resolve_flag`, `approve_day`, `reopen_day`, `template_save`, `client`) stays on Write, and sign-in, accounts and activate/deactivate stay on Auth. The test-only `undo_punch` is never called by the app.
    - The app sends a roster import as `users_upsert` calls of at most 5 users, and a schedule import as `shift_upsert` calls of at most 25 shifts, one call after another, so no single call nears the flow's 2-minute limit. Each call must still be idempotent by email (users) or id (shifts).
    - How:
        - *Get items* with a `$filter` and `Top Count` (1 when looking up one row), never a whole list just to find one row.
        - Read a list once and use *Filter array* inside loops, not a *Get items* per item.
        - Give *Apply to each* concurrency (10 to 20) wherever the items don't depend on each other.
        - Independent steps go in parallel branches.
        - Respond as soon as the result is known, and put audit rows and notification emails that the answer doesn't depend on after the Response.
        - Look rows up with `$top=1` on indexed columns (`Title`, `Token`, `Email`, `Username`).
        - Use *Compose* instead of variables wherever a value is set once.
        - Hot-path actions (the token check, lookups, the write itself): retry policy *Fixed interval*, count 1, interval `PT5S`, so a throttled call doesn't sit in exponential back-off.
- **Secrets:** never put trigger URLs, tokens, salts or passwords in chat, flow names, flow descriptions or run logs. Turn on **Secure inputs/outputs** for any action that sees one.
- **Pagination:** turn on pagination (threshold 5000) on every *Get items*, so lists over 100 rows aren't cut off.
- **Columns:** text is *Single line of text* unless marked otherwise. The list's built-in `Title` column holds the key shown in each table. Don't rename internal column names after creating them.

## 1. SharePoint lists

### `Lotus_Users`: everyone who can sign in, operators and staff

| Column | Type | Example | Notes |
|---|---|---|---|
| `Title` | text | `avery.lin@centific.com` | Email, lower case. The key |
| `Name` | text | `Avery Lin` | Unique among active users. A duplicate gets ` 2`, ` 3` added |
| `OperatorID` | text | `OP-0007` | Operators only. `OP-` + 4 digits, never reused |
| `Username` | text | `avery.lin` | What they type to sign in. Unique, compared lower-cased. Set by an admin |
| `Roles` | text | `operator` or `scheduler;approver` | Any of `operator`, `scheduler`, `approver`, `reporting`, `admin`, separated by `;`. Only set through the Auth flow's user ops |
| `HomeLocation` | text | `RED` | `RED` (Redmond Lab) or `MTV` (Mountain View Lab). Operators work at their home lab only: Write refuses shifts and clock-ins anywhere else |
| `Cohort` | text | `Cohort 3` | From Active Roster 2 |
| `CompletedSessions` | number | `4` | From Active Roster 2 |
| `CompletedAsOf` | text | `2026-11-05` | Date of the import that set `CompletedSessions` |
| `TrainingStatus` | text | `Trained` | From Active Roster 2 |
| `Experience` | choice | `experienced` | Set by an admin on Roster: `experienced`, `new`, or empty (then the app decides from `CompletedSessions`). Every pair needs at least one experienced operator |
| `LaptopOnly` | yes/no | `No` | Set by a scheduler or admin on Roster (2026-12-08): this operator clocks in on the lab laptop only. **New column**, default No. In Write `punch`, a `type` = `in` with `device` = `phone` from a `LaptopOnly` caller answers 403 `{"error":"Your manager has set you to clock in on the lab laptop.","code":"laptop"}` and saves nothing (clock-outs are never refused). Read returns it as `laptopOnly` |
| `Active` | yes/no | Yes | No = can't sign in |
| `PasswordSalt` | text | base64 | Empty = this person has no sign-in yet (e.g. just imported from the roster) |
| `PasswordHash` | text | base64 | |
| `MustChangePassword` | yes/no | Yes | Yes after an admin adds or resets them: they must pick their own password |
| `TempExpires` | text | ISO UTC | Set to now + 7 days by `user.create` and `user.reset`; cleared by `change-password`. A temp password past this time no longer signs in |
| `FailedCount` | number | `0` | Wrong passwords in a row |
| `LockedUntil` | text | ISO UTC | Set for 15 minutes after 5 wrong passwords |
| `Token` | text | 64 hex characters | Current sign-in. Empty = signed out |
| `TokenExpires` | text | ISO UTC | 12 hours after sign-in |
| `LastSignIn` | text | ISO UTC | |
| `ResetHash` | text | 64 hex characters | SHA-256 of the one-time code in a password reset link (the app hashes it; Power Automate can't). Set by `user.reset_link`; cleared when the link is used, and by `change-password` and `user.reset` |
| `ResetExpires` | text | ISO UTC | `user.reset_link` sets it to now + 24 hours. After that the link no longer works |

**Permissions:** this list holds password hashes and sign-in tokens, so only the flows' connection account may read or edit it. Break inheritance and remove everyone else. The Read flow returns users without any of the last nine columns.

The first admin is created by the Auth flow's `bootstrap` op (below). After that, admins add everyone else from the app's Users page.

### `Lotus_Shifts`: the schedule

| Column | Type | Example |
|---|---|---|
| `Title` | text | `S-` + `guid()`. The ShiftID |
| `Date` | text | `2026-11-06` (`yyyy-MM-dd`, site-local) |
| `OperatorID` | text | `OP-0007` |
| `Email` | text | `avery.lin@centific.com` |
| `Name` | text | `Avery Lin` |
| `Location` | text | `RED` |
| `Robot` | text | `Robot 1`, or empty = any robot (user rule, 2026-11-05: the robot is optional as long as operators know who they're paired with) |
| `Pair` | text | `P-3k9x2a1b`. Shifts with the same `Pair` on the same `Date` are partners, whatever their robot. Empty = pair the old way (same `Date`, `Location` and `Robot`, overlapping more than 60 minutes) |
| `Replaces` | text | `S-…` of a no-show this shift replaces. That shift drops out of its pair; it stays on the schedule as the record of the no-show |
| `Template` | text | `RED-AM` (empty for a custom time) |
| `Start` | text | `07:00` (24h, site-local) |
| `End` | text | `12:30` |
| `Note` | text | `Backfill for Jordan` |
| `Source` | text | `app` (added in Lotus), `import` (Schedule → Import), `fill_in`, or `sheet` (made by the Master List sync, §6a). When a save leaves `source` empty, keep the row's current value (`app` for a new row) |
| `SheetKey` | text | Only on rows the Master List sync made: `<Location>\|<Date>\|<shift, lower case>\|<email, lower case>`, e.g. `RED\|2026-11-12\|night\|avery.lin@centific.com`. **Index it.** Never cleared by a save that leaves it empty |
| `ReminderSentAt` | text | ISO UTC, set by the reminder flow |
| `UpdatedBy` | text | caller email |
| `Updated` | text | ISO UTC |

### `Lotus_SheetSkips`: Master List rows removed in Lotus

When a scheduler removes a shift the Master List sync made, the sync must not add it back the next morning. One row per removed shift:

| Column | Type | Example |
|---|---|---|
| `Title` | text | the shift's `SheetKey`. **Index it** |
| `Date` | text | `2026-11-12`. Rows for past days can be deleted by the sync |
| `RemovedBy` | text | caller email |
| `RemovedAt` | text | ISO UTC |

### `Lotus_Punches`: every clock-in and clock-out (append only)

| Column | Type | Example |
|---|---|---|
| `Title` | text | `guid()`. The PunchID |
| `Timestamp` | text | `utcNow()`, ISO |
| `Date` | text | site-local `yyyy-MM-dd` |
| `Time` | text | site-local `HH:mm` |
| `OperatorID` | text | from `Lotus_Users` |
| `Email` | text | `callerEmail` |
| `Name` | text | from `Lotus_Users` |
| `InOut` | text | `IN` or `OUT` |
| `Location` | text | `RED` |
| `Robot` | text | `Robot 2` |
| `ShiftID` | text | the shift it belongs to. Empty on a provisional clock-in (`Flag` = `Provisional`, 2026-11-23) and on rows from before 2026-11-06 |
| `GraceMinutes` | number | minutes before the scheduled start, computed by the flow |
| `Device` | text | `laptop` or `phone`, as reported by the app; `system` for an auto clock-out |
| `Flag` | text | `Left early`, `Auto clock-out` (section 7), `Provisional` (an `IN` with no shift booked, see `punch`) or empty |
| `Template` | text | provisional `IN` only: the lab shift it falls in, e.g. `RED-MID`. **New column (2026-11-23)** |
| `PlannedEnd` | text | provisional `IN` only: ISO UTC end of that lab shift, used by Auto clock-out (§7). **New column (2026-11-23)** |
| `Note` | text | the operator's reason for leaving early |
| `DeviceTime` | text | the device clock, for audits only |
| `Geo` | text | location at this clock-in or out, **only while `geoClockIn` is on** (2026-12-03): `pass`, `fail`, `unavailable`, `not_shared`, or empty. **New column.** Decided on the phone; the flow never sees a position |
| `GeoSite` | text | the lab `Geo` was checked against, e.g. `MTV`. **New column** |

### `Lotus_FlagResolutions`: a manager's decision on each flag

| Column | Type | Example |
|---|---|---|
| `Title` | text | the flag key the app sends, e.g. `avery.lin@centific.com\|2026-11-03\|outside_shift\|1762189200000` |
| `Outcome` | text | `accept`, `decline` or `noted` |
| `Reason` | multi-line text | required, never empty |
| `EndTime` | text | ISO UTC. Only for a missing clock-out, when the manager enters the real end |
| `By` | text | `callerEmail` |
| `RecordedAt` | text | `utcNow()`; returned as `at` |

If a flag is resolved again, update the existing row with the same `Title`. The audit row keeps the history.

### `Lotus_Corrections`: missed clock-in or out requests

The project owner's rule (2026-11-10): only admins change hours away from what the clock recorded. An operator who forgot to clock in or out sends a request from Lotus; the flow emails the admins and copies the operator, which is the formal paper trail. An admin checks with the scheduled partner, then sets the real times or declines. The punches themselves are never changed.

| Column | Type | Example |
|---|---|---|
| `Title` | text | `C-` + 8 characters of `guid()`; returned as `id` |
| `Email` | text | the operator's email |
| `Name` | text | the operator's name, from `Lotus_Users` |
| `OperatorID` | text | `OP-0007` |
| `Date` | text | the shift's `Date` |
| `ShiftID` | text | the `Lotus_Shifts` row it's about |
| `Missed` | text | `in`, `out` or `both` |
| `Message` | multi-line text | the operator's words, or a summary of their email |
| `Source` | text | `app` (sent from Lotus) or `email` (logged by an admin) |
| `RequestedAt` | text | `utcNow()` for `app`; for `email`, when the email arrived (ISO UTC, from the admin) |
| `Status` | text | `open`, `approved` or `declined` |
| `PartnerConfirmed` | yes/no | the admin ticked that the partner confirmed |
| `TimeIn`, `TimeOut` | text | ISO UTC, set by the admin on approval. These replace the clock record for this shift's hours |
| `Note` | multi-line text | the admin's note, required |
| `Counts` | yes/no | whether it counted toward a warning |
| `NoCountReason` | text | required when an approved request doesn't count (an app or flow problem, a scheduling mistake) |
| `ResolvedBy` | text | `callerEmail` |
| `ResolvedAt` | text | `utcNow()` |

Status changes update the row; the `Lotus_Audit` rows keep the history.

### `Lotus_Strikes`: soft warnings and strikes

Each counted miss is one row. The app works out the step from the rows: the 1st counted miss is a **soft warning**, then **Strike 1** (noted), **Strike 2** (a talk with the lead) and **Strike 3** (a talk with the PM and a removal review). After **30 days with no new counted miss** the count goes back to zero. Lotus records and emails each step but never blocks anyone.

| Column | Type | Example |
|---|---|---|
| `Title` | text | `K-` + 8 characters of `guid()`; returned as `id` |
| `Email`, `Name`, `OperatorID` | text | the operator |
| `Date` | text | the day of the miss |
| `Reason` | text | `missed_in`, `missed_out`, `missed_both` or `late_report` |
| `Ref` | text | the correction `Title`, or the flag key (`no_clockout` or `auto_clockout`) for a missed clock-out confirmed in review |
| `StrikeAt` | text | `utcNow()`; returned as `at` (SharePoint doesn't allow a column named `At`) |
| `By` | text | `callerEmail` |
| `Emailed` | yes/no | the strike email was sent |
| `Voided` | yes/no | an admin cancelled it |
| `VoidReason`, `VoidedBy`, `VoidedAt` | text | required when cancelling |

Never delete a row: a cancelled one stays, with `Voided` = Yes. **At most one row per `Email`, `Date` and `Reason`** that isn't voided: skip the add if one exists.

### `Lotus_Swaps`: shift swap requests (2026-11-23)

An operator who can't make a booked shift asks for a swap and names who is taking it; a scheduler moves the shift or declines. **New list.**

| Column | Type | Example |
|---|---|---|
| `Title` | text | `W-` + `guid()`. The swap id |
| `ShiftID` | text | the requester's `Lotus_Shifts` row |
| `Date`, `Start`, `End`, `Location` | text | copied from that shift when asked, so the request still reads after the shift moves |
| `Email`, `Name`, `OperatorID` | text | the requester (`callerEmail`) |
| `Taker` | text | who they say is taking it, as typed (a name). Never matched or shown to operators |
| `TakerEmail` | text | set by the scheduler when the shift moves |
| `Message` | multi-line text | optional note from the operator |
| `Status` | text | `open`, `done`, `declined` or `cancelled` |
| `RequestedAt` | text | `utcNow()` |
| `HoursBefore` | number | hours from `RequestedAt` to the shift's start, one decimal |
| `ResolvedBy`, `ResolvedAt` | text | who closed it, when |
| `NewShiftID` | text | the taker's new shift when `done` |
| `Note` | multi-line text | the scheduler's note; required when declined (the operator sees it) |

### `Lotus_GeoAcks`: location notice acknowledgments (append only, 2026-12-03)

Legal sign-off (Judy Huang, 2026-12-03, "Option 2"): operators acknowledge the location-at-clock-in notice in the app before their first clock-in on a phone, and once more when the notice version changes. Every acknowledgment is a row; rows are never edited or deleted, so this is the record Legal asks for. **New list. Not live until `geoClockIn` is turned on** (it stays off until the agency notice period has passed). **No location data in this list, ever:** `SiteId` is the operator's home lab, not where they were.

| Column | Type | Example |
|---|---|---|
| `Title` | text | `G-` + `guid()`. The acknowledgment id |
| `OperatorID`, `Email`, `Name` | text | the caller (`callerEmail` and their `Lotus_Users` row), never from the body |
| `NoticeVersion` | text | `v1` or `v2` (the app sends `v2`) |
| `Choice` | text | `accepted` ("I understand") or `declined` ("I'd rather clock in another way") |
| `AcknowledgedAt` | text | `utcNow()`, ISO UTC. The flow's time, never the device's |
| `SiteId` | text | `RED` or `MTV` (the caller's `HomeLocation`; the body's `site` only if that's empty) |
| `SiteTimeZone` | text | IANA name from the body, e.g. `America/Los_Angeles` |
| `Device` | text | `phone` |
| `Test` | yes/no | as for `Lotus_Notices` |

Admins export it for Legal from **Reports → Location notice → Download acknowledgments** (CSV columns: `ack_id, operator_id, operator_name, operator_email, notice_version, choice, acknowledged_at_utc, site_id, site_time_zone, acknowledged_at_site_local, device`; the site-local time is worked out from `SiteTimeZone`).

### `Lotus_Approvals`: approvals for each operator and day (append only)

| Column | Type | Example |
|---|---|---|
| `Title` | text | `guid()` |
| `DayKey` | text | `avery.lin@centific.com\|2026-11-03` |
| `OperatorID` | text | `OP-0007` |
| `Email` | text | `avery.lin@centific.com` |
| `Date` | text | `2026-11-03` |
| `Status` | text | `approved` or `reopened` |
| `Hours` | number | approved hours, 2 decimals |
| `ComputedHours` | number | what the app suggested |
| `Note` | multi-line text | required when `Hours` differs from `ComputedHours`, or when reopening |
| `Final` | yes/no | set when monthly reporting locks the month |
| `By` | text | `callerEmail` |
| `RecordedAt` | text | `utcNow()`; returned as `at` |

The latest row per `DayKey` is the current state.

### `Lotus_Audit` (append only)

| Column | Type | Example |
|---|---|---|
| `Title` | text | `guid()` |
| `RecordedAt` | text | `utcNow()`; returned as `at` |
| `By` | text | `callerEmail` |
| `Action` | text | `punch`, `shift_upsert`, `shift_delete`, `users_upsert`, `resolve_flag`, `approve_day`, `reopen_day`, `client`, `email_send`, `template_save`, `correction_request`, `correction_resolve`, `strike_add`, `strike_void`, `schedule_sync`, `user_delete` |
| `Target` | text | the row key it touched |
| `Before` | multi-line text | JSON of the row before, or empty |
| `After` | multi-line text | JSON of the row after |

### `Lotus_ClientHours`

| Column | Type | Example |
|---|---|---|
| `Title` | text | week's Monday `2026-11-02` |
| `SuccessfulHours` | number | `61.5` |
| `Updated` | text | ISO UTC |

### `Lotus_Notices`: every schedule email sent (append only)

One row per email the app sends from the Schedule tab. The app compares `Snapshot` with the current shifts to show who is "not sent", "changed since" or "up to date".

| Column | Type | Example |
|---|---|---|
| `Title` | text | `N-` + `guid()` |
| `Email` | text | recipient operator, lower case |
| `OperatorId` | text | `OP-0007` |
| `WeekStart` | text | the week's Monday, `2026-11-09` |
| `Kind` | text | `operator-schedule`, `operator-schedule-update` or `operator-welcome` |
| `Subject` | text | the subject sent |
| `SentAt` | text | `utcNow()` |
| `By` | text | `callerEmail` |
| `Test` | yes/no | Yes when it went to the alias only (test mode) |
| `Snapshot` | multi-line text | JSON array of the shifts listed: `[{ "id", "date", "start", "end", "station", "location", "template" }]` |

### `Lotus_Templates`: the email templates

One row per template, edited on the app's Emails page. Missing rows mean the app's built-in default.

| Column | Type | Example |
|---|---|---|
| `Title` | text | `operator-schedule`, `operator-schedule-update`, `operator-welcome`, `operator-reset`, `approver-weekly` |
| `Subject` | text | `Lotus timesheets for {reviewWeek} are ready to approve` |
| `Html` | multi-line text (plain, not rich) | the editable body, with field chips |
| `Ready` | multi-line text (plain, not rich) | the whole email (header, body, footer) with `{{field}}` tokens; the Monday flow uses this |
| `Original` | yes/no | Yes after "Reset to original" |
| `UpdatedAt` | text | `utcNow()` |
| `UpdatedBy` | text | `callerEmail` |

### `Lotus_Settings`

One row, `Title` = `main`, with `EmailTestMode` (yes/no, **default Yes**), `SendFrom` (text: the mailbox every Lotus email is sent from, below) `RobotNames` (multiple lines of text: a JSON object of robot names, like `{"Robot 3":"franka-thor-02"}`, set by admins in Settings → Robots; empty = `{}`) `ScheduleSync` (multiple lines of text: the last Master List sync's summary, written by §6a; empty = never ran) `GeoClockIn` (yes/no, **default No**: location at clock-in, switched by an admin in Settings, 2026-12-08; keep No on the live site until Legal's agency notice period has passed) and `MasterListUrl` (single line of text: the SharePoint link to the Master List workbook, pasted by an admin; **never** put it in the repo, a flow name, a run log or an email). While it is Yes, every email from every Lotus flow goes to `project_lotus@centific.com` only, with the intended recipient at the top of the body. The scheduling team switches it off once they have checked a few days of test emails and turned off their manual Outlook emails.

## 2. Flow: **Lotus Auth**

Trigger *When an HTTP request is received*, POST, **Anyone**. Body (parse with `json(triggerBody())`): `{ "schemaVersion": 1, "op": "...", ...fields }`. **Switch on `op`.** Replies are JSON; errors are `{"ok": false, "message": "<sentence a person can read>"}` with the status shown. This flow writes a `Lotus_Audit` row (`Action` = `auth_<op>`) for every op except `salt`, without hashes, salts or tokens.

Usernames: compare lower-cased and trimmed. `username` may also be an email, so "find the user" means the `Lotus_Users` row where `toLower(Username)` = it, **or** `Title` = it.

Make the token with `concat(replace(guid(),'-',''), replace(guid(),'-',''))` (64 hex characters).

| `op` | Body | Who | What it does |
|---|---|---|---|
| `salt` | `{ "username" }` | anyone | Find the user. If found, `Active` = Yes and `PasswordSalt` isn't empty, respond 200 `{ "salt": PasswordSalt }`. Otherwise respond 200 `{ "salt": "THf0dXNVbmtub3duU2FsdA==" }` (a fixed fake one), so the reply never shows who has an account |
| `signin` | `{ "username", "hash" }` | anyone | Find the user. If missing, `Active` = No, no `PasswordHash`, or `LockedUntil` is after now: 401 `Username or password is wrong, or the account is locked.` If `hash` ≠ `PasswordHash`: add 1 to `FailedCount`; at 5, set `LockedUntil` = now + 15 minutes and `FailedCount` = 0; respond the same 401. If `MustChangePassword` = Yes and `TempExpires` is before now, respond 401 `This temp password has expired. Ask your admin for a new one.` (only after the hash matched, so it never tells a stranger anything). Otherwise, if the row's `Token` is set and `TokenExpires` is still after now, **keep that `Token`** (so signing in on a second device or browser doesn't sign out the first); if not, make a new one. Set `TokenExpires` = now + 12 hours, `FailedCount` = 0, `LockedUntil` empty, `LastSignIn` = now, and respond 200 `{ "ok": true, "token", "expiresAt", "user": USER }` |
| `change-password` | `{ "token", "currentHash", "newSalt", "newHash" }` | signed in (allowed while `MustChangePassword` = Yes) | Token check. If `currentHash` ≠ `PasswordHash`: 401 `Your current password is wrong.` Else set `PasswordSalt` = `newSalt`, `PasswordHash` = `newHash`, `MustChangePassword` = No, `TempExpires`, `ResetHash` and `ResetExpires` empty. 200 `{ "ok": true, "user": USER }` |
| `signout` | `{ "token" }` | anyone | Clear `Token` and `TokenExpires` on the row with that token, if any (this signs that person out on every device). Always 200 `{ "ok": true }`. The lab laptop's automatic sign-out after each clock-in doesn't call it |
| `user.list` | `{ "token" }` | `admin` | 200 `{ "ok": true, "users": [ USER + { "active", "lastSignIn", "lockedUntil" } ] }`, every row that has a `Username` |
| `user.create` | `{ "token", "user": { "username", "email", "name", "roles": [], "operatorId"? }, "salt", "hash" }` | `admin` | `username` not empty, no spaces; `email` valid; at least one known role, else 400. If another row already has that `Username`: 409 `That username is taken.` If a row with that email exists **and has a `PasswordHash`**: 409 `That person already has a sign-in.` If the row exists without one (e.g. imported from the roster), update it; otherwise create it (a new operator gets the next `OP-` number, as in `users_upsert`). Set `Username`, `Name`, `Roles` (joined with `;`), `PasswordSalt` = `salt`, `PasswordHash` = `hash`, `MustChangePassword` = Yes, `TempExpires` = now + 7 days, `Active` = Yes, `FailedCount` = 0. 200 `{ "ok": true }` |
| `user.update` | `{ "token", "username", "changes": { "name"?, "username"?, "roles"?, "active"? } }` | `admin` | Find the user, else 404. An admin can't change their own `roles` or `active` (400 `You can’t change your own roles or turn off your own sign-in.`). A new `username` must be free (409). `roles` needs at least one known role. `active` = false also clears `Token`. 200 `{ "ok": true }` |
| `user.reset` | `{ "token", "username", "salt", "hash" }` | `admin` | Find the user, else 404. Set the new salt and hash, `MustChangePassword` = Yes, `TempExpires` = now + 7 days, `FailedCount` = 0, clear `LockedUntil`, `Token`, `ResetHash` and `ResetExpires`. 200 `{ "ok": true }` |
| `user.reset_link` | `{ "token", "username", "codeHash" }` | `admin` | Starts a password reset by email. Find the user; if missing or `Active` = No: 404 `No active sign-in with that username.` `codeHash` must be 64 lower-case hex characters, else 400. Set `ResetHash` = `codeHash`, `ResetExpires` = now + 24 hours. **Don't** touch the password, `MustChangePassword` or `Token`: their current password keeps working until they use the link. 200 `{ "ok": true, "expiresAt": ResetExpires }`. The app then sends the email itself with `email_send` (kind `password-reset`, below) |
| `reset` | `{ "username", "codeHash", "newSalt", "newHash" }` | anyone with the link | Find the user. If missing, `Active` = No, `ResetHash` empty, `ResetExpires` before now, or `LockedUntil` after now: 400 `This reset link has expired or was already used. Ask your Lotus admin for a new one.` If `codeHash` ≠ `ResetHash`: count it like a wrong password (`FailedCount` + 1; at 5, `LockedUntil` = now + 15 minutes, `FailedCount` = 0) and respond the same 400. Else set `PasswordSalt` = `newSalt`, `PasswordHash` = `newHash`, `MustChangePassword` = No, and clear `TempExpires`, `ResetHash`, `ResetExpires`, `FailedCount` (0), `LockedUntil`, `Token` and `TokenExpires` (signs them out everywhere). 200 `{ "ok": true }`. The app then signs them in with `salt` + `signin` as usual. Turn on **Secure inputs** for the trigger if not already on |
| `bootstrap` | `{ "user": { "username", "email", "name" }, "salt", "hash" }` | anyone, **only while no active row has `admin` in `Roles`** | Otherwise 403 `Lotus already has an admin.` Create the row with `Roles` = `admin;scheduler;approver;reporting`, `MustChangePassword` = No, `Active` = Yes. 200 `{ "ok": true }` |
| anything else | | | 400 `Unknown request.` |

USER is `{ "username", "email", "name", "roles": ["scheduler","approver"], "operatorId", "mustChangePassword": false }`. Never return `PasswordSalt` (except from `salt`), `PasswordHash`, `ResetHash` or another person's `Token`.

The app opens the first-run screen at `<app URL>?setup=1`. Once an admin exists, `bootstrap` always refuses.

## 3. Flow: **Lotus Read**

Trigger *When an HTTP request is received*, POST, **Anyone**. Body: `{ "action": "all", "from": "yyyy-MM-dd", "token": "…" }`. `from` defaults to 60 days ago.

1. The token check above gives `callerEmail` and the caller's row. Compose `roles` = `split(Roles, ';')`.
2. Get items from `Lotus_Shifts` with `Date ge '<from>'`, `Lotus_Punches` with `Date ge '<from>'`, `Lotus_FlagResolutions`, `Lotus_Approvals` with `Date ge '<from>'`, `Lotus_Corrections` with `Date ge '<from>'`, `Lotus_Swaps` with `Date ge '<from>'`, all of `Lotus_GeoAcks` (`geoAcks`, same shape as `geo_ack` returns), all of `Lotus_Strikes` (the history is short and the 30-day count needs older rows), and `Lotus_ClientHours`. Get `Lotus_Users`, `Lotus_Notices` with `WeekStart ge '<from>'` and `Lotus_Templates` too, but only for staff. Read `EmailTestMode`, `RobotNames`, `GeoClockIn` and `ScheduleSync` from `Lotus_Settings`, and return `geoClockIn` = `GeoClockIn` (true/false; empty = false) to everyone, operators included (their app asks for the location notice when it turns on), and `robotNames` = `json(coalesce(RobotNames, '{}'))` to everyone, operators included (names aren't private). Return `scheduleSync` = `json(ScheduleSync)` **to staff only** (it lists operator names); operators and an empty cell get `null`. Return `masterListUrl` = `MasterListUrl` **to staff only** (operators get `""`). The app keeps only the link's document id and file name and drops everything else, such as the sharer's email in `ovuser`. The repo is public, so the link lives only in this column and is never built into the site. Each `schedule` row carries `source` and `sheetKey` too.
3. **If the caller has only the `operator` role**, keep only rows whose `Email` = `callerEmail` in shifts, punches, approvals, corrections, swaps, geoAcks, strikes and resolutions (resolution keys start with the email). Return `operators` as just their own user row, and `client`, `notices` and `templates` as `[]`. Operators must never receive anyone else's rows.
   - **The one exception is partners' names** (user decision, 2026-11-05). Before filtering, for each of the caller's shifts, find its partners among the other `Lotus_Shifts` rows of the same `Date` with a different `Email`, leaving out any row that another row's `Replaces` points to:
     - if either shift has a `Pair`, partners are the rows with the **same non-empty `Pair`** (robot and times don't matter);
     - if neither has one, partners are rows with the same `Location` and the same non-empty `Robot` whose time overlaps the caller's by **more than 60 minutes** (so the half-hour handover between shifts doesn't count; an end at or before the start runs past midnight).

     Return them as `partners`: `[{ "shiftId": "<the caller's shift id>", "name": "<the partner's Name>" }]`. Send only these two fields: never the partner's email, operator ID, times, punches or hours. Staff callers get `partners: []` (they already have the whole schedule).
   - **Open spots, for operators only** (user rule, 2026-11-05: if A doesn't show, C can pair with B). List today's shifts (site-local) at the caller's `HomeLocation` where: the booked operator has no `IN` punch **for that shift** (its `ShiftID`; an operator on a back-to-back double who worked the first shift and skipped the second leaves the second open, 2026-11-13); now is past the shift's start plus the lab's grace (10 minutes) and more than 30 minutes before its end; no other row `Replaces` it; and it isn't the caller's. Skip the list entirely if the caller already clocked in today, or already has two shifts today (no third shift, 2026-11-23). Return `openSpots`: `[{ "shiftId", "location", "station", "start", "end", "template", "date" }]`. **No names, emails or operator IDs**: the caller only learns their partner's name after taking the spot. Staff get `openSpots: []`.
4. Response 200 (field names are lower camel case, exactly):

```json
{
  "me": { "email": "", "name": "", "operatorId": "", "roles": ["operator"], "location": "RED" },
  "operators": [{ "id": "OP-0007", "email": "", "name": "", "location": "RED", "roles": ["operator"], "cohort": "", "completedSessions": 4, "completedAsOf": "", "training": "", "active": true }],
  "schedule": [{ "id": "S-…", "date": "", "operatorId": "", "email": "", "name": "", "location": "RED", "station": "Robot 1", "template": "RED-AM", "start": "07:00", "end": "12:30", "note": "", "pair": "P-…", "replaces": "" }],
  "partners": [{ "shiftId": "S-…", "name": "Avery Lin" }],
  "openSpots": [{ "shiftId": "S-…", "location": "RED", "station": "", "start": "17:00", "end": "23:00", "template": "RED-NIGHT", "date": "2026-11-05" }],
  "punches": [{ "id": "", "ts": "", "operatorId": "", "email": "", "name": "", "type": "in", "location": "RED", "station": "Robot 1", "shiftId": "", "grace": 0, "source": "laptop", "flag": "", "note": "" }],
  "resolutions": [{ "key": "", "outcome": "accept", "reason": "", "endTime": "", "by": "", "at": "" }],
  "approvals": [{ "email": "", "operatorId": "", "date": "", "status": "approved", "hours": 5.5, "computed": 5.5, "note": "", "final": false, "by": "", "at": "" }],
  "corrections": [{ "id": "C-…", "email": "", "name": "", "operatorId": "", "date": "", "shiftId": "", "missed": "both", "message": "", "source": "app", "requestedAt": "", "status": "open", "partnerConfirmed": false, "timeIn": "", "timeOut": "", "note": "", "counts": true, "noCountReason": "", "resolvedBy": "", "resolvedAt": "" }],
  "swaps": [{ "id": "W-…", "shiftId": "", "date": "", "start": "", "end": "", "location": "RED", "email": "", "name": "", "operatorId": "", "taker": "", "takerEmail": "", "message": "", "status": "open", "requestedAt": "", "hoursBefore": 52.5, "resolvedBy": "", "resolvedAt": "", "newShiftId": "", "note": "" }],
  "strikes": [{ "id": "K-…", "email": "", "name": "", "operatorId": "", "date": "", "reason": "missed_in", "ref": "", "at": "", "by": "", "voided": false, "voidReason": "", "voidedBy": "", "voidedAt": "" }],
  "client": [{ "week": "2026-11-02", "hours": 61.5 }],
  "notices": [{ "id": "N-…", "email": "", "operatorId": "", "weekStart": "2026-11-09", "kind": "operator-schedule", "subject": "", "sentAt": "", "by": "", "test": true, "snapshot": [] }],
  "templates": [{ "id": "operator-schedule", "subject": "", "html": "", "original": false, "updatedAt": "", "updatedBy": "" }],
  "emailTestMode": true
}
```

`snapshot` is `json(Snapshot)`. Leave `Ready` out of `templates`; the app doesn't need it.

`type` is `toLower(InOut)`. `flag` is `auto` when `Flag` is `Auto clock-out`, `early` when it is `Left early`, `provisional` when it is `Provisional`, else empty. (The app also reads the raw `Flag` text, so either form works.) Return `template` = `Template` and `until` = `PlannedEnd` on every punch (empty unless provisional).

## 4. Flow: **Lotus Write**

Trigger as above (**Anyone**). Body: `{ "action": "...", "token": "…", ...fields }`. Run the token check first, then **Switch on `action`**. Each case checks its role: the wrong role gets **403** `{"error":"Your role can't do that"}`. Each case writes its `Lotus_Audit` row before responding.

### `punch`: role `operator`

Body: `{ "type": "in" | "out", "shiftId": "", "location": "", "station": "", "device": "laptop" | "phone", "flag": "", "note": "", "deviceTs": "", "provisional": false, "template": "", "until": "", "geo": "", "geoSite": "" }`. `provisional`, `template` and `until` are only for a provisional clock-in (below).

**Location (`geo`, `geoSite`), Legal sign-off 2026-12-03, only while `Lotus_Settings.GeoClockIn` is Yes.** The phone checks itself against the lab's geofence at the tap and sends only the result: `pass`, `fail`, `unavailable` (the phone couldn't say) or `not_shared` (the operator chose another way on the notice). Save `geo` to `Geo` only if it is one of those four, otherwise save empty; save `geoSite` to `GeoSite`. **Never accept or save a position:** the app never sends one, and if a body ever carries `lat`, `lon`, `latitude`, `longitude`, `coords`, `position` or `accuracy`, drop them without saving. A result other than `pass` never refuses the punch: the app shows a "Location not confirmed" flag in Review for the manager. Saying no on the notice never refuses a punch either: the punch comes with `geo` = `not_shared` and the app shows "Clocked in · location off" to admins, who follow up offline (David, 2026-12-08). Turn on **Secure inputs** on this flow's trigger, so run history doesn't keep the caller's IP address in its headers. `Read` returns `geo` and `geoSite` on each punch.

**Clock-in (`type` = `in`):**
1. With a `shiftId`, get that shift. It must exist, and its `Email` must equal `callerEmail`, else 404.
2. Compute the shift's start and end as site-local times on `Date`. An end at or before the start runs past midnight.
3. Get the grace window: 10 minutes. Keep it in one Compose named `graceMinutes` so it can be changed.
4. If now is earlier than start minus grace, return **409** `{"error":"Clock-in opens at <h:mm AM/PM>", "code":"early", "opensAt":"<ISO>"}`. If now is after the end, return **409** `{"error":"That shift has ended", "code":"over"}`.
5. `GraceMinutes` = whole minutes from now to the start when now is before the start, else 0.
6. **Without a `shiftId`, refuse it unless `provisional` is true** (user rule, 2026-11-06: operators can only clock in to a shift booked for them). Return **403** `{"error":"You have no shift to clock into.","code":"no_shift"}` and add no row. An operator covering a no-show uses `fill_in` first, which books the shift. `location` and `station` must still be set.
   - **Provisional clock-in** (Spencer Woods, John Uraya and David, 2026-11-23): an operator who is not on the schedule (a last-minute swap, a schedule slip-up, covering someone) can still clock in, for review. With `provisional` = true and no `shiftId`:
       - `note` (their reason) must not be empty, else **400** `{"error":"Say why you're clocking in without a shift.","code":"reason"}`.
       - If the caller has a shift booked today whose clock-in window is open now (start minus grace to end) and no `IN` for it yet, return **409** `{"error":"You have a shift to clock into now. Use Clock in.","code":"has_shift"}`: they clock into that shift instead.
       - **No third shift** (below): count the caller's shifts today (site-local `Date`): their `Lotus_Shifts` rows that no other row `Replaces` and that they clocked into or that haven't ended yet, plus their `IN` rows today with `Flag` = `Provisional`. Two or more: **409** `{"error":"You already have two shifts today. A third shift in one day isn't allowed.","code":"third_shift"}`.
       - The home-lab rule and the "already clocked in" rule (step 7) apply as usual.
       - Save the `IN` with `ShiftID` empty, `GraceMinutes` 0, `Flag` = `Provisional`, `Note` = the reason, `Template` = `template` and `PlannedEnd` = `until` when `until` parses as a time between now and 12 hours from now (else leave `PlannedEnd` empty). `Timestamp` is still `utcNow()`; never take a clock-in time from the body.
       - Email the approvers (the `Lotus_Users` rows with `approver` in `Roles`, test mode rules apply) **after** responding: subject `Provisional clock-in: <Name>`, body: name, lab, robot, site-local time, the lab shift (`Template`), the reason, and the line "Not on the schedule. It counts only once an approver accepts it in Review."
       - Nothing else changes downstream: the clock-out is a normal `out`. The app turns the day into a review item (flag **Provisional clock-in**); the approver accepts it (the time counts) or declines it (it doesn't) with `resolve_flag`, as with any other flag. Raw time is never approved hours.
   - **No third shift on a booked shift either** (2026-11-23): with a `shiftId`, if the caller already has `IN` rows today for two *other* shifts (different `ShiftID`s, or provisional `IN`s), return **409** `{"error":"You already have two shifts today. A third shift in one day isn't allowed.","code":"third_shift"}`.
   - A shift with an empty `Robot`: the app asks the operator which robot at clock-in and sends it as `station`. Save it on the punch (`Robot`), so hours worked still merge per robot. `station` must be one of the lab's robots.
   - **Home lab only** (user rule, 2026-11-05: the labs are far apart, so nobody works at both). If the caller's `Lotus_Users` row has a `HomeLocation`, the punch's `location` must equal it, else **403** `{"error":"You can only clock in at <lab name>.","code":"lab"}`. This applies with or without a `shiftId`.
7. If the caller already has an `IN` from the last 18 hours with no `OUT` after it (not only today: a night shift runs past midnight), return **409** `{"error":"You're already clocked in", "code":"open", "punch": { …that open IN row, same shape as a Read punch… }}`. Always send `code` and `punch`: the app then shows the person as clocked in, with the real time, so they can clock out (2026-11-17: an operator's page was behind and kept offering Clock in, and every tap answered this 409).

**Back-to-back doubles** (Kate Young and David, 2026-11-13): an approved double is two shifts, and each is clocked on its own so billing stays itemized by shift. The app's **Switch to your next shift** sends a normal `out` and then a normal `in` with the next shift's `shiftId`, one after the other, so no flow change is needed: the `out` closes the first shift, then the `in` passes the checks above (the next shift's window is open and nothing is open any more). The flows must not merge the two shifts, and Auto clock-out (§7) still closes a first shift the operator forgot to switch out of.

**Clock-out (`type` = `out`):** must follow an open `IN` from the caller, made in the last 18 hours **whatever the date** (2026-11-17: an evening clock-in must still be closable after midnight; never filter the open IN to today's date), else 409 `{"error":"You're not clocked in","code":"not_in"}`. Copy that IN's `ShiftID`, `Location` and `Robot`. A clock-out after the scheduled end is accepted. The app flags the extra time for review, so the flow doesn't. If `flag` = `early`, set `Flag` = `Left early` and `note` must not be empty.

Then add the `Lotus_Punches` row. Save `note` in `Note` on **any** punch when it isn't empty (first 500 characters), not only on early clock-outs and provisional clock-ins: when a phone's earlier try never reached Lotus, the app's next clock-in carries a note like "First tried to clock in at 7:58 AM (phone time); that try didn't reach Lotus." for the approvers (2026-11-30). A late clock-in can also carry the operator's optional reason (up to 300 characters), which the app shows on the Late arrival flag. The note is text for review only; `Timestamp` stays `utcNow()`. Read returns it as `note`. Respond `{ "ok": true, "punch": { …same shape as in Read… } }`.

If `Flag` = `Left early`, send an email from the shared mailbox (the email step below) to the approvers. These are the `Lotus_Users` rows with `approver` in `Roles`. Subject `Early clock-out: <Name>`. Body: name, location, robot, site-local time, scheduled end, and the reason.

### `shift_upsert`: role `scheduler`

Body: `{ "shifts": [ { "id"?: "", "date", "operatorId", "email", "name", "location", "station", "template", "start", "end", "note", "source", "pair", "replaces" } ] }`. Up to 200 per call. `station` may be empty (any robot). Save `pair` and `replaces` as sent. When the scheduler pairs someone with a shift that has no `Pair` yet, or replaces a no-show, the app sends the partners' rows again in the same call with the new `Pair`, so save them all.

For each shift: check that `date` is `yyyy-MM-dd`, `start` and `end` are `HH:mm`, and `email` is in `Lotus_Users`. **Home lab only:** if that user's row has a `HomeLocation`, the shift's `location` must equal it, else 400 `{"error":"<name> works at <lab name> only."}` and nothing in the call is saved. With an `id`, update that row. Without one, create it with `Title` = `S-` + `guid()`. Save `source` and `sheetKey` as sent; when either is empty, keep what the row already has (a new row gets `Source` = `app`). The app sends both back unchanged when it re-saves a row (for example to give it a pair), so a pairing never turns a sheet shift into a hand-made one. Respond `{ "ok": true, "shifts": [ …saved shifts, same shape as Read… ] }`. The app has already shown the scheduler any warnings (37 hrs, conflicts, pairing), so don't block on those. **One exception, a hard block (2026-11-23): no third shift.** For each new shift (no `id`), count the operator's rows that `Date` that no other row `Replaces` (plus earlier shifts for them in the same call). Two or more: 400 `{"error":"<name> already has 2 shifts that day. Doubles are fine, but a third shift in one day isn't allowed.","code":"third_shift"}` and nothing in the call is saved. The app checks this first (`thirdShiftProblem` in `rules.js`), so this only catches a stale page.

### `shift_delete`: role `scheduler`

Body `{ "id": "S-…" }`. Delete it, and return `{ "ok": true }` even if it was already gone. **Master List rows:** if the row had a `SheetKey` and its `Date` is today or later (site-local), first add a `Lotus_SheetSkips` row (`Title` = that `SheetKey`, unless one exists), so the daily sync doesn't book it again. (This lives in the Delete Shift flow when the split flows are on.)

### `fill_in`: role `operator`

An operator takes an open spot (someone didn't show). Body `{ "shiftId": "S-…" }`: the no-show's shift, from `openSpots`.

1. Get that shift. Check again everything that makes it an open spot (see Read): same lab as the caller's `HomeLocation`, no `IN` from its operator for that shift, past start plus grace and more than 30 minutes before the end, not already replaced, not the caller's. The caller must not be clocked in, and must have no other shift overlapping the rest of this one. Else **409** `{"error":"That spot is already filled, or the shift is nearly over.","code":"taken"}`. If the caller already has two shifts that `Date` (rows no other row `Replaces`), **409** `{"error":"You already have two shifts today. A third shift in one day isn't allowed.","code":"third_shift"}` (2026-11-23).
2. If the shift has no `Pair`, make one (`P-` + 8 characters of `guid()`), and set it on that shift **and on its current partners** (found as in Read's partners rule), so the pair survives the swap.
3. Create the caller's shift: same `Date`, `Location`, `Robot`, `Template` and `End`; `Start` = now, site-local, rounded down to 5 minutes; `Pair` = that pair; `Replaces` = the no-show's `Title`; `Note` = `Filled in for a no-show`; `Source` = `fill_in`.
4. Audit row, then respond `{ "ok": true, "shift": { …same shape as Read… } }`. The app then sends a normal `punch` `in` with the new `shiftId` (asking the operator for a robot if `station` is empty).
5. Optional but useful: email the approvers `Covered no-show: <caller> for <no-show> · <lab> <shift>` (test mode rules apply).

### `users_upsert`: role `scheduler`

Body `{ "users": [ { "id"?: "OP-…", "email", "name", "location", "cohort", "completedSessions", "completedAsOf", "training", "experience"?: "experienced" | "new" | "", "laptopOnly"?: true | false, "roles"?: ["operator"], "active"?: true } ] }`. Up to 500 per call, used by the Active Roster 2 import and when an admin marks an operator Experienced or New.

- Match users by email.
- **Names:** keep the name as sent (or, if no name is sent, the name on record). Add ` 2`, ` 3`… only when another **active** row with a **different** email already has that exact name (compared lower-cased and trimmed). Check before numbering, never after: Power Automate's *Do until* always runs its body once, so wrap it in a condition or it numbers every name. A user whose own name is unchanged is never renumbered.
- Change only the fields present in the body. The roster import never sends `experience`, so an admin's mark survives re-imports.
- A new operator without an `id` gets the next free `OP-0000` number. Find the highest existing number and add one, so numbers are never reused.
- Ignore `roles`, `username` and every password and token column: roles and sign-ins are changed only through the Auth flow's `user.*` ops, by an admin. A new row gets `Roles` = `operator` and no password (so it can't sign in until an admin gives it one).

Respond `{ "ok": true, "users": [ … ] }`.

### Flow: **Lotus Delete User** (`user_delete`): role `admin`

User rule, 2026-11-13: operators added from the Master List with a typo in their email got a Lotus row (and sometimes a sign-in) for an address that doesn't exist. Admins delete those from Roster → Edit. **Its own one-job flow** (Write is near the 500-step limit): same trigger (**Anyone**), same `text/plain` body and token check as Write, URL in the Actions secret **`LOTUS_DELETE_USER_URL`**. Until that secret is set, the app shows the Delete button greyed out with "needs the Lotus Delete User flow"; don't add `user_delete` to Write.

Body `{ "action": "user_delete", "token", "email", "reason" }`.

1. Token check, then the caller's roles must include `admin`, else **403** `Only admins can delete people.`
2. `reason` must not be empty (400 `Add a reason.`). `email` is trimmed and lower-cased. It must not be `callerEmail` (400 `You can't delete yourself.`).
3. Get the `Lotus_Users` row with `Title` = `email` (active or not). None: **404** `That person isn't in Lotus.`
4. **Only someone with no records.** One `$top=1` *Get items* each on `Lotus_Punches`, `Lotus_Approvals`, `Lotus_Corrections` and `Lotus_Strikes` filtered on `Email` = `email` (any date). If any finds a row: **409** `{"error":"They already have records. Set them Inactive instead.","code":"has_records"}` and change nothing. (Inactive keeps their history and turns off their sign-in; that's the answer for anyone who has ever worked.)
5. Delete their `Lotus_Shifts` rows (any date; with no punches, none were worked) their `Lotus_FlagResolutions` rows (`Title` starts with `<email>|`) and their `Lotus_Notices` rows (`Email` = `email`: the welcome and schedule emails sent to the wrong address, so they don't stay in the sent list under a person who no longer exists). Don't add `Lotus_SheetSkips` rows: the Master List sync never books someone who isn't in `Lotus_Users`, so a deleted address can't come back that way.
6. One `Lotus_Audit` row: `Action` = `user_delete`, `Target` = the row's `OperatorID` (or the email if none), `Before` = the row's name, email, operator ID, roles, home lab and `Active` (**never** the password, salt, hash, token or reset columns), `After` = `{ "reason", "removedShifts": n, "removedNotices": m }`.
7. Delete the `Lotus_Users` row last. That also ends any sign-in it had.
8. Respond `{ "ok": true, "removedShifts": n, "removedNotices": m }`. A second call for the same email answers 404, which the app shows as an error; it never retries a delete on its own.

### `resolve_flag`: role `approver` or `admin`

Body `{ "key", "outcome": "accept" | "decline" | "noted", "reason", "endTime"? }`. `reason` must not be empty (400). **A non-empty `endTime` needs `admin`** (403 `Only admins can change hours.`): approvers can accept the suggested end (the scheduled end) or decline. Upsert the `Lotus_FlagResolutions` row by `Title` = `key`.

**Forgotten clock-outs count when confirmed** (David, 2026-12-21; until then only `no_clockout` counted, on any first decision, so an Auto clock-out never did). If the key's third part is `no_clockout` **or `auto_clockout`**, `outcome` is `accept`, and no `Lotus_Strikes` row with `Ref` = `key` and `Voided` ≠ Yes exists yet, add a `Lotus_Strikes` row (`Reason` = `missed_out`, `Ref` = `key`, `Email` and `Date` from the key, the one-per-day rule above) and a `strike_add` audit row, then send the strike email (below) only if the row takes the operator to Strike 3; set `Emailed` to match. `decline` (the app's **Don't count** on a No clock-out, **Not a miss** on an Auto clock-out: an outage or a scheduling mistake) and `noted` never add a row. Changing a decision later never removes a row: an admin cancels it with `strike_void`. For `auto_clockout` the outcome changes nothing about hours (the OUT the flow wrote stands); `accept` on it needs no `endTime`. Respond `{ "ok": true, "resolution": { … } }`.

### `approve_day` and `reopen_day`: role `approver` or `admin`

Body `{ "email", "operatorId", "date", "hours", "computed", "note" }`.
- `approve_day`: `note` is required when `hours` ≠ `computed`. **`hours` ≠ `computed` (more than 0.005 apart) needs `admin`**: anyone else gets 403 `Only admins can change hours.`
- `reopen_day`: `note` is required.
- If the latest row for that `DayKey` has `Final` = Yes, refuse with 409 `{"error":"That month is final","code":"final"}`.

Add a `Lotus_Approvals` row with `Status` `approved` or `reopened`. Respond `{ "ok": true, "approval": { … } }`.

### Flow: **Lotus Corrections** (`correction_request`, `correction_resolve`, `strike_void`)

These three actions live in their own flow, **Lotus Corrections**, because Lotus Write is near Power Automate's 500-step limit (decided 2026-11-10). Same trigger as Write (**Anyone**), same body shape `{ "action", "token", ...fields }`, the same token check first, the same 403 for the wrong role, and a `Lotus_Audit` row per write. Its URL goes in the Actions secret **`LOTUS_CORRECTIONS_URL`**; the app sends these three actions there (and to Write while that secret is unset). Write keeps the `resolve_flag` strike and the admin-only checks; the strike email both flows send is described below.

### `correction_request`: role `operator`, or `admin` for an emailed request

Body `{ "shiftId", "missed": "in" | "out" | "both", "message", "source"?: "email", "email"?, "requestedAt"? }`.
- `message` must not be empty (400 `Say what happened.`), `missed` must be one of the three.
- Find the `Lotus_Shifts` row (404 if missing). **An operator** can only ask about their own shift (`Email` = `callerEmail`, else 403 `That shift isn’t yours.`), and only once it has started. `source`, `email` and `requestedAt` are ignored for them: `Source` = `app`, `RequestedAt` = `utcNow()`.
- **An admin** logging an email sends `source` = `email`, the operator's `email` (must match the shift) and `requestedAt` (when the email arrived; not after now).
- If a row for that `ShiftID` exists with `Status` ≠ `declined`: 409 `There’s already a request for that shift.`
- Add the `Lotus_Corrections` row (`Status` = `open`, names and IDs from the shift), then, for `app` requests, **send the request email** (respond first, send after): to every active `Lotus_Users` row with `admin` in `Roles`, CC the operator, subject `Missed clock-<in|out|in and out>: <Name>, <Date>`, body: name, operator ID, lab, robot, scheduled times, what they missed, their message, when it was sent, the partner names on that shift (as for Read's `partners`) and an **Open Review** link to `https://centific-dc.github.io/Onsite-Tracker/#/admin/review` (see *Links in emails*). `EmailTestMode` sends it to the alias as usual. Add a `Lotus_Notices` row (`Kind` = `correction-request`).
- Respond `{ "ok": true, "correction": { … } }`.

### `correction_resolve`: role `admin`

Body `{ "id", "status": "approved" | "declined", "timeIn"?, "timeOut"?, "partnerConfirmed", "note", "counts", "noCountReason"?, "notify" }`.
- The row must exist (404) and be `open` (409 `That request was already handled.`). `note` must not be empty (400).
- `approved`: `timeIn` and `timeOut` are required ISO times with `timeOut` after `timeIn` (400). `counts` = false needs `noCountReason` (400).
- Update the row (`Status`, times, `PartnerConfirmed`, `Note`, `Counts` = `status = approved and counts`, `NoCountReason`, `ResolvedBy`, `ResolvedAt`).
- If it was approved and counts, add `Lotus_Strikes` rows: one with `Reason` = `missed_in`, `missed_out` or `missed_both` (from `Missed`), and **a second with `late_report` when `RequestedAt` is more than 24 hours after the shift's end** (site-local `Date` + `End`). `Ref` = the correction's `Title`. One audit row each (`strike_add`).
- Email the operator the outcome (respond first, send after): approved with the new times, or declined with the note. **The strike email** (user rule, 2026-11-10): send it for each new row when `notify` is true, and **always when the row takes the operator to Strike 3** (a count of 4 or more, as below), whatever `notify` says. Set `Emailed` on each row to whether it went.
- Respond `{ "ok": true, "correction": { … }, "strikes": [ … ] }`.

**The strike email** (to the operator, from the shared mailbox, `EmailTestMode` as usual; a `Lotus_Notices` row with `Kind` = `strike`): subject `Lotus: <step> for a missed clock-<in|out>`. Body: the day and shift, the reason, the step reached (work it out as the app does: count that operator's non-voided rows in order, starting again from 1 after a gap of more than 30 days; 1 = Soft warning, 2 = Strike 1, 3 = Strike 2, 4 or more = Strike 3), what that step means (logged / noted / a talk with your lead / a talk with your PM and a review of your place on the project), and the date it clears if there are no more misses. Never mention anyone else's count.

### `strike_void`: role `admin`

Body `{ "id", "reason" }`. `reason` must not be empty (400). Set `Voided` = Yes, `VoidReason`, `VoidedBy` = `callerEmail`, `VoidedAt` = `utcNow()`. Never delete the row. Respond `{ "ok": true, "strike": { … } }`.

### Shift swaps on **Lotus Corrections** (`swap_request`, `swap_cancel`, `swap_resolve`), 2026-11-23

From the 2026-11-23 meeting (Spencer Woods, John Uraya, David): swaps are fine, last-minute ones are the problem, and Brian Leong warned that a swap button could make them easier. So **a swap must be asked for at least 24 hours before the shift starts**; later than that it is refused, and the operator talks to their lead (whoever covers can clock in without a shift for review, see `punch`). These live on the Corrections flow (Write is near its step limit); while `LOTUS_CORRECTIONS_URL` is unset the app sends them to Write.

**`swap_request`**, role `operator`. Body `{ "shiftId", "taker", "message" }`.
1. Get the shift. Its `Email` must be `callerEmail`, else 403.
2. `taker` must not be empty (400 `{"error":"Say who is taking the shift.","code":"taker"}`).
3. Compute the shift's start (site-local `Date` + `Start`, in UTC). If `utcNow()` is less than **24 hours** before it: **409** `{"error":"Swaps close 24 hours before the shift. Talk to your lead: whoever covers can clock in without a shift, and a manager reviews it.","code":"too_late"}`, no row.
4. An `open` `Lotus_Swaps` row for that `ShiftID`: **409** `{"error":"There's already a swap request for that shift.","code":"pending"}`.
5. Add the row (`Status` = `open`, copy `Date`, `Start`, `End`, `Location`, `Name`, `OperatorID`, `HoursBefore`). Audit row. Respond `{ "ok": true, "swap": { …same shape as Read… } }`.
6. After responding, email the schedulers (`Lotus_Users` with `scheduler` in `Roles`; test mode rules apply): subject `Swap request: <Name>, <ddd MMM d>`, body: the shift (lab, times), who is taking it (as typed), the note, and "Make the change or decline it on Schedule in Lotus."

**`swap_cancel`**, role `operator`. Body `{ "id" }`. Only the caller's own `open` row (else 409 `{"error":"That request is no longer open."}`). Set `Status` = `cancelled`, `ResolvedBy`, `ResolvedAt`. Respond `{ "ok": true, "swap": { … } }`.

**`swap_resolve`**, role `scheduler`. Body `{ "id", "status": "done" | "declined", "note", "takerEmail", "shift": { …a shift as in shift_upsert, no id… }, "linked": [ …partner shifts to re-save with the new pair… ], "removed": "<the requester's ShiftID>" }`. The row must be `open` (else 409).
- `declined`: `note` must not be empty (400). Set `Status`, `Note`, `ResolvedBy`, `ResolvedAt`.
- `done`: check the taker the same way Save Shift does: `takerEmail` is an active `Lotus_Users` row and isn't the requester; their `HomeLocation` (if set) equals the shift's `Location` (400 otherwise); **no third shift** for them that `Date` (400 `third_shift`, as in `shift_upsert`). Then, in this order: create the taker's shift from `shift` (`Source` = `app`, `Note` = `Swapped from <Name>`); save each `linked` row's `Pair`; delete the `removed` shift **as Delete Shift does** (add its `SheetKey` to `Lotus_SheetSkips` when it has one and its `Date` is today or later, so the Master List sync doesn't put it back). Set `Status` = `done`, `TakerEmail`, `NewShiftID`, `Note`, `ResolvedBy`, `ResolvedAt`. The 24-hour rule is not checked here: the request was on time, and a scheduler may still make the change later.
- Audit row. Respond `{ "ok": true, "swap": { … }, "shift": { …the new shift, as Read… } | null, "linked": [ … ], "removed": "<ShiftID>" | "" }`.
- After responding, email the requester the outcome (subject `Your swap for <ddd MMM d>: done` or `: declined`, with the note). The taker is told by the usual "Your schedule changed" email from Schedule → Email schedules, which lists them as changed.

### Location notice on **Lotus Corrections** (`geo_ack`), 2026-12-03

**`geo_ack`**, role `operator`. Body `{ "version": "v2", "choice": "accepted" | "declined", "site": "MTV", "timeZone": "America/Los_Angeles", "device": "phone" }`. **The body never carries a location, and the flow must not accept one:** if any other key is present, ignore it and don't save it.
1. `version` must be `v1` or `v2`, `choice` must be `accepted` or `declined` (else 400).
2. Add a `Lotus_GeoAcks` row: `OperatorID`, `Email`, `Name` from the caller; `AcknowledgedAt` = `utcNow()`; `SiteId` = the caller's `HomeLocation` (or `site` if empty); `SiteTimeZone`, `Device`, `NoticeVersion`, `Choice` from the body. Audit row.
3. Respond `{ "ok": true, "ack": { "id", "operatorId", "email", "name", "version", "choice", "at", "site", "timeZone", "device" } }`. No email.

### `email_send`: role `scheduler` (and `admin` for welcome and password reset emails)

The app fills in each email from the templates and sends them ready to go. Body:

```json
{ "kind": "schedule", "weekStart": "2026-11-09",
  "messages": [ { "to": "avery.lin@centific.com", "operatorId": "OP-0001", "name": "Avery Lin", "kind": "operator-schedule", "subject": "", "html": "", "snapshot": [] } ] }
```

Up to 25 messages per call. For each message:

1. `to` must be an active row in `Lotus_Users` with the `operator` role, else 400 `{"error":"<to> isn't a Lotus operator"}` and nothing is sent. This keeps the flow from emailing anyone outside the project.
2. `html` must be under 200 KB.
3. Send it, *Is HTML* = Yes, *Reply To* = `project_lotus@centific.com`. While `EmailTestMode` is Yes, send to `project_lotus@centific.com` instead, with a first line `Test mode · intended for <to>` above the HTML.
4. Add a `Lotus_Notices` row (`Test` = `EmailTestMode`, `Snapshot` = `string(snapshot)`).

**Links in emails** (2026-11-13): the app lives at `https://centific-dc.github.io/Onsite-Tracker/` since the repo moved to the Centific-DC org; the old `dk-centific.github.io` address no longer works. Any email a flow builds itself (correction requests, strikes, early clock-out, shift reminders) links there, and only as words (a button or link text such as **Open Lotus** or **Open Review**), never as a bare address printed in the body.

**Sending mailbox** (decided 2026-11-05): `project_lotus@centific.com` is a mail group, not a mailbox, so nothing can be sent *from* it. For now every Lotus email goes out with **Send an email (V2)** from the flow connection owner's own mailbox (David's). `Lotus_Settings.SendFrom` holds which mailbox is used; when a shared mailbox with *Send As* rights exists, switch the action to **Send an email from a shared mailbox (V2)** with that address and update `SendFrom`. The app doesn't change.

**When to respond:**
- **Schedule emails** (`"kind": "schedule"`): validate every message (steps 1 and 2) first, then respond **202** `{ "ok": true }` with no `notices`, then send (*Apply to each* concurrency 20), then add the `Lotus_Notices` rows and one `Lotus_Audit` row per message (`After` without `Html`). The app shows the emails as sent at once and reloads a minute later to pick up the real notice rows.
- **Welcome and password reset emails** (below): validate, send, then respond 200 `{ "ok": true, "notices": [] }` right after the send, so the admin knows it went. Add the `Lotus_Notices` and `Lotus_Audit` rows after the Response.
- All email goes through the same Write URL (`action` = `email_send`), on a short path that branches off right after the token check. A separate Lotus Email flow (with its own trigger URL) is a later option, only once David approves it.

**Welcome emails** (`"kind": "welcome"`, each message `"kind": "operator-welcome"`): the onboarding email an admin sends right after `user.create`, with the operator's username, **temp password** and an Open Lotus button. The app fills it in from the `operator-welcome` template.
- Allowed for callers with `admin` (or `scheduler`). Exactly 1 message per call. `to` must be an active `Lotus_Users` operator whose `MustChangePassword` = Yes (a person who has already chosen their own password never gets a temp one by email), else 400.
- The body holds a password, so: turn on **Secure inputs** for the HTTP trigger and **Secure inputs/outputs** for the send action (Settings › Security), so run history never shows it. Never write `html` anywhere: the `Lotus_Notices` row gets `Kind` = `operator-welcome`, `WeekStart` = today, `Subject`, `Test`, and an empty `Snapshot`; the `Lotus_Audit` row has no `Html` (as for every email).
- `EmailTestMode` works as for every email: while Yes, it goes to the alias with the test line.

**Password reset emails** (`"kind": "password-reset"`, each message `"kind": "operator-reset"`): sent right after `user.reset_link`, with a **Choose a new password** button whose link holds the one-time code (`<app URL>#/reset?u=<username>&c=<code>`). The app fills it in from the `operator-reset` template.
- Allowed for callers with `admin` only. Exactly 1 message per call. `to` must be an active `Lotus_Users` row (any role: staff can be reset too) whose `ResetHash` is set and `ResetExpires` is after now, else 400 and nothing is sent.
- The body holds a working link, so treat it exactly like a welcome email: **Secure inputs/outputs**, never write `html` anywhere; the `Lotus_Notices` row gets `Kind` = `operator-reset`, `WeekStart` = today, `Subject`, `Test`, and an empty `Snapshot`.
- `EmailTestMode` works as for every email.

### `template_save`: role `scheduler`

Body `{ "id", "subject", "html", "ready", "original"? }`. `id` must be one of the five template ids. Upsert `Lotus_Templates` by `Title` = `id`, set `UpdatedAt` and `UpdatedBy`. Respond `{ "template": { "id", "subject", "html", "original", "updatedAt", "updatedBy" } }`.

### `geo_setting`: role `admin` (2026-12-08)

Body `{ "on": true | false }`: Settings › Location at clock-in. **Admins only; any other role 403** (hiding the switch isn't the protection).
- Set `Lotus_Settings.GeoClockIn` on the `main` row. Add a `Lotus_Audit` row (action `geo_setting`, before and after).
- Respond `{ "ok": true, "geoClockIn": true | false }` as saved.
- Every operator's app reads it on its next refresh (every few minutes, and when the page comes back to the front), so nothing is emailed.

### `robot_names`: role `admin`

Body `{ "names": { "Robot 1": "Stationary", "Robot 3": "franka-thor-02", "Robot 4": "" } }`: the whole map, from Settings → Robots. A robot keeps its id (`Robot 3`) in every list; the name is only shown next to it.
- Each key must be one of the robots the flow accepts (Robot 1 to Robot 10), and each value a string of at most 60 characters (empty clears it), else 400.
- Set `Lotus_Settings.RobotNames` = `string(names)` on the `main` row. Add a `Lotus_Audit` row (action `robot_names`, before and after).
- Respond `{ "ok": true, "robotNames": { …as saved… } }`.

### `client`: role `approver` or `scheduler`

Body `{ "week", "hours" }`. Upsert `Lotus_ClientHours` by `Title` = week, or delete the row when `hours` is null. Respond `{ "ok": true }`.

### Default

400 `{"error":"Unknown action"}`.

## 5. Flow: **Lotus Shift Reminders** (scheduled)

- **Trigger:** recurrence, daily at 3:00 PM Pacific.
- **Sender:** send every email with **Office 365 Outlook → Send an email from a shared mailbox (V2)**, mailbox `project_lotus@centific.com`. The flow's connection account needs *Send As* on that mailbox.

1. Get `Lotus_Shifts` where `Date` = tomorrow (site-local) and `ReminderSentAt` is empty.
2. Group the shifts by `Email`. Send each operator one email:
    - Subject `Your Lotus shift tomorrow: <Day, Mon d>`.
    - Body: each shift's lab name (RED = Redmond Lab, MTV = Mountain View Lab), robot, and start and end in 12-hour time.
    - Body: who they're paired with (the other operators on the same robot whose times overlap).
    - Body: the line "Clock in on the Lotus page when you arrive. Clock-in opens 10 minutes before your start."
3. Set `ReminderSentAt` = `utcNow()` on each shift you emailed, so nobody gets a second reminder if the flow re-runs.
4. **Test mode:** read `EmailTestMode` from `Lotus_Settings`. While it is Yes, send everything to `project_lotus@centific.com` only, with the intended recipient at the top of the body, and leave `ReminderSentAt` unset. The scheduling team checks a few days of test emails before it is switched off.
5. **Avoiding duplicates:** before `EmailTestMode` goes to No, the scheduling team turns off their existing Outlook reminder process. Note this in the flow's description.

## 6. Flow: **Lotus Approval Reminder** (scheduled)

The proposed weekly cycle: operators record time, approvers approve last week's timesheets by Monday, then reporting pulls the approved hours.

- **Trigger:** recurrence, every Monday at 8:00 AM Pacific.
- **Sender:** the shared mailbox, as above. Honour `EmailTestMode`.

1. Last week = the Monday 7 days ago to yesterday (Sunday), site-local. Compose `reviewWeek` as `Nov 2 – 8` (`MMM d – d`, or `MMM d – MMM d` across months).
2. `openDays` = the number of distinct `Email` + `Date` pairs in `Lotus_Punches` for last week that have no `Lotus_Approvals` row with `Status` = `approved` (the latest row per `DayKey`). Compose it as `<n> operator-days`. If it is 0, stop: there is nothing to approve.
3. Get the `approver-weekly` row from `Lotus_Templates`. If it is missing, send the alias a plain email "The Lotus approval reminder template is missing. Open the Emails page in Lotus once to create it." and stop.
4. For each active `Lotus_Users` row with `approver` in `Roles`: take `Ready` and `Subject`, replace `{{approverFirstName}}` / `{approverFirstName}` (first word of `Name`), `{{reviewWeek}}` / `{reviewWeek}` and `{{openDays}}` / `{openDays}`, and send it.

## 6a. Flow: **Lotus Schedule Sync** (scheduled, plus "Sync now")

The scheduling team plans in the **Master List** workbook on SharePoint (site `Lotus_Moderators`, file `Master List_Project Lotus_Onsite Availability.xlsx`), and edits it every day. This flow copies it into `Lotus_Shifts` so Lotus's schedule, reminders, check-in and the Thursday schedule emails follow the sheet. The rules are the user's (David, 2026-11-10), and `src/lib/sheetSync.js` in the app is the same logic with tests: when in doubt, match it.

**What the sheet looks like** (read it through the Excel tables, never by sheet name or cell range):

| Table | Tab | Lab |
|---|---|---|
| `tblRedmondSchedule` | Redmond Schedule | `RED` |
| `tblMVSchedule` | MV Schedule | `MTV` |

Both tables have the headers `Date, Day, Shift, Time, Team Member, Email, Notes` (dates show as MM/DD/YYYY). Columns used: `Date`, `Shift` (`Morning`, `Afternoon`, `Night`), `Time` (free text like `7:00 AM - 12:30 PM PT`: Redmond uses 3 ranges, Mountain View 7, including one-offs like 9–11 AM and 10 AM–5 PM; read any `h:mm AM - h:mm PM` range, and skip a row you can't read as `bad_time`), `Team Member` (the operator's name; **blank Team Member and Email = an open slot**, skip it, not an error), `Email`. **Optional `Pair` column** (David, 2026-11-10: the scheduling team is asked to add it to both tables): a letter, as in Schedule → Import; rows with the same letter on the same lab, day and shift are partners. Read it only if the table has it. Ignore every other column, the `Active Roster` tab and its 7 roster tables, and the weekly tabs ("Redmond Sign Up Nov 09 Week" and so on). Find the tables by name, never by tab or cell range; the scheduling team must not rename the two schedule tables. **This flow only reads the workbook. Never write to it.**

**When it runs** (David, 2026-11-10, 1:56 PM PT). No child flows; Sync now is a request that a scheduled check picks up:
- **The daily run** at **5:30 AM Pacific**, every day. It starts before 6:00, so it includes today.
- **Checks every 30 minutes from 6:00 AM to 7:00 PM Pacific.** A check runs the sync only if a Sync now is waiting (`ScheduleSync.requestedAt` later than the last finished `at`), else it ends at once. No checks outside those times: a request after 7 PM waits for the 5:30 AM run.
- **Lotus Schedule Sync Now**: HTTP, Anyone, token check and role `scheduler` or `admin`, as in Write. Body `{ "action": "schedule_sync" }`. Set `ScheduleSync.requestedAt` = `utcNow()` (keep the rest), and respond **202** `{ "ok": true, "queued": true }`. Its URL goes in the GitHub secret `LOTUS_SCHEDULE_SYNC_URL`. The app shows "Sync queued, runs at the next check (every 30 min, 6 AM to 7 PM)" and the new counts on its next refresh.
- **Write is not touched.** The `shift_upsert` and `shift_delete` changes in §4 go only into Save Shift and Delete Shift, so the app's PR #20 (shift saves routed to those flows) must be live before the sync is switched on: until then a synced shift deleted in the app records no skip and would be booked again the next morning.
- A temporary admin-only test flow for the before-6 AM case is fine; delete it after the tests.

**Steps (each run):**
1. `today` = site-local date. **`first` = `today` if the run starts before 6:00 AM site-local** (the daily 5:30 AM run: no shift has started yet), **else the day after `today`** (a Sync now during the day). Days before `first` are never added, changed or removed: once the workday has begun, same-day changes are made by hand in Lotus (David, 2026-11-10).
2. Set `ScheduleSync.runningSince` = `utcNow()`, keeping the last finished summary (its `at` and counts) as it is. The app shows the old counts as "last sync", plus "running since …".
3. *Excel Online (Business) → List rows present in a table* for each table, with **DateTime Format = ISO 8601** and pagination on (threshold 5000). **Match column headers loosely:** trim them and ignore case and extra spaces (`Team member`, `Team Member `, `EMAIL` all count), and accept these aliases: `Email Address`, `E-mail`, `Work Email` for `Email`; `Name`, `Operator`, `Team Member Name` for `Team Member`; `Shift Time`, `Hours` for `Time`. Do this because the two tables are edited by hand and have drifted before. If a table or one of its required columns (`Date`, `Shift`, `Time`, `Team Member`, `Email`) is still missing, add `{ "lab": "MTV", "error": "MV Schedule: no Email column (found: Date, Day, Shift, Time, Name, Notes)" }` to `errors` (name the table, what's missing and the headers you did find), change nothing for that lab, and go on with the other. One lab failing is **not** a failed run: the other lab's counts are written as usual.
4. Get `Lotus_Shifts` with `Date ge '<first>'`, all active `Lotus_Users`, and `Lotus_SheetSkips` with `Date ge '<first>'` (one *Get items* each, then *Filter array* in loops).
5. For each sheet row with `Date` ≥ `first` and a non-blank `Team Member`:
    - `email` = `Email` trimmed and lower case; `key` = `<lab>|<yyyy-MM-dd>|<Shift lower case>|<email>`.
    - A filled `Team Member` with a `Date` you can't read as a date: skip and report it as `bad_date` (with `date` empty). Never drop a filled row without a word.
    - Skip and report (`skipped`, with `reason`): no email (`no_email`); `Time` you can't read (`bad_time`); not an active Lotus user (`not_in_lotus`: an admin adds them on Roster; **the sync never creates users**); the `Team Member` name shares no word with that email's Lotus name (`name_mismatch`: usually an Email cell copied down from the row above, which would book the wrong person; a word matches when equal, or when one starts the other and is 3+ letters, ignoring case and punctuation; `samePerson` in `sheetSync.js`); their `HomeLocation` is the other lab (`other_lab`); the same key twice (`duplicate`); a third shift that day for one person (`third_shift`, step 6).
    - `start`/`end` from `Time`, as `HH:mm` 24-hour. `Template` = the lab's template with exactly those times (`RED-AM` 07:00–12:30, `RED-MID` 12:00–17:30, `RED-PM` 17:00–23:00, `MTV-AM` 07:00–12:00, `MTV-MID` 12:30–17:00, `MTV-PM` 17:30–23:00), else empty.
    - `Name` and `OperatorID` come from `Lotus_Users`, not the sheet.
    - `Pair`: with a `Pair` letter, `P-sheet-<LAB>-<yyyyMMdd>-<shift>-<letter>`; without one, if **exactly two** valid rows share that lab, day and shift, both get `P-sheet-<LAB>-<yyyyMMdd>-<shift>`; three or more get none (the scheduler pairs them). The lab stays upper case and the shift and letter are lower case, exactly as `sheetSync.js` makes them: `P-sheet-RED-20261112-night`, `P-sheet-MTV-20261112-morning-a`.
6. Then, per valid row:
    - `key` is in `Lotus_SheetSkips` → leave it out (`kept`, `removed_in_lotus`).
    - A `Lotus_Shifts` row has `SheetKey` = `key`:
        - its `Source` ≠ `sheet` → leave it (`kept`, `changed_in_lotus`);
        - else update it if `Start`, `End`, `Template`, `Name`, `OperatorID` or `Location` differ, and `Pair` only if the row's `Pair` is empty or starts with `P-sheet-` (a pair the scheduler set stays). Never change `Robot`. Don't touch `Replaces`, `Note` or `ReminderSentAt`.
    - No such row: if that operator already has a `Lotus_Shifts` row that day with `Source` ≠ `sheet` sharing **more than 60 minutes** with these times, leave it (`kept`, `booked_in_lotus`). A 60-minute overlap or less is the handover of a back-to-back double, not the same time: Redmond's shifts overlap by 30 minutes (Morning 07:00–12:30, Afternoon 12:00–17:30, Night 17:00–23:00), so an operator booked in Lotus on Morning still gets the sheet's Afternoon (2026-12-21: counting any overlap dropped the second half of Redmond doubles, 2–3 shifts a day). Same rule as the app's conflict check (`HANDOVER_MIN` in `sheetSync.js`). **No third shift (2026-11-23):** if that operator already has two shifts that day that stay (rows no other row `Replaces`, other than `sheet` rows whose key is gone from the sheet), counting rows this run is creating, skip it (`skipped`, `third_shift`). Else create one: `Title` = `S-` + `guid()`, `Source` = `sheet`, `SheetKey` = `key`, `Robot` empty (= any robot), `Note` empty.
7. Remove `Lotus_Shifts` rows with `Date` ≥ `first`, `Source` = `sheet`, a `SheetKey` that no longer appears in the sheet (blank `Team Member` rows count as gone; skipped rows still count as there), whose lab's table was read, and that no other row `Replaces`. **Safety stop:** if that's more than 10 rows and more than half of the future `sheet` rows, remove none, and set `held` to the count (a renamed table or column looks exactly like this).
8. Writes: only the rows that change, *Apply to each* concurrency 10, retry as in Write. One `Lotus_Audit` row for the run: `Action` = `schedule_sync`, `Target` = `master-list`, `After` = the counts.
9. Set `ScheduleSync` (JSON; `runningSince` empty, `requestedAt` kept): `{ "at": "<ISO UTC>", "runningSince": "", "requestedAt": "<as it was>", "from": "<first>", "added": n, "changed": n, "removed": n, "held": n, "kept": [ { "lab", "date", "shift", "name", "reason" } ], "skipped": [ …same… ], "errors": [ { "lab", "error" } ], "error": "" }`. `errors` lists a lab whose table couldn't be read (step 3); empty when both were read. `error` is only for a run that failed as a whole (an action failed after retries, a timeout): then keep the last counts, clear `runningSince`, and set `error` to a short reason a scheduler can act on, naming the step (for example `Saving shifts failed: 429 too many requests`). Never a URL, run id or email. The app shows `error` and each `errors` entry under **What went wrong** on Schedule.
10. Delete `Lotus_SheetSkips` rows whose `Date` is before `today`.

**Speed and limits:** the two tables are about 900 rows through Dec 31 and grow as the team adds weeks. Filter in memory; never one *Get items* per row. Aim for under 60 seconds for a normal day's changes.

**Both ways (owner, 2026-11-17, as told to recruiting):** the tracker sets the week; changes during the week are made in Lotus and must stick. That already holds with the rules above, because Lotus never edits a synced shift in place: a move or swap in Lotus is a remove (Delete Shift records the `Lotus_SheetSkips` key, so the sync leaves that row out) plus a new `app` shift (the sync never changes or removes it, and won't book the same person over it: `booked_in_lotus`). A Schedule → Import that changes a synced shift's end time sends `source` = `import`, so the sync keeps Lotus's version (`changed_in_lotus`); an import row that overlaps a shift the person already has that day by more than the 60-minute handover is skipped, never booked twice. Save Shift must keep saving `source` as sent. Tests: `test/sync-both-ways.test.js`.

**Not this flow's job:** emails. Reminders (§5) and the Thursday schedule emails (Schedule → Email schedules in the app) pick up the synced shifts; the app shows who's "changed since" their last email.

## 6b. Flow: **Lotus Hours Watch** (scheduled), approaching 40 hours and over 8 a day

John Uraya, 2026-11-23: 40 hours a week is where overtime starts (California) and the goal is to avoid paying it, so people near it get a heads-up. The 37-hour scheduling flag (Schedule, Roster) stays as it is. This looks at the week as it's going. **Nobody is blocked.** The app shows the same thing on the operator's page and on Today and Schedule (`src/lib/overtime.js` is the reference: when in doubt, match it).

- **Trigger:** recurrence, daily at 6:00 PM Pacific. **Sender:** the shared mailbox; honour `EmailTestMode`.

1. This week = Monday to Sunday (site-local) containing today.
2. Per operator with a shift or a punch this week: `worked` = their own clocked hours this week (pair each `IN` with the next `OUT`, as the app does; an open `IN` counts up to now), and `ahead` = their `Lotus_Shifts` rows this week that haven't started yet and that no other row `Replaces` (a back-to-back double's overlap counts once). `total` = `worked + ahead`.
3. Level: `over` when `total` ≥ 40, `near` when `total` > 37 (`weeklyHourCap`), else nothing.
4. For each operator with a level, if there is no `Lotus_Notices` row with that `Email`, `WeekStart` = this Monday and `Kind` = `hours-near` (or `hours-over`), email them: subject `Lotus: you're near 40 hours this week` (or `…at 40 hours this week`), body: worked, still booked, total, and "40 hours is overtime. Check with your lead before taking more shifts." Add the `Lotus_Notices` row (`Kind` as above, `Test` as usual). So each operator gets at most one email per level per week.
5. If anyone was emailed this run, send the approvers and schedulers one summary email: subject `Lotus: <n> operators near 40 hours this week`, one line each (name, worked, booked, total, level). Operators never see anyone else's hours.

**California daily overtime (David, 2026-12-02).** In California more than 8 hours of work in one day is also overtime, so the same run flags anyone booked for more than 8 hours on one day at a California lab. Today that's Mountain View only: the lab's `dailyOvertimeHours` in `public/config.js` (MTV = 8; Redmond has none, so Redmond is never flagged). `longDays` in `src/lib/rules.js` is the reference. **Nobody is blocked.**

6. For today through Sunday: per operator per date, their `Lotus_Shifts` rows at Mountain View (`Location` = `MTV`) that no other row `Replaces`. Booked hours = those shifts merged (an overlap counts once), so a double adds both shifts: Morning 7:00–12:00 + Afternoon 12:30–17:00 = 9.5 hrs. Flag the day when booked hours are **more than** 8 (exactly 8 is fine). A shift belongs to the date it starts.
7. For each flagged operator-day with no `Lotus_Notices` row for that `Email`, `WeekStart` = the date and `Kind` = `hours-day`: email the operator (subject `Lotus: you're booked over 8 hours on <day>`, body: the shifts and total, and "In California more than 8 hours in one day is overtime. Check with your lead.") and add the row. Add those operator-days to the step 5 summary (or send it for them alone): subject `Lotus: <n> operators over 8 hours in a day`, one line each (name, date, booked hours).

## 7. Flow: **Lotus Auto Clock-out** (scheduled)

User rule, 2026-11-06, changed 2026-11-18 from 15 to **30 minutes**: an operator who forgets to clock out is clocked out by the system 30 minutes after their shift's scheduled end, and the punch is labelled `Auto clock-out` so approvers can use it in performance reviews. The approver still reviews the day; the app flags it as "Auto clock-out".

- **Trigger:** recurrence, every 15 minutes. Concurrency 1, so two runs never overlap.
- No email, no app call: it only adds rows.
- **It only closes a clock-in.** An operator who never clocked in gets nothing from this flow (no OUT row, no hours): the operator must clock in for Auto clock-out to work (David, 2026-11-18).

1. Get `Lotus_Punches` with `InOut` = `IN` from today and yesterday (site-local `Date`), indexed filter, newest first.
2. For each `Email`, take the latest punch overall. If it is an `IN` with a non-empty `ShiftID`, get that shift. Skip it if the shift is missing.
3. Compute the shift's end as a site-local time on its `Date` (an end at or before the start runs past midnight), then in UTC. If `utcNow()` is at least end + 30 minutes, add one `Lotus_Punches` row:
    - `InOut` = `OUT`, `Timestamp` = **the scheduled end** (in UTC), `Date` = the shift's `Date`.
    - Copy `Email`, `Name`, `OperatorID`, `ShiftID`, `Location` and `Robot` from the `IN`.
    - `Device` = `system`, `Flag` = `Auto clock-out`, `Note` empty, `GraceMinutes` 0, `DeviceTime` empty.
4. Add a `Lotus_Audit` row: actor `system`, action `auto_clockout`, the punch ID.
5. **Safe to run twice:** step 2 re-reads the latest punch first, so a person already clocked out (by hand or by an earlier run) is skipped. A clock-out by hand during the 30 minutes wins.
6. **A provisional clock-in** (`Flag` = `Provisional`, empty `ShiftID`, 2026-11-23): use its `PlannedEnd` as the end in step 3 (OUT `Timestamp` = `PlannedEnd`, `Date` = the IN's `Date`, `ShiftID` empty, `Flag` = `Auto clock-out`). With an empty `PlannedEnd`, leave it alone.
7. Any other `IN` with an empty `ShiftID` (rows from before 2026-11-06) is left alone: the approver sees "No clock-out" as before.

## 8. Tests to run before handing over

1. Call **Lotus Read** with no token, and with a made-up token. Both get 401 `Please sign in again.`
2. Call **Lotus Read** with an operator's token (from `signin`). You get only that operator's rows, and `operators` holds only them.
3. Call **Lotus Write** `punch` `in` 20 minutes before a shift. You get 409 `early`. At 6 minutes before, it saves with `GraceMinutes` = 6.
4. Send a body `email` that is someone else's. The punch is still saved under `callerEmail` (the token's owner).
5. As an operator, call `approve_day`. You get 403.
6. As an approver, call `approve_day` with `hours` ≠ `computed` and no note. You get 400. With a note it saves, and a `Lotus_Audit` row appears.
7. Four different operators clock in within one minute. You get four rows with the right names.
8. Run the reminder flow with `EmailTestMode` = Yes. One email per operator arrives at the alias, and `ReminderSentAt` stays empty.
9. As a scheduler, call `email_send` with a `to` that isn't in `Lotus_Users`. You get 400 and no email. With a real operator and `EmailTestMode` = Yes, the email arrives at the alias with the test line, and a `Lotus_Notices` row has `Test` = Yes.
10. As an operator, call `email_send` or `template_save`. You get 403. Call Read as an operator: `notices` and `templates` are empty.
11. Run the approval reminder with `EmailTestMode` = Yes. One email per approver arrives at the alias with the three fields filled in.
12. **Auth:** `salt` for an unknown username returns the fake salt with 200. `bootstrap` creates the first admin, then refuses a second time with 403.
13. Five wrong `signin` hashes in a row lock the account: the sixth, with the right hash, still gets 401 until 15 minutes pass. A right hash after the lock clears works and resets `FailedCount`.
14. As a non-admin, call `user.list` or `user.create`: 403. As an admin, `user.create` on an operator imported by `users_upsert` (no password yet) gives that same row a sign-in; a second `user.create` for them gets 409.
15. After `user.create` or `user.reset`, signing in works but Read answers 403 `Choose your own password first.` until `change-password` succeeds. `user.reset` and `user.update` with `active` = false sign the person out (their old token gets 401).
16. `signout` clears the token: the same token on Read gets 401. A token older than 12 hours gets 401.
16h. Sign in as the same user twice (two browsers): both tokens are the same, and Read works from both for the next 10 minutes. With a token check whose lookup fails (e.g. a test run with a bad list name), Read and Write answer 503, never 401.
16a. After `user.create`, set that row's `TempExpires` to yesterday by hand: `signin` with the right temp password gets 401 `This temp password has expired…`. `user.reset` makes it work again.
16b. As a scheduler, `shift_upsert` an operator whose `HomeLocation` = `MTV` with `location` = `RED`: 400 and nothing saved. As that operator, `punch` in with `location` = `RED`: 403 `code` = `lab`.
16c. As an admin, `email_send` a welcome to an operator who must change their password: it arrives (at the alias in test mode), the notice row has no HTML, and the run history shows the inputs as secured. For an operator who already changed their password: 400.
16l. Missed clock-ins: as an operator, `correction_request` someone else's shift: 403. Your own: it saves `open`, and the admins get the email with you in CC. A second request for the same shift: 409.
16m. As an approver (not admin), `approve_day` with `hours` ≠ `computed`, `resolve_flag` with an `endTime`, `correction_resolve` or `strike_void`: 403 each. As an admin they work and add audit rows.
16n. `correction_resolve` approved with `counts` = true on a request sent 2 days after the shift: two `Lotus_Strikes` rows (the miss and `late_report`), and the operator gets the emails. Read as that operator: they see their own `strikes` and `corrections` only.
16d. Pairs: book A and B on the same night with the same `Pair` and empty `Robot`. Read as A: `partners` names B. Book C with `Replaces` = A's shift and the same `Pair`: Read as B names only C.
16e. Open spots: A doesn't clock in. 15 minutes after the start, Read as C (same home lab, no shift now) lists A's shift in `openSpots` with no name. `fill_in` as C creates C's shift (`Replaces` = A, same `Pair`); a second `fill_in` by D gets 409 `taken`. Read as an operator at the other lab: no spot.
16f. Password reset: as an admin, `user.reset_link` for an operator, then `email_send` kind `password-reset`: it arrives (at the alias in test mode) and the notice row has no HTML. Their old password still signs in. `reset` with the right `codeHash` sets the new password, signs them out (old token gets 401) and the old password no longer works. The same link again: 400. A wrong `codeHash` five times locks the account for 15 minutes.
16g. Set `ResetExpires` to yesterday by hand: `reset` gets 400. `email_send` kind `password-reset` for someone with no `ResetHash`: 400, no email. `user.reset_link` as a scheduler without `admin`: 403.
16i. No shift: as an operator with no shift today, `punch` `in` with no `shiftId` (through Punch and through Write): 403 `no_shift`, no row added.
16j. Auto clock-out: clock A in on a shift that ends in a few minutes and don't clock out. 30 to 45 minutes after the end, `Lotus_Punches` has one `OUT` for A with `Timestamp` = the scheduled end, `Device` = `system`, `Flag` = `Auto clock-out`, and Read returns `flag` = `auto`. Let the flow run again: still one `OUT`. Clock B in and out by hand before end + 30: no auto row for B. Book C and don't clock C in: no auto row for C.
16k. Robot names: `robot_names` as an admin with `{"Robot 4":"jetson-thor-004"}`, then Read as an operator: `robotNames` has it. As a scheduler without `admin`: 403. A key `Robot 99` or a 61-character name: 400.
16s. Schedule sync (copy the workbook to a test file first and point the flow at the copy; never test against the live sheet): a row for tomorrow with a Lotus user creates a `sheet` shift with the right `SheetKey`, times and template; running again changes nothing. Change its `Time`: the shift updates. Change its name to another Lotus user: the old shift goes, a new one comes. Blank it: the shift is removed. A row for today: added by a run before 6:00 AM, untouched by a Sync now after 6:00 AM. Remove a synced shift in the app: it's in `Lotus_SheetSkips` and the next run doesn't bring it back. Add a shift in the app at the same time as a sheet row: the sync keeps the app's (`booked_in_lotus`). Rename the `Email` column in the copy: the run reports an error and removes nothing. Read as an operator: `scheduleSync` is `null`. `schedule_sync` as an operator: 403. As a scheduler: 202, and the next 30-minute check runs it; while it runs, Read shows the old counts with `runningSince`.
16t. Delete User: as an admin, add an operator with a made-up email and book them one future shift, then `user_delete` with a reason: 200 `removedShifts` = 1 and `removedNotices` = the number of `Lotus_Notices` rows they had, their `Lotus_Users`, `Lotus_Shifts` and `Lotus_Notices` rows are gone, and one `user_delete` audit row has no password, hash or token in it. Again: 404. For an operator with any punch: 409 `has_records`, nothing deleted. As a scheduler without `admin`: 403. With an empty reason, or your own email: 400.
16v. Provisional clock-in: as an operator with no shift now, `punch` `in` with `provisional` = true, a `note` and `until` = 3 hours from now: one `IN` row with empty `ShiftID`, `Flag` = `Provisional`, `PlannedEnd` set, and the approvers get the email (at the alias in test mode). Read returns `flag` = `provisional`, `template` and `until`. Without a `note`: 400 `reason`. With a shift booked whose window is open now: 409 `has_shift`. Clock out: a normal `OUT`. Don't clock out on a second test: 30 minutes after `PlannedEnd`, Auto clock-out adds the `OUT` at `PlannedEnd`.
16w. No third shift: book A on Morning and Afternoon. `shift_upsert` a Night shift for A that day: 400 `third_shift`, nothing saved. As A, `punch` `in` provisional that day: 409 `third_shift`. Replace A's Afternoon (C `Replaces` it), then the Night saves. A sheet row giving A a third shift that day is skipped with `third_shift`.
16x. Swaps: as operator A, `swap_request` on your shift 3 days out with `taker` = "Sky": one `open` row, the schedulers get the email. Again for the same shift: 409 `pending`. On a shift that starts in 10 hours: 409 `too_late`, no row. On someone else's shift: 403. `swap_cancel` your own: `cancelled`. As a scheduler, `swap_resolve` `done` with B (other lab): 400; with B at the same lab: A's shift is gone (and its `SheetKey` is in `Lotus_SheetSkips` if it came from the sheet), B has the new shift with A's `Pair`, A gets the email. `declined` with no note: 400. Read as A: only A's swaps.
16y. Hours Watch: book an operator so that clocked plus booked this week is 38 hours and run the flow: one `hours-near` email and notice row (at the alias in test mode), plus the summary to approvers. Run again: no second email. Push them to 40: one `hours-over` email.
16z. Auto clock-out strikes (2026-12-21): after 16j, as an approver, `resolve_flag` with key `<A's email>|<date>|auto_clockout|<ref>` and `outcome` `decline`: no `Lotus_Strikes` row. Again with `accept`: one `missed_out` row with `Ref` = that key and a `strike_add` audit row. `accept` a third time: still one row. A `no_clockout` key with `decline`: no row. Read as A: the row is in A's `strikes`. Delete the test rows afterwards.
16u. Open spots per shift: book A on Morning and Afternoon back to back. A clocks in to Morning only, out at its end, and doesn't clock in to Afternoon. 15 minutes after the Afternoon start, Read as C lists A's Afternoon shift in `openSpots`, and `fill_in` takes it.
17. Read `Lotus_Users` as a staff member through SharePoint itself: access is denied (only the flow account can).

When done, reply with:
- the three HTTP trigger URLs (Lotus Auth, Lotus Read, Lotus Write), in a private file only, never in chat or in the repo. David adds them as GitHub Actions secrets (`LOTUS_AUTH_URL`, `LOTUS_READ_URL`, `LOTUS_WRITE_URL`); the Pages deploy writes them into the built site, so the app calls the flows straight from people's browsers at https://centific-dc.github.io/Onsite-Tracker/ with the text/plain body. Every Response action must therefore send the header `Access-Control-Allow-Origin: https://centific-dc.github.io` (the site moved there from dk-centific.github.io when the repo moved to the Centific-DC org on 2026-11-10), or the browser can't read the answer.
- the expression you used to parse the text/plain body
- anything you couldn't build as specified
