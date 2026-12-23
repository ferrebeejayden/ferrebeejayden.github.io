# Forge release notes

The same notes appear in the app under Profile › Release notes, and once on Home after an
update. Every release gets an entry here and in `src/data/releases.ts` (tests/release.test.ts
checks that both match `package.json`). How to cut a release and how to roll one back:
[docs/12-RELEASES-AND-ROLLBACK.md](docs/12-RELEASES-AND-ROLLBACK.md).

## 1.8.0 (2026-12-23)

Accounts, sync between your phone and computer, and faster daily logging.

- Accounts, if you want one: create an account with your email and a password, confirm it from the
  email, reset a forgotten password, change your email or password, and delete the account. Forge
  keeps working without an account, exactly as before. This copy of Forge shows accounts once its
  server is set up; until then everything stays on this device.
- With an account, your data syncs between your phone and your computer. Everything is saved on the
  device first, so logging a set at the gym never needs a connection; it syncs when you're back
  online. Home and Account show where you stand: Saved, Saved offline, Syncing, Up to date or Sync
  failed.
- Signing in on a new device downloads your data with your settings and your Home layout, and sends
  nothing until the download is complete, so the new device's defaults never replace your settings.
  If this device already has data, you choose whether to combine it with your account or use your
  account's. One device never mixes two accounts: someone else's data has to be removed (after an
  optional backup) before another account can sync here. Signing out with "remove data" erases this
  device's copy completely, photos included, and says first what isn't in your account.
- Changing your password or deleting your account always asks for your current password. An account
  without one (from the earlier email-code sign-in) gets an email link to set it.
- Apple Health through Shortcuts: with an account, your iPhone can send each day's steps (and
  optionally sleep and weight) to Forge automatically. Sending the same day again replaces it and
  never adds to it, and a zero (Health hadn't got the numbers yet) never replaces a real number.
  Account › Apple Health walks you through the shortcut.
- A new Home for new installs: today's workout, calories and macros, then steps, water, sleep and
  weight. Your level stays in a small line at the top. Your own Home is not changed; pick Daily
  essentials in Edit Home to try it.
- Quick log for any day: food, water, weight, steps and sleep for today, yesterday or an earlier
  day. A new Steps sheet enters, corrects or clears a day's steps, with Undo. Steps from your own
  entries, Apple Health and imported files are never added together: one source counts for each day.
- Water and step goals are optional, and new installs start without them. Your saved bottles are one
  tap away on Home. Water, steps and sleep have 30-day and 12-month views, and days with nothing
  logged show as missing, never as zero.
- Sleep that crosses midnight counts for the morning you woke up. Weight: the Home tile has a + to
  weigh in, and the weight screen explains day-to-day ups and downs against the trend.
- Nutrition: Repeat yesterday (or another day) shows how many items and calories it will add first,
  and can be undone. Move an entry to another day. A saved meal opens so you can adjust it before
  logging. Online food search runs only when you tap search, and credits Open Food Facts.
- Training: a plan you build yourself can repeat until you stop it. Save machine settings (seat,
  backrest, cable height, grip, attachment) per gym while building a workout. Pause and resume a
  workout; the rest timer pauses with it. Finishing a workout left open for hours asks when it
  really ended.
- Fix: saving goals no longer sets 10,000 steps when you hadn't chosen a step goal.

Data: No database changes (still v12). Workouts, history, records, saved workouts, plans, settings,
achievements, your look, your Home and your water, step, calorie and macro targets are kept exactly
as they are. Nothing is sent anywhere unless you create an account and sign in.

## 1.7.0 (2026-12-19)

A training engine that builds your week as one program.

- Generated plans build the week as one program. On five days, Upper and Lower complement Push, Pull
  and Legs: Upper leads with a flat press and Push with an incline press, Lower with a squat and
  Legs with a hinge, so each muscle is trained two different ways, and no exercise repeats in the
  week.
- Why this exercise? Tap an exercise while reviewing a built plan to see its job in the workout,
  what made it the pick, and where else that muscle is trained in the week.
- Lock an exercise from the same sheet. Rebuilding the plan always keeps it, in the workout you
  locked it to, even when time is short. A lock that can't fit (on your avoid list, or needing
  equipment the plan doesn't use) is named in the plan's reasons.
- Changing an answer keeps your exercises. A plan rebuilt from your current one keeps the exercises
  you already do wherever they still fit, including ones you swapped by hand, so you keep building
  on the same numbers. Tap Pick fresh exercises when you want new ones.
- A new plan built from your current one replaces a lift that has stopped improving (six or more
  workouts over at least four weeks with no gain) with a related exercise, and says which.
- Your stars and your history count: starred exercises and lifts you've logged often are preferred,
  but never forced past your equipment or your avoid list.
- Less repetition inside a workout: a second exercise for a muscle is a different movement where
  your equipment allows, such as a preacher curl after a cable curl, a lying leg curl after a seated
  one, or a seated calf raise after a standing one.
- Small, evidence-led preferences: exercises that load a muscle at long lengths (overhead triceps
  work, seated leg curls, straight-knee calf raises) get a slight edge in muscle-building plans, and
  a row next to a heavy leg day is seated or chest-supported to spare your lower back.
- The plan's description shows the same session length as the plan screens. Fixes: beginner leg days
  no longer get three glute exercises, and "the week's only direct exercise" for a muscle is only
  said when it's true.

Data: No database changes (still v12). Locks are saved with your training preferences. Workouts,
history, records, saved workouts, plans, settings, achievements, your look and any Home layout you
changed are kept exactly as they are. Plans you already saved are not rebuilt; the new engine
applies when you build or rebuild a plan. Nutrition calculations and calorie targets are unchanged.

How the engine works, the evidence behind it and its limits: [docs/training-engine.md](docs/training-engine.md).

## 1.6.0 (2026-12-16)

Honest calories, a Nutrition tab for every day, meal planning and a clearer Forge.

- Maintenance calories are worked out from your resting energy, a desk day, your steps above 2,500
  and the training you actually do now (not the plan you hope to follow), and shown with a likely
  range. Training you haven't told Forge about counts as none until you say.
- The weekly check-in compares what you logged with your weight trend, using complete days only. It
  suggests a change of at most 150 kcal and nothing changes until you apply it. When your logs
  clearly disagree with the estimate, the Targets screen says so. Automatic adjustment is optional,
  off by default, small and undoable.
- Your current calorie and macro targets are kept as they are. Setup no longer invents numbers: you
  can skip nutrition, and Targets asks for your body basics when it has nothing to work from.
- Nutrition has three views: Diary, Recipes and Plan. Search forgives typos ("chiken brest"),
  understands amounts ("150 g rice", "2 eggs"), remembers what you logged last time and logs it
  with one tap. Food names lead with what the food is, every source is labelled (USDA, Open Food
  Facts, your own), and deletes and edits can be undone.
- Plan your week from your recipes and preferences, with leftovers, a shopping list in real pieces
  ("2 onions", not cups), a pantry, and prices you enter yourself. Forge never makes up store
  prices.
- Training plans: every focus muscle now gets more than the plan without it, big lifts come before
  isolation work, small muscles keep a direct exercise, and a home plan never assumes a pull-up
  bar. Sets are counted one way everywhere, with direct sets apart from sets a muscle gets while
  helping.
- Today's workout shows the muscles it trains and its exercises, sets and time at a glance; a rest
  day previews what's next. A missed workout the plan has already come back round to is no longer
  offered.
- Logging a workout: the suggestion, the set rows and the bottom bar always show the same numbers;
  a suggestion that adds weight waits for you to tap Use. Timed sets have a hold timer, drop sets
  are one tap, "+ Set" sits in the bottom bar, and effort shows as "@2" unless you turn on the full
  column.
- Training: a new Training tab leads with building a plan or browsing premade ones. Move today's
  workout for today only or for every week. Star premade plans and workouts to find them under
  Favourites. An exercise's page opens with what you did last time and its demonstration.
- Strength charts draw one line per machine, so different machines are never compared as one. Tap a
  point to see that session's set and open the workout. Each exercise has a History tab.
- Workout history scrolls smoothly through years of workouts, searches as you type with exercise
  suggestions, and filters by dates, exercise, workout and records. Exercises renamed in 1.5 show
  their current name, and the old name still finds them.
- Health: your own water goal and containers, choose what the Health tab shows, step averages by
  week, month and 90 days, a mobility, stretching and yoga log kept apart from cardio, measurements
  of your own with units and sides, overlapping sleep entries handled, and no weight trend from
  fewer than five weigh-ins.
- Import an Apple Health export file (export.zip or export.xml) with a preview first. Importing
  again doesn't duplicate and never touches your own entries. Live Apple Health sync needs the
  iPhone app; the web version doesn't claim it.
- Reminders say what your device really allows. On the web, due reminders wait on the Health tab,
  and you can add them to your calendar with a file.
- Your data: restore a backup by category or replace everything, with a preview and undo; export
  progress photos as a ZIP and optionally include them in a backup; share a workout or plan as a
  file or text code, no account needed. Spreadsheet exports are protected against formula tricks.
- Progression: new users start at Level 1 with what earns XP and a link to log each one, and Home
  has daily quests. Step and sleep XP is judged by the goal you had that day, and from 17 December
  a day needs at least 5,000 steps or a night of 6 h 30 min or more, so a token goal can't pay out.
  XP you've already earned is kept.
- Profile is a character sheet with your level, attributes and achievements. Home starts with a
  layout for your main goal; a Home you've arranged is never changed.
- If you never changed your Home, it moves to the new layout: your status, today's workout, daily
  quests, calories, weight and the week. Steps, sleep and water are on the Health tab, and Edit
  Home puts any of them back.
- Exercise demonstrations: 98 exercises now have checked start and end illustrations that
  cross-fade (no fade with reduced motion), with credits for each. 37 exercises also link to a
  YouTube video that loads only when you tap it. It is labelled "not reviewed by Forge" because
  nobody has watched it yet, so follow the written steps if they differ.
- Smaller things: a 12- or 24-hour clock setting, gentle notes on unusual numbers and a clear
  refusal of impossible ones, chart axes that read like the rest of the app, a proper page for
  broken links, and the AI assistant and sync say plainly when this copy of Forge doesn't have
  them.

Data: Database v12 adds goal history (so changing a step, sleep or water goal never rewrites
past days) and tables for routines, bookmarks, nutrition days, prices and the pantry. Workouts,
history, records, saved workouts, plans, settings, achievements, your look and any Home layout
you changed are kept exactly as they are. Your calorie and macro targets are not changed by the
update.

## 1.5.1 (2026-12-15)

Plans that start when you build them, and workouts that fit your time.

- Finishing the plan builder now starts your plan: pick a start date (today by default) and tap
  Activate. Training shows today's workout straight away, the week and calendar fill in, and
  Home gets a Today's workout card you can remove. Save as draft is still there, and a saved
  draft on Training offers to activate it.
- If another plan is active you're asked whether to pause or replace it. Nothing is overwritten
  without asking, and completed workouts stay either way.
- The weekdays you choose are kept. A plan built for Tuesday, Wednesday, Thursday, Saturday and
  Sunday keeps each workout on its day through the review and after activation, whichever day
  your week starts on.
- Plans repeat until you stop them, in blocks with deloads, or end after 4, 6, 8 or 12 weeks or
  a length you choose.
- Generated workouts are sized for you: a weekly and per-session workload budget for your
  experience and time, about 12 working sets in an hour for beginners, at most 2 chest movements
  a session for beginners and 3 for others, assisted or machine options instead of strict
  pull-ups and dips for beginners, and heavy barbell lifts kept a rep or two from failure.
  Experienced lifters who choose high volume still get it.
- Focus muscles get their extra sets by moving them from other work, not by making the week
  longer, and the plan says where they came from. The weekly breakdown shows direct sets apart
  from the sets a muscle gets from exercises where it only helps.
- Volume and effort are separate choices. Set sets per exercise, rep ranges for compound and
  isolation lifts, reps in reserve, rests and warm-ups yourself, or leave them automatic. The
  "Two hard sets per exercise" style is one tap, never the default.
- Workout times are shown as a range everywhere (for example 45–55 min) and count reps,
  one-sided work, timed sets, warm-ups, set-up and rests. Generated workouts keep the top of
  that range within 5 minutes of the time you chose.
- Tell the builder exactly what's there: an adjustable bench, leg press, hack squat, pec deck,
  leg curl and leg extension machines, a cable station, Smith machine, plate-loaded chest press,
  assisted pull-up machine and, for training at home, a pull-up bar. Save it to your gym, or set
  a different place for one workout. "Home dumbbells" now means dumbbells and a bench, as it
  says.
- Compare the versions of a premade workout (focus, equipment, difficulty, time, sets and why it
  fits), save one as your own, or switch the version on your active plan.
- Swaps follow your equipment answers when no gym is set up, your experience, your exercises to
  avoid and a workout's own place, and close matches now always share a main muscle.
- 90 exercises now have start and end illustrations from Everkinetic (CC BY-SA 4.0, credited
  under each image and in About › Data sources), including 16 of the 20 most popular. The
  others keep their drawing and written steps. No video is shown as a demonstration unless it
  has been checked, and none could be yet.
- During a workout the next set stays in view above the rest timer, which shows last time's
  numbers for it. Notes and machine settings are a tap away and save as you type, and a machine
  at another gym no longer takes its suggestion from the first gym's machine.
- The app tour now explains your status window (level, attributes and exercise ranks come only
  from what you log; rest days and recovery breaks never break a streak; games give no XP) and
  Strength progress. Replay it from Profile › Help & about › Show the app tour.
- Smaller fixes: the selected option in a choice is outlined as well as coloured, the first-run
  welcome is centred on wide screens, the sidebar shows the current page in bold, and filter
  chips no longer cut off at the screen edge.

Data: no database changes (still v11). Workouts, history, records, saved workouts, plans and
drafts, settings, achievements, your look and any Home layout you changed are kept exactly as
they are; a draft saved in 1.5.0 stays a draft until you activate it. Nutrition calculations
and calorie targets are unchanged.

## 1.5.0 (2026-12-15)

Guided plan builder, a Training dashboard and smarter swaps.

- A shorter setup: about you, body basics, goals, daily activity and an optional look, then
  straight to Home. Your training plan is built later, from the Training tab, when you're ready.
- A short app tour on first run dims the screen and highlights the real controls on Home,
  Training, Nutrition, Health and Profile, then invites you to create your first plan. Skip it
  any time and replay it from Profile › Help & about. Updating from 1.4 doesn't send you through
  it.
- A guided plan builder with three ways in: built for your answers, a premade plan you adjust,
  or your own from scratch. It reuses answers you've already given and can remember new ones.
- Tell it your days (1 to 7), session length, experience, goals, equipment, machines or free
  weights, volume style, exercises to avoid and any cardio or mobility you want. A front and
  back muscle map lets you mark 18 areas as a priority or for extra emphasis.
- Split cards for every number of days compare real numbers built from your answers: sessions,
  how often each muscle is trained, session length, weekly sets, recovery, advantages and
  trade-offs. One is suggested for you, with the reasons; none is presented as best for
  everyone. Seven days means training plus easy active-recovery days, never seven hard sessions.
- Each day of a plan (Push A, Pull A…) has versions to choose from: preview them, swap
  exercises, change sets, reps, effort, rest, warm-ups and notes, or let Forge fill every day.
  Everything is saved as your own copy; the premade plans never change.
- A bigger premade library: 84 workouts and 25 plans, including 10 Push, 12 Pull and 12 Legs
  versions that are checked to be genuinely different, plus upper, lower, full body, single
  muscle, strength, athletic, home and bodyweight options.
- Smarter swaps: alternatives are split into close equivalents (the same movement on other
  equipment) and same-muscle options (a different movement), each with a short reason. They
  respect your gym's equipment, equipment marked as not available today, exercises you've hidden
  and your favourites. Swap for today only or save it into the workout; each exercise keeps its
  own history and records.
- The exercise library gains breathing and safety notes for every exercise, your own notes, a
  movement filter, and hide or unhide. Demonstrations are Forge's own drawings or a clearly
  labelled YouTube search; no unverified video is presented as a demo.
- Your week: moving a workout now survives plan edits and shows as rescheduled, missed workouts
  offer do it today, skip and continue, or shift the plan, a rotation can wait for your next
  workout, a day can hold two sessions, and plans can be duplicated or archived. Rest days are
  never missed.
- The Training tab is now a dashboard: a week strip, today's workout (or a rest or recovery
  day), weekly progress, strength progress for lifts you choose, recent workouts, and links to
  your plan, workouts, explore plans, the exercise library, history and analytics.
- During a workout each exercise shows its rep range, effort (RIR) and rest, and suggestions for
  next time are only applied when you tap Use. Every suggestion says why, for weight, reps,
  bodyweight, time and distance.
- The coach notices a lift that keeps going badly, high volume while recovery is low, muscles
  that are under-trained and a weekday you keep missing, and suggests options. It never changes
  your plan or weights for you.
- Analytics: date ranges, plan adherence, workout length, direct and secondary sets per muscle,
  estimated 1RM always labelled as an estimate, and charts that don't compare different machines
  or load types as if they were the same.
- One switch in Settings › Progression turns all game features (levels, ranks, achievements,
  games) off. An improvised workout can be saved as a new workout or into an existing one.

Data: Adds five optional fields: hidden exercises, equipment that isn't available at a gym,
where a moved workout was first planned, archived plans and the plan builder answers you chose
to remember. Workouts, history, records, saved workouts, plans, settings, achievements, your
look and any Home layout you changed are kept exactly as they are. Nutrition calculations and
calorie targets are unchanged.

## 1.4.0 (2026-12-08)

Personal progression, the System look, avatars and exercise guides.

- Personal progression: an overall level earned from real training: workouts, working sets,
  following your plan, records, beating last time, cardio, weekly targets, habits, sleep and
  step goals, recovery check-ins and planned rest. Your existing history counts from the start.
  XP is worked out from what you logged every time, so editing or deleting a workout adjusts it
  and nothing counts twice.
- It rewards steady, sensible training: planned rest days never break a streak, and nothing
  rewards training every day, very low calories, extra water or training through injury. Start a
  recovery break when you're injured or ill. Levels describe your practice, not your health.
- Five attributes (Strength, Endurance, Consistency, Mobility and Recovery habits), each with
  its level, recent gains, a history graph, how it's calculated and how to raise it.
- Exercise mastery: every exercise you train has a mastery level and a rank from E to S, on the
  exercise screen and in Exercise ranks. Equipment variants such as barbell and dumbbell bench
  press are mastered separately. Ranks reflect practice, not strength standards.
- Achievements: an original badge collection with five tiers, pinning, upcoming milestones with
  honest progress, and share images.
- Workout summary: XP by source, level, attribute and mastery changes, achievements and the next
  milestone. A short level-up card appears after the workout is saved and never blocks you (no
  animation with reduced motion). During a workout, a small trophy marks a record set.
- The System look: deep midnight panels, icy blue accents, glass surfaces, a display font for
  numbers and subtle effects. Choose it in setup or Appearance. Panels, glow, type and effects
  are now style options for every look. Your current look is kept.
- Home: a status window with your avatar, level, rank and attributes, compact or expanded, on
  new and untouched Homes. A Home you arranged yourself is kept and offers it once. New optional
  widgets: avatar, each attribute, exercise ranks, achievements, next milestone, XP this week,
  muscle activity and weekly challenges.
- Custom avatar: an original figure drawn on your device, with skin tone, face, eyes, hair and
  colour, facial hair, build, gym clothes, shoes, extras, pose and background. A photo, initials
  or nothing still work.
- Progress photos: a schedule (weekly, every two weeks, monthly or custom), front, side and back
  with pose outlines, a private timeline, and side-by-side or slider comparison with your
  weight. Photos stay on your device and are never analysed.
- Exercise guides: setup, steps, cues, common mistakes, muscles and alternatives for all 978
  built-in exercises, animated drawings for 310 of them, a clearly labelled YouTube search, and
  your own video links per exercise or machine. The library filters by muscle, equipment, type,
  difficulty, your gym, favourites and recent.
- Muscle map: front and back. Tap a muscle for weekly sets, how often you train it, exercises,
  records and when you last trained it. It shows training activity, not muscle growth.
- Games while resting: four small offline games beside the rest timer, which stays visible. They
  never earn XP and can be turned off.
- Friends, when your group's server is set up: choose what progression to share, friend
  profiles, compare, opt-in leaderboards (consistency, improvement, plan completion, mastery and
  workouts) and progress challenges. Health, nutrition, weight and photos are never shared.
- Settings › Progression turns levels, attributes, mastery, achievements, level-up animations,
  games and progression on Friends on or off. Nutrition calculations and your calorie targets
  are unchanged.

Data: Adds a table for achievements and optional fields for progression settings and video
links. Workouts, food, history, calorie targets, your look and any Home layout you changed are
kept exactly as they are; a Home you never changed gets the status window first.

Friends group owners: apply the new server migration before turning on progression sharing
(docs/10-FRIENDS-AND-BACKEND.md). How the progression numbers are worked out:
[docs/13-PROGRESSION.md](docs/13-PROGRESSION.md).

## 1.3.0 (2026-12-08)

Simpler on phones, your own look and corrected calorie estimates.

- Every tab is reorganised for phones. Home shows your greeting, picture, steps, sleep, water
  and weight; everything else is an optional widget. Training starts with today's workout,
  Nutrition with eaten vs target, Health with today's steps, sleep, water and weight, and
  Profile with you, your goals and settings. Nothing was removed: features moved to the tab
  they belong to (see docs/qa/phase9.1.md for where each one went).
- Home editing works like a phone home screen: long-press or Edit Home to add, remove, drag,
  resize and switch between minimal and detailed widgets, with Undo and Restore default.
- Appearance: the new default is Graphite, a neutral dark look with a restrained blue accent.
  Choose from 11 looks or set your own accent, secondary, background and card colours, light,
  dark or true black, corners, borders, spacing, text size, motion, navigation and widget style,
  with a live preview. Colours are adjusted when needed so text stays readable. Your current
  theme is kept.
- Corrected maintenance estimate: by default it is now resting energy (Mifflin–St Jeor) × one
  activity level. Forge 1.2 added walking and training on top of a lifestyle factor that already
  includes them, so it was too high (for example 3,061 instead of about 2,940 kcal). Lifting six
  days a week no longer means "very active" on its own, and you can pick your level. A detailed
  breakdown is still there if you choose it. Details and references:
  [docs/nutrition-calculations.md](docs/nutrition-calculations.md).
- Calorie targets: maintenance, −100, −200, −300, −500, your own deficit, a small surplus or your
  own surplus, each with the expected weekly change.
- Several goals now work together: calories follow your body-composition goals, protein follows
  the goal that needs most (about 1.6–2.2 g per kg when you lift), fat stays in a healthy range
  and carbs fill the rest without taking over.
- Your saved targets don't change. If the new estimate is noticeably different, "Review your
  targets" shows both side by side; nothing changes until you choose.
- Profile picture: initials on a colour you pick, or a photo that stays on this device.
- Sunday or Monday week start now applies to every calendar, weekday picker and weekly summary.
- A clearer first-run setup: welcome, goals, look, optional picture and a short plan, finishing
  with Get started.
- Tighter layout on phones: a slimmer tab bar and less padding. A fix for the empty band under
  the navigation in the installed iPhone app (checked in emulation; still to be confirmed on the
  phone). New app icon.

Data: adds a few optional fields for appearance, profile picture and how maintenance is
estimated (migration 9). Workouts, food, history, saved targets, your theme and any Home layout
you changed are kept exactly as they are; a Home layout you never changed moves to the new,
simpler Home.

## 1.2.0 (2026-12-07)

Redesign, training plans and a smarter setup.

- A new look: eight themes (Forge Original, Midnight Blue, Ember, Monochrome, Royal Purple,
  Crimson, Light and True Black) plus your own accent colour, all kept readable. Colours now
  mean something: muscle groups, macros and records each have their own.
- Bigger screens get real layouts: a sidebar on computers, an icon rail on tablets, and
  dashboards in two or three columns instead of a stretched phone screen.
- Plainer words: My workouts, Freestyle workout, Training plans, Workout collections, Workout
  history and Save workout for later.
- Home is yours to arrange: move, hide, resize or restore widgets, with new ones for goal
  progress, plan progress, supplements, yesterday and more. Today's workout shows its muscles,
  sets and time, with Start, Preview and Change.
- Training has today's workout, quick actions, your plan's week at a glance and workout cards
  with Start, Edit, Duplicate, Favourite and Share.
- Training plans: 17 ready-made plans and over 40 ready-made workouts that pick exercises for
  your equipment, a guided builder that makes a plan from your days, time and goal, and plans
  that follow fixed weekdays or a rotation.
- The workout builder puts exercises first and lets every set have its own weight, reps and
  effort (for example 70 lb × 6–8 at 1 RIR, then at 0 RIR), with workout-wide defaults, drag to
  reorder, bulk edit, A/B variations and live time and volume estimates. The plan shows during
  the workout, apart from last time's numbers.
- Set-up and Goals: choose up to three goals with one main goal, see trade-offs when goals pull
  against each other, and add a target weight, date, pace and training preferences. Everything
  stays editable; nobody has to redo set-up.
- Nutrition targets: a new editor with quick adjustments (−500 to +300 or your own), your own
  maintenance number if you know it, macros that always add up, and clear warnings when a
  choice is too aggressive. Maintenance is shown as a range, with what-ifs for more steps or a
  different training week that never change your targets.
- Fairer maintenance estimate: digestion and all of your steps are now counted, so estimates
  are usually higher than before (for example 2,885 instead of 2,489 kcal). Your saved targets
  don't change until you choose "Update targets"; weekly check-ins keep refining it from your
  logging.
- Workout summary: records with what they beat, a muscle map, a fair comparison with last time
  (deloads aren't called worse), a Very poor to Excellent rating, ways to save the workout for
  later or update a saved one without touching history, and a share image that leaves private
  details out unless you add them.
- Exercise library: drawings for every movement, equipment icons, favourites, recent and most-
  used lists, a My gym filter, more abbreviations in search (bp, ohs, lpd…) and photos for your
  own exercises.
- Health, Progress, Body, Profile and Settings are redesigned, and "i" buttons explain numbers
  and recommendations in plain language, without needing AI.

Data: adds a few optional fields for goals, preferences, favourites and plan schedules.
Existing workouts, history and targets are kept exactly as they are.

Under the hood: database migration v8 (additive only), shared layout and theme system
(src/ui/responsive.ts, components.tsx, tokens.ts), offline explanations
(src/core/explanations/), deterministic plan generator, and GitHub Pages safeguards so a branch
build can never publish source files at /forge/.

## 1.1.0 (2026-12-05)

Ready for everyday testing.

- The version number and build are shown under Profile, and the update notice says which
  version is waiting.
- After an update, Home shows what changed once. All release notes are under Profile ›
  Install & offline.
- Backup reminders: if you have never exported a backup, or the last one is more than two
  weeks old, Home offers to make one. "Not now" waits a week.
- Device testing checklist (Profile › Test Forge on this phone): tick off each check on your
  own phone and export the results.
- Report a problem (Profile): copies the version, build and device details with your
  description, ready to send.
- Safer rollbacks: if an earlier version of Forge is ever put back, it opens your data
  without changing it.

Data: no change to how data is stored. Updating keeps everything.

Under the hood: on iPhone, exports open the share sheet ("Save to Files"), which works more
reliably in the installed app than a download. `e2e/prod.cjs` checks the deployed site.

## 1.0.0 (2026-12-04)

First version on the web (build 20261205.155323-ebd5cb6 at
https://ferrebeejayden.github.io/forge/).

- Workouts with warm-up and working sets, rest timer, templates, programs, gyms and machine
  settings.
- Food logging with a built-in food database and barcode lookup, water, sleep, steps and body
  weight.
- Works offline and installs to the home screen on iPhone and Android.
- Full backup and restore; everything stays on your device unless you turn on an account.
