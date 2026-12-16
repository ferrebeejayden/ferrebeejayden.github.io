# Testing Forge on a real phone

Every automated test so far ran in **Chromium with phone emulation** on Linux (see
[08-QA-REPORT.md](08-QA-REPORT.md) and `e2e/prod.cjs`). None of them is a test on a physical
iPhone or Android phone, and nothing in this document has been ticked off yet: these checks are
for you to do on your own phone.

**App link:** https://ferrebeejayden.github.io/forge/

## The easy way: in the app

Profile › **Check this device** has the same checks as this page:

- each check says what to do and what should happen;
- tap **Works**, **Problem** or **Skip**; on a problem, write what went wrong;
- marks are saved on the phone (not in backups, not synced), so you can do a few a day;
- **Share results** sends a summary with the version, build and device details (no workouts,
  food or body data) through Messages, Mail, Notes or any app in the share sheet.

Do the checks in the **installed** app (the home screen icon), not in a Safari tab, unless a
check says otherwise. On iPhone the installed app and Safari keep separate data.

## Reporting a bug or something confusing

Pick whichever is easiest:

1. **In the app:** Profile › **Report a problem**. Describe what happened, then **Share report**
   (Messages, Mail …) or **Open a GitHub issue**. The version, build, screen size, browser and
   whether it runs as an installed app are added for you. Attach a screenshot if you can
   (iPhone: side button + volume up).
2. **On GitHub:** https://github.com/ferrebeejayden/ferrebeejayden.github.io/issues/new/choose →
   "Forge bug or problem". Needs a free GitHub account. **Issues are public**: don't include
   health details, weights, food logs or anything personal.
3. **Friends without GitHub:** use Share report and send it to you by message.

Useful things to include: what you tapped just before, whether you were offline, whether the
phone had been locked or the app in the background, and the version under Profile (for example
"Forge 1.1.0 · build 20261205…").

## The checklist

Tick each one (`[x]`) or note what went wrong. The same list, with the same wording, is in the
app.

### Install

- [ ] **Install from Safari** (iPhone only)
  1. Open the Forge link in Safari (not Chrome or an in-app browser).
  2. Tap Share (the square with an arrow), then "Add to Home Screen", then "Add".
  3. Open Forge from the new home screen icon.
  *Should:* Forge opens full screen with no Safari address bar, and Profile › Install & offline says "Installed app".

- [ ] **Install from Chrome** (Android only)
  1. Open the Forge link in Chrome.
  2. Tap "Install app" when Chrome offers it, or ⋮ › "Install app" / "Add to Home screen".
  3. Open Forge from the new icon.
  *Should:* Forge opens in its own window without the Chrome address bar.

### Set up

- [ ] **Onboarding**
  1. In the installed app, tap "Get started" and answer each step.
  2. On Home, follow the app tour with Next to the last step, then tap "Maybe later".
  *Should:* The tour highlights each tab in turn and its card never covers the highlighted tab or button; it does not open again. Home shows your steps, sleep, water and weight, and Nutrition shows your calorie target. Nothing is cut off or hidden behind the notch or the home bar, and there is no black band under the buttons.

- [ ] **Create a gym**
  1. Profile › Gyms & equipment › "Add gym".
  2. Name it, then "Make active gym".
  *Should:* The gym shows as active, and new workouts start at it.

- [ ] **Create a workout routine**
  Training › "Build a workout", add 3–4 exercises with sets and reps, then "Create workout".
  *Should:* It appears under My workouts and Training offers to start it.

- [ ] **Start a training plan**
  1. Training › Training plans, open a plan that fits your week and tap "Save to my plans".
  2. Tap "Start training plan" and choose the first day.
  *Should:* Today’s workout from the plan shows on Home and Training, with Start, Preview and Change.

- [ ] **Add custom equipment**
  1. Profile › Gyms & equipment › your gym › "Add equipment".
  2. Add a machine you use, with its brand and weight steps.
  *Should:* It appears under Equipment and can be chosen as the machine for an exercise during a workout.

### Workout

- [ ] **Save a machine seat height**
  1. Start a workout with a machine exercise.
  2. Tap "Setup" under the exercise and enter the seat height (and any pad positions).
  3. Finish the workout, then start that exercise again another time.
  *Should:* The setup is filled in for you the next time at the same gym.

- [ ] **Log warm-up and working sets**
  1. Add warm-up sets ("Add warm-up"), then working sets.
  2. Type weight and reps; tick each set when done.
  *Should:* Warm-ups are marked as warm-ups and don’t count as working sets. The keyboard never covers the field you’re typing in.

- [ ] **Follow a set-by-set plan**
  1. Build a workout with one exercise: a warm-up set and two working sets of 6–8 reps, the first at 1 RIR and the second at 0 RIR.
  2. Start it.
  *Should:* The plan shows under the exercise during the workout ("Warm-up …", "Set 1 …"), separately from last time’s numbers.

- [ ] **Rest timer**
  1. Tick a set and watch the rest timer.
  2. Try −30 / +30, tap the time to pause, and Skip.
  *Should:* It starts by itself, counts down smoothly and tells you when rest is over.

- [ ] **Lock and unlock the phone mid-workout**
  1. During a rest, lock the phone for about a minute.
  2. Unlock and go back to Forge.
  *Should:* The workout is exactly as you left it and the timer shows the right time left (or that rest is over). A web app can’t make sounds while the phone is locked: note whether you got any alert.

- [ ] **Switch to another app and back**
  1. Mid-workout, open another app (music, messages) for a few minutes.
  2. Come back to Forge.
  *Should:* Same workout, same sets, timer correct. Forge doesn’t restart or show the start screen.

- [ ] **Close and reopen mid-workout**
  1. Type a weight in a set but don’t tick it.
  2. Swipe Forge away in the app switcher to close it fully.
  3. Open it again from the home screen.
  *Should:* The workout reopens with every set, including the typed value you hadn’t ticked.

- [ ] **Repeat a previous workout**
  Finish a workout. Another day, start it again ("Repeat last workout" or the saved workout).
  *Should:* Last time’s weights and reps are shown next to each set, and a suggested next step where it applies.

- [ ] **View historical performance**
  Training › Workout history (the clock button), then open an exercise to see its history and chart.
  *Should:* Past sessions and best sets are listed and the chart reads correctly in light and dark mode.

- [ ] **Share a workout image**
  Finish a workout. On the summary tap "Share", then share the image (for example to Messages or Photos).
  *Should:* The phone’s share sheet opens with the picture. Gym name, body weight, notes and start time are left out unless you switch them on.

### Daily logging

- [ ] **Log food**
  1. Nutrition › "Search food" › search (for example "banana") and log it.
  2. Try the barcode scanner on a packaged food.
  *Should:* Search is quick, the entry is added to the right meal, and the day total updates. The camera opens for barcodes (allow camera access when asked).

- [ ] **Log water, sleep, steps and body weight**
  1. Home: add a glass of water.
  2. Health: log last night’s sleep and today’s steps.
  3. Log your body weight.
  *Should:* Each shows on Home and Health straight away and is still there after closing and reopening Forge.

- [ ] **Adjust nutrition targets**
  1. Nutrition › Targets.
  2. Under "Calorie target" pick "300 kcal deficit", then "Small surplus, 250 kcal", then "Save targets".
  *Should:* The target, the expected weekly change and the macros change together, any warning says why, and Nutrition shows the new target.

### Look and layout

- [ ] **Edges of the installed app**
  1. Open Forge from the home screen icon.
  2. Look at the bottom of Home and Training, and at the buttons of Profile › Goals › "Redo full setup" (close it with ✕ to keep everything as it is).
  3. Scroll to the end of Training and Health.
  *Should:* No black band under the tab bar or the setup buttons, the tab bar sits just above the home bar, and the last item scrolls fully clear of the tab bar.

- [ ] **Your look is kept**
  1. Profile › Appearance: pick a look other than Graphite, change the accent and set Navigation to translucent.
  2. Close Forge fully and open it again.
  *Should:* The same look, accent and navigation style come back, and all text stays easy to read.

- [ ] **Edit Home**
  1. On Home tap "Edit Home" (or press and hold a widget).
  2. Add a widget, drag one to a new place and make one compact, then tap Done.
  3. Close Forge fully and open it again.
  *Should:* Dragging follows your finger without scrolling the page, and Home looks the same after reopening.

- [ ] **Profile picture**
  1. Profile › tap your picture.
  2. Choose a photo from your library, then Save.
  3. Close Forge fully and open it again.
  *Should:* The photo shows on Home and Profile, cropped to a circle, and is still there after reopening.

- [ ] **Try the themes**
  1. Profile › Appearance.
  2. Pick a few themes (including Light and True Black) and a custom accent colour.
  3. Look at Home, a workout and Nutrition in each.
  *Should:* Text, buttons and charts stay easy to read in every theme; nothing disappears into the background.

- [ ] **Tablet or computer**
  1. Open the Forge link on a tablet or in a computer browser.
  2. On a tablet, turn it between portrait and landscape.
  *Should:* A rail or sidebar replaces the bottom tabs, and screens use the space in columns instead of a stretched phone layout.

### Progression (1.4)

- [ ] **The System look**
  1. Profile › Appearance: choose System.
  2. Look at Home, Training and a workout, then scroll a long screen.
  *Should:* Dark midnight panels with a blue edge and numbers in the display font. Scrolling stays smooth, and all text is easy to read.

- [ ] **Status window on Home**
  1. Look at the status window at the top of Home (if you arranged Home in 1.3, tap "Add to Home" on the notice first).
  2. Tap the chevron to switch between compact and expanded, then tap the window.
  *Should:* It shows your level, XP to the next level and attributes from your own history, never sample numbers. The progression screen opens, and the compact or expanded choice is kept after reopening Forge.

- [ ] **Finish a workout with progression**
  1. Log a short workout with a few working sets and tap Finish.
  2. On the summary, scroll while any level-up card is showing, then tap "Finish and save".
  *Should:* The summary says the workout is saved and shows XP by source. Any level-up card closes by itself within about two seconds and never stops you scrolling or finishing; with the phone's Reduce Motion on, there is no animation.

- [ ] **Record marker during a workout**
  In a workout, tick a set heavier than any you have logged for that exercise.
  *Should:* A small trophy appears on that set straight away, with a light vibration if Haptics is on. Nothing pops up and logging the next set is not slowed down.

- [ ] **Achievements**
  1. Profile › Progression › Achievements.
  2. Open an earned achievement, pin it, then share it.
  *Should:* Badges are clear at this size, earned ones show their date, pinning shows it at the top, and the share image opens the phone's share sheet.

- [ ] **Build an avatar**
  1. Profile › tap your picture › Avatar.
  2. Change the skin tone, hair, clothes and pose, then Save.
  3. Close Forge fully and open it again.
  *Should:* The avatar is drawn sharply on Home, Profile and the status window, the controls are easy to tap, and it is still there after reopening.

- [ ] **Progress photo session**
  1. Health › More health › Progress photos › "Start photo session".
  2. Take a front photo with the camera, check the outline, then save.
  3. Open "Compare photos" once there are two sessions.
  *Should:* The camera opens and the photo is saved to the private timeline. Comparison works side by side and with the slider, and nothing is uploaded.

- [ ] **Exercise guide and muscle map**
  1. Open an exercise such as Bench Press (Barbell): watch the Demonstration, then tap "Search YouTube".
  2. Training › Muscle map: tap a muscle on the front and on the back.
  *Should:* The drawing animates smoothly (it stays still with Reduce Motion), YouTube opens outside Forge, and each muscle shows its weekly sets, exercises and when you last trained it.

- [ ] **Games while resting**
  1. During a workout, tick a set so the rest timer starts, then tap "Play while resting".
  2. Play a game until rest ends, then tap "Back to workout".
  *Should:* The rest timer stays visible while you play, rest ending is announced, and the workout is exactly as you left it.

- [ ] **Turn progression off**
  1. Profile › Progression: turn off Level and XP, Attributes, Exercise mastery and Achievements.
  2. Look at Home and finish a short workout.
  *Should:* Home and the workout summary look like Forge 1.3 with no empty boxes, and turning the switches back on brings everything back.

### Training (1.5)

- [ ] **Replay the app tour**
  1. Profile › Help & about › "Show the app tour".
  2. Go forward with Next and back once with Back, then start it again and tap Skip.
  3. If you use VoiceOver or TalkBack, go through two steps with it on.
  *Should:* Each highlighted control is fully visible, never under the notch, the home bar or the tabs. The tour switches the real tabs, Skip ends it straight away, and a screen reader reads each step and reaches Next and Skip.

- [ ] **Build a plan with the muscle map**
  1. Training › Build a plan › "Recommended for me".
  2. Answer the questions. On the muscle map, tap a muscle on the front and one on the back; make one Priority and one Extra emphasis.
  3. Compare two split cards, pick one, and save the plan.
  *Should:* Each muscle is easy to hit with a finger and the right one lights up. Split cards are readable without zooming, and after saving, Training shows this week from the new plan.

- [ ] **Premade plan with your own versions**
  1. Training › Build a plan › "Start from a premade plan", and pick a Push / Pull / Legs plan.
  2. Tap Push A, preview two other versions in the sheet and choose one. Save the plan.
  3. Open the same plan in the premade library again.
  *Should:* The version sheet scrolls smoothly and shows each version's exercises. Your saved plan uses the version you chose, and the library plan is unchanged.

- [ ] **Training dashboard**
  1. Open the Training tab and tap a few days in the week strip, including a rest day.
  2. Use Preview, then Edit, then Start workout on today's workout.
  *Should:* The week strip fits the screen without sideways scrolling; done, missed, rest and moved days look different; on a rest day Training offers recovery instead of a workout; every button is easy to tap.

- [ ] **Swap an exercise for today**
  1. In a workout from a saved routine, tap ⋯ on an exercise › "Replace exercise".
  2. Read the reasons, pick a close equivalent, then choose "Only today". Finish the workout.
  3. Start the same routine again.
  *Should:* Close equivalents and same-muscle options are listed separately, each with a reason. The routine still has the original exercise, and each exercise keeps its own history.

- [ ] **A missed workout**
  1. With a plan active, leave a planned workout undone until the next day.
  2. Open Training and choose "Do it today" (or "Shift my plan").
  *Should:* Only the missed workout is offered, never a rest day. The moved workout shows a dashed ring on its new day, and your streak is not broken by rest days.

- [ ] **A progression suggestion**
  1. Finish a workout where every working set of one exercise reaches the top of its rep range.
  2. Start that exercise again, read its suggestion, then tap "Use suggestion".
  *Should:* More weight waits for Use: your sets keep the last numbers until you tap it, and the suggestion says why. A suggestion that keeps the weight (one more rep, a few more seconds) or lowers it is already in your sets and the dock, with "Not today" to go back to last time. Nothing in your routine changes by itself.

- [ ] **A plank with the hold timer**
  1. Add a plank (or any timed exercise) to a workout and tap Hold in the dock.
  2. Get into position during the 3-second count, hold, then tap Stop.
  *Should:* The clock starts after the count, a target fills the bar (with a sound and buzz when reached, if they are on), and Stop logs the time held on that set and starts the rest.

- [ ] **Close Forge mid-set**
  1. During a workout, type a weight and reps for a set, then straight away swipe Forge away in the app switcher.
  2. Open Forge again.
  *Should:* The workout is still in progress with the numbers you typed, and the other sets are as you left them.

- [ ] **One switch for game features**
  1. Profile › Progression: turn off "Game features".
  2. Look at Home and Training, and finish a short workout.
  *Should:* No XP, levels, ranks or achievements appear anywhere, with no empty boxes. Turning it back on brings everything back as it was.

### Forge 1.6

- [ ] **Update from 1.5.1**
  1. Before updating, note your calorie target, your level and XP, and how your Home looks.
  2. Open the installed app, wait for "Update ready" and tap Restart.
  3. Look at Home, Nutrition and Profile.
  *Should:* Your calorie and macro targets, level and XP are the same as before. A Home you arranged looks exactly as it did; a Home you never changed shows the new layout, and Edit Home can add steps, sleep or water back.

- [ ] **Log a workout with the bottom bar**
  1. Start a workout. Type a weight and reps for a set and tick it, then tap "+ Set" in the bottom bar.
  2. On an exercise with a suggestion, compare the suggestion, the set row and the bottom bar, then tap Use.
  3. Add a timed set (a plank), tap Hold, and Stop after the beep.
  *Should:* The suggestion, the row and the bottom bar show the same numbers, the weight only goes up after you tap Use, "+ Set" adds a set without scrolling, and the hold timer gives a short get-ready count, beeps at the target time (and buzzes, where the phone allows), and Stop logs the time held.

- [ ] **Search and log food with the phone keyboard**
  1. Nutrition › Diary › search. Type "chiken brest", then "150 g rice", then a food you logged before.
  2. Log one with the + on its row, and delete it from the diary, then tap Undo.
  *Should:* The typo still finds chicken breast, the amount is filled in from what you typed, the + logs the amount you used last time, and Undo brings the entry back. The keyboard never covers the results.

- [ ] **Scan a barcode with the camera**
  1. Nutrition › Diary › scan. Allow the camera.
  2. Scan a packaged food, then a shop's own price label or a coupon if you have one.
  *Should:* A known product opens with its label values and its source named. A shop or coupon code gets a clear screen to search or type the label instead of a failed lookup.

- [ ] **Weekly check-in**
  1. After a week of logging and at least three weigh-ins, open Nutrition › Weekly check-in.
  2. Read the estimate and suggestion, then tap "Keep current" (or Apply).
  *Should:* Nothing changes until you tap a button, a suggestion moves calories by at most 150 kcal, and the numbers fit the screen without zooming.

- [ ] **Steps and sleep from the Health tab**
  1. On a day with nothing logged, tap the Steps tile.
  2. Go back and tap the Sleep tile.
  *Should:* Steps opens with the entry ready and the number keyboard up, and the Save button stays above the keyboard. Sleep opens the log sheet straight away.

- [ ] **Import an Apple Health export (iPhone)**
  1. In the Health app: your picture › Export All Health Data, and save export.zip to Files.
  2. Forge › Health › Import › Apple Health export: choose the file, read the preview, import.
  3. Import the same file again.
  *Should:* The file is read without the app freezing, the preview counts what will be added, and the second import adds nothing new. Your own entries are unchanged.

- [ ] **Share a workout with a friend**
  1. Open a saved workout › Share, and send it as a file or a text code through Messages.
  2. On the other phone, open the file or paste the code in Forge.
  *Should:* The other phone shows a preview and adds a new copy; nothing of theirs is overwritten, and no account is needed.

- [ ] **Exercise demonstrations**
  1. Open an exercise with an illustration (Bench Press) and watch it.
  2. Turn on Reduce Motion in the phone's settings and open it again.
  3. Open one with a video link and tap it.
  *Should:* The two pictures cross-fade smoothly, stay still with Reduce Motion on, and the video loads only after you tap it, labelled "not reviewed by Forge".

### Offline and data

- [ ] **Use it without internet**
  1. Turn on Airplane Mode.
  2. Close Forge fully, then open it from the home screen.
  3. Log a set or a glass of water. Turn Airplane Mode off.
  *Should:* Forge opens and works normally offline, and what you logged is still there afterwards.

- [ ] **Export a backup**
  1. Profile › Export & import › "Full backup (JSON)".
  2. On iPhone choose "Save to Files"; on Android it downloads.
  *Should:* A file named forge-backup-<date>.json is saved where you can find it again.

- [ ] **Restore the backup**
  1. Without deleting anything: open the Forge link in a normal browser tab (on iPhone, Safari keeps separate storage from the home screen app, so it starts empty).
  2. On the welcome screen tap "Restore from a backup" and pick the file.
  *Should:* Your profile, workouts, food and settings appear in that tab. Your installed app is untouched.

- [ ] **Install an update**
  When "Update ready" appears above the tab bar, tap "Restart".
  *Should:* Forge restarts on the new version (Profile shows the version number), Home says what’s new once, and all your data is still there.

- [ ] **Still there days later**
  Leave Forge unopened for three or more days, then open it.
  *Should:* Everything is still there.
(node:3802) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///home/user/ferrebeejayden.github.io/forge/src/data/deviceChecks.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /home/user/ferrebeejayden.github.io/forge/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)

## Things a web app can't do on iPhone (expected, not bugs)

- **No sound or vibration while the phone is locked or Forge is in the background.** iOS pauses
  web apps there. The rest timer keeps the right time and catches up when you come back; note in
  the checklist whether you got any alert.
- **No Apple Health access.** Health data has to be entered in Forge, or imported from a file
  (Profile › Health connections).
- **Storage belongs to the installed app.** Deleting the home screen icon deletes its data.
  Export a backup first (Forge reminds you every couple of weeks).
- **Camera permission** for the barcode scanner may be asked again each time you open the
  scanner in the installed app.

## When you're done

Share the results from the app (or this page with notes) and they can be turned into fixes.
Anything marked **Problem** becomes a bug to fix; anything that was confusing goes on the list
of usability improvements.
