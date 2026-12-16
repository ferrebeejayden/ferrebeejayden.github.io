# Phase 12 · W6 Health

## What changed

- **Water:** you set your own goal in ml or oz, with goal history, and choose your containers. Drinking more earns nothing (HH-1, HH-10).
- **Health tab:** you choose what it shows, separately from Home (HH-7).
- **Sleep:** overlapping entries are handled, and a night split by a wake-up shows the right bedtime (HH-4, HH-18, HH-19).
- **Weight:** no trend until there are five weigh-ins (HH-20).
- **Steps:** averages, and weekly and monthly views. Each day is judged against the goal you had then (HH-12).
- **Readiness:** holds back progression only if you turn that on (HH-13).
- **Clock:** 12-hour or 24-hour (HH-14).
- **Reminders:** the screen says what each platform really does. On the web, due items show on Health, and you can export a `.ics` calendar file. New readiness and backup reminders (HH-3, HH-15).
- **Custom measurements:** removing one archives it and keeps its readings (HH-11).
- **Mobility, stretching and yoga:** a separate log, apart from cardio, calories and progression (HH-17).
- **Apple Health import (HH-16):** reads `export.zip` or `export.xml` in chunks. A preview comes first. Importing again doesn't duplicate, your own entries are never touched, and deleted entries stay deleted.
- **Polish:** your own entries no longer say "Manual". Forms stay folded until you open them. Long lists show a "Show all" link.
- **Database:** no new columns. Two keys added to `notifications_json` (see `docs/03-DATABASE.md`).

## What reminders and health data do on each platform

| | Web, tab open | Installed web app, in background | Installed web app, closed | iPhone / Android app |
|---|---|---|---|---|
| Reminders | No pop-ups; due items on Health; `.ics` export | None | None (no push server) | Scheduled on the phone; arrive when closed |
| Rest timer | Beeps and can notify | May be late or paused (iPhone) | None | Notification |
| Apple Health / Health Connect | File import only | File import only | File import only | Live sync |

## Not tested

No physical devices, so native notifications, HealthKit and Health Connect are untested. The Apple Health import was tested only with a synthetic file (`tests/fixtures/apple-health-export.xml`) and zips built in the tests, not a real export.

## Tests

- **Full suite:** 3,110 passed, 4 skipped. One timing test failed under load (`exerciseSearch` p95 < 16 ms; load average 15 on 4 cores) and passes when run alone. Baseline was 2,953.
- **158 new tests:** Apple export 24, reminders 24, time format 25, health preferences 20, sleep overlaps 20, mobility 12, steps 11, custom measurements 10, readiness 7, due now 4, native sync 1.
- **Typecheck and database tests:** typecheck is clean; `test:db` 323 passed.
- **Two tests rewritten,** with the reason noted in each file: the five-weigh-in rule for trends, and no "Manual" caption.

Screenshots are in `scratchpad/p12/w6/final/`: phone at 2x and desktop, dark and light, covering Health, Customise, Water, Sleep, Activity, Mobility, Measurements, Import (including preview and result), Connections and Notifications.
