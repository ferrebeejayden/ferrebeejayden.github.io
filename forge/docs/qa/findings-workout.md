# QA findings: active workout (workstream B)

Scope: the active workout screen, rest timer, offline quick log, gyms and machines with per-machine history, finishing the workout and the summary.

All browser checks ran in **Chromium phone emulation** (Playwright `devices['iPhone 13']` and `devices['Pixel 7']`). That is not real Safari or a real Android phone. Anything that depends on the OS still needs checking on a physical phone: background suspension, real keyboards, vibration, notification banners. Native paths (expo-notifications, Live Activity, expo-keep-awake) were kept but not run on a device.

## Issues

| # | Issue found | Severity | Fix | Status |
|---|---|---|---|---|
| 1 | Ticking a set with empty fields did nothing useful. Every value had to be typed, even when the target or last time's numbers were known. | high | `setDefaults` fills in, in order: the target, then last time's set in the same position (warm-ups matched to warm-ups), then the last set in this workout. The values show greyed in the row and the dock, and one tap logs exactly what is shown. | fixed + tests |
| 2 | Previous numbers and progression ignored the machine and gym. Another leg press's numbers showed as "last time". | high | `previousPerformance` and `exerciseHistory` look for the same exercise + machine + gym first, then the same gym, then anywhere. The match is labelled "from another machine" or "at another gym". | fixed + tests |
| 3 | There was no way to choose or create a machine from the workout. The machine chip stayed hidden for plate-loaded, cable and Smith exercises until the gym had saved machines. | med | The machine chip always shows for machine-type equipment. Its picker lists the gym's machines, "No specific machine", and a quick add (name + weight step, then "Add and use"). If there is no gym yet, one can be created inline. | fixed (emulation) |
| 4 | Machine setup (seat, pads) was not tied to a machine. | med | Setup is saved per exercise + gym + machine (`machineSettings`), filled in automatically and shown without a tap. | fixed + tests |
| 5 | Unticking an accidental completion left the rest timer running. | high | Unticking a set, or undo, cancels the timer that set started. The rest panel has a one-tap undo. | fixed + tests + emulation |
| 6 | Set controls were too small: the tick was 38 px high and the set label 26 px. | med | Rows are 44 px, the tick is 52×44, and dock buttons are 44×56 / 64×56. The audit found no workout control under 44 px. | fixed |
| 7 | Nothing marked the current set, so lifters scrolled back and forth to find it. | med | The current set has an accent border, the list auto-scrolls after each tick, and a bottom dock holds steppers and a big tick within thumb reach. | fixed |
| 8 | The weight column said "KG" even when the number was per side or per dumbbell. | med | `loadUnitLabel` is used everywhere: "kg / side", "kg each", "kg / DB", "+kg" (added weight), "−kg" (assisted). | fixed + tests |
| 9 | There were no ± steppers using the equipment's weight increment. | med | Dock steppers use the machine step, else the exercise step, else 2.5 kg / 5 lb. Reps step by ±1 (both sides when split); time steps by ±5 s. | fixed + emulation |
| 10 | The time field used a text keyboard on web, and "1.5" was read as 2 seconds. | med | Inputs set `inputMode` as well as `keyboardType`. `parseTime` reads "1.30" / "1,30" as 1:30 and "1.5" as 1.5 minutes. | fixed + tests |
| 11 | The quick-log input was 15 px, so iOS zoomed in when it was focused. | med | The quick-log input is now 16 px and set inputs 17 px. | fixed + emulation |
| 12 | Finishing with unticked planned sets read like a failure. | low | Unticked sets are skipped, the card copy says "stop whenever you like", and the finish sheet is neutral. Tested with two of three working sets done. | fixed + tests |
| 13 | Replacing an exercise threw away the sets already logged. | high | The app asks whether to keep the sets under the old exercise or move them to the new one. | fixed + tests |
| 14 | Exercises could only be reordered one step at a time. | low | A Reorder sheet with up/down buttons for every exercise. | fixed + tests |
| 15 | Warm-up, failure, drop and AMRAP sets looked the same. | med | Each type has its own colour bar and label (W1, F, D…), and the set-type chips are coloured to match. | fixed |
| 16 | Logging failure or RIR took several taps plus typing. | med | F / 0 / 1 / 2 / 3 / 4+ chips in the rest panel after each working set (one tap), and the same chips in Set options. | fixed + emulation |
| 17 | Unilateral exercises could not be logged per side. | med | Migration v3 adds nullable left/right columns. The weaker side is stored in `reps` / `weight_kg`. There is a "Log left and right separately" switch, and quick log understands "left 10 right 9". | fixed + tests (v1→v3 with data) |
| 18 | Volume for sets logged per side, and for one-arm dumbbell work, was undefined. | med | A per-side set counts each side's own load × reps (one-sided load), so "20 kg × 10 left / 10 right" adds exactly what "20 kg × 10" on both sides adds. The same rule is used in the app's totals and in the SQL behind Progress and the coach (`tests/perSideVolume.test.ts`). | fixed + tests (rule unified with the analytics workstream at merge) |
| 19 | Session volume was saved with a different context from the one used to show it. | low | Both now use the same body-weight and unilateral context. | fixed + tests |
| 20 | Pin-stack PRs were compared across different machines. | med | PRs on pin-stack machines are compared per machine (or per gym when no machine was chosen), both when saving and when PRs are rebuilt. | fixed + tests |
| 21 | A tap right before a refresh, crash or tab close could be lost, because the database flush to IndexedDB ran 400 ms later. | high | The workout and rest timer are written synchronously to localStorage on every change, and the newer copy is restored at start-up. (The PWA workstream separately made the database save itself crash-safe.) | fixed + tests + emulation |
| 22 | There was no end-of-rest alert on web. | high | A Web Audio beep (unlocked on the set tick), vibration, and a notification when the page is hidden. Settings has a permission request and a test alert. Best effort only. | fixed (emulation); needs a device check |
| 23 | Coming back long after the rest ended could still set off a late alert. | low | Alerts more than 15 s late are skipped and the overtime is shown quietly. Timers more than 30 minutes stale are dropped at start-up. | fixed + tests + emulation |
| 24 | "Keep screen on" was not applied on web, or not re-applied after the app was hidden. | med | `useScreenAwake`: Screen Wake Lock on web, re-acquired on `visibilitychange` and on the next tap. Native uses expo-keep-awake. | fixed + emulation |
| 25 | Quick log missed the phrases from the brief (e.g. "40 per side for 10 warm-up", "8 reps at RIR 2", "same again"). | med | All of the brief's phrases now work offline. "finish workout" asks for confirmation first. | fixed + tests (31 phrases) |
| 26 | "bodyweight 12" in quick log reused the previous set's added weight. | low | Logged with 0 added kg. | fixed + tests |
| 27 | Quick log gave unclear feedback when it didn't understand a phrase. | low | It says what it heard and gives examples, and logs nothing. The AI chip shows only when AI is enabled (off by default). | fixed + emulation |
| 28 | Toasts covered the rest panel's undo and effort row. | med | The workout's own toasts were removed. | fixed in the mobile UI review: screens register what is fixed to the bottom (dock, rest panel, footers) and the toast sits above it; inside sheets it shows at the top |
| 29 | Summary problems: unformatted PRs, number and unit mixed in the volume tile, uneven tiles, and "Save as template" hidden for workouts started from a template. | med | All fixed. "Save as template" is always offered; for template workouts the copy is named "<name> (as done)". | fixed |
| 30 | Share did nothing in browsers without Web Share. | low | Falls back to copying to the clipboard, with a toast. | fixed |
| 31 | The gym could not be switched from an active workout on web. | med | Gym chips in the workout details sheet, plus "Manage gyms & machines". | fixed |
| 32 | The app could not ask for notification permission on web. | med | Settings → Training → Rest alerts: request permission, play a test alert, with honest wording. | fixed |
| 33 | `npx expo lint` has no ESLint config and tries to download one, which the sandbox blocks. | low | None. | not fixed: out of scope |

## Verification

- **Unit tests** (workstream branch): 23 files / 472 tests pass, including `activeWorkout`, `quickLogCommands` and `restTimerAlerts`. After the merge, `tests/perSideVolume.test.ts` checks that per-side volume agrees between the saved session, the session detail and the SQL analytics.
- **Typecheck:** `npm run typecheck` passes.

**Playwright, on iPhone 13 and Pixel 7 emulation:**
- **audit1, UI (19 checks, all pass):**
  - Keyboards and input: decimal/numeric keyboards, 17 px inputs, "62,5" stored as 62.5.
  - Set completion: one-tap set 2 logs 62.5 × 8, the rest timer auto-starts, RIR and failure each take one tap, undo unticks the set and cancels the timer, and + adds 2.5 kg.
  - Quick log: "same again" works, per-side logging gives "L 10 / R 9", unknown input gets a helpful message.
  - Layout: "KG / DB" header, no control under 44 px, summary offers "Save as template", no console errors.
- **audit2, crash safety (9 checks, all pass):**
  - A reload 50 ms after a tick keeps the set and the same timer end time.
  - A real renderer crash keeps both sets and the timer.
  - Closing and reopening the browser keeps all three sets, the timer and the workout id.
  - A finished workout is not restored.
- **audit2b, control without the mirror:** the set was LOST on reload and on crash 50 ms after a tick.
- **audit3, rest timer with `context.clock` and visibility changes (14 checks, all pass):**
  - Hidden for 60 s: the countdown is right.
  - Refresh mid-rest: the countdown continues.
  - Ending while visible: one beep and one vibration, no notification.
  - Ending while hidden but still running: a notification fires.
  - Back 3 minutes late: shows "+03:00" with no sound.
  - Offline: sets still log.
  - Back after 2 hours: all sets kept, stale timer cleared.
  - Needs Chromium's new headless mode; the old headless shell always reports notification permission as denied.
- **audit4, machines:** the machine chip shows for a plate-loaded leg press with no saved machines, and a new machine can be created and selected.
- **audit5, wake lock:** acquired, released while hidden, re-acquired, and released when the workout ends.

## Rest alerts: iOS Safari PWA vs Android Chrome PWA

**Both platforms:** the timer stores timestamps, so remaining time and overtime are correct after locking the phone, throttling, reloads and crashes.

**iOS Safari / Home Screen web app**
- Hidden apps are suspended. **No notification, sound or vibration plays while the phone is locked or another app is open.**
- Overtime is shown on return, with a beep if the lifter is back within 15 s of the end.
- Web notifications only work for Home Screen apps on iOS 16.4+, and a page cannot schedule one for later. A real background alert would need Web Push from a server.
- `navigator.vibrate` is not supported.
- Audio needs a tap to unlock it first. The mute switch and Focus modes can still silence it.
- Wake Lock works in Safari 16.4+, but in Home Screen apps only from iOS 18.4.

**Android Chrome / installed PWA**
- A hidden page usually keeps running with throttled timers. A single (non-repeating) timeout escapes Chrome's intensive throttling, so the beep, vibration and service-worker notification normally fire.
- This is not guaranteed: Chrome or the OS can freeze or discard the page, and then the alert only comes on return.
- Android requires a service worker for notifications, so this depends on the PWA's service worker. Without it there is a beep and vibration but no banner.
- The wake lock is released when the page is hidden and re-acquired on return.

**Native:** expo-notifications and the iOS Live Activity are unchanged and work in the background, but were not run on a device here.

## Remaining limitations

- No background rest alert on iOS web, and none on Android once the page is frozen. This is a platform limit.
- If the OS kills the whole browser process, the last second of changes can be lost from localStorage. Reload, renderer crash, tab close and a normal browser close were verified safe.
- Keyboard-open layout, numeric keypads and the feel of haptics, sound and notifications need a real-device check.
- Voice input relies on the keyboard's dictation; there is no in-app speech recognition.
- Lint could not be run (#33).
