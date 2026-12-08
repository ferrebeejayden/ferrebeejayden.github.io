# Rest-time games

Forge has four small games you can play while a rest timer runs: **Snake**, **Plate Merge**,
**Memory match** and **Reaction**. They are optional, work offline and never get in the way
of logging a workout.

> Games are just for fun. They earn no XP, levels, achievements, streaks or rewards of any
> kind, and nothing in progression reads them. The only thing kept is a best score for each
> game, on this device.

## 1. Where to find them

- **Entry.** While a rest timer is running, the rest timer panel on the workout screen shows a
  small **Play while resting** button under the time. It is not shown when no rest is running,
  once the rest is over, or when games are turned off.
- **Setting.** Workout settings → Rest-time games → **Games while resting** (on by default).
  It is stored as `preferences.progression.minigames`. Turning it off hides the button, and the
  games screen shows "Rest games are off" if it is opened another way.
- **Route.** `/workout/games` (`GAMES_ROUTE` in `src/features/games/gate.ts`). It is a
  full-screen modal pushed *on top of* `/workout`, so the workout screen stays mounted
  underneath: its scroll position, typed values and open panels are exactly as you left them.
- **Leaving.** "Workout" (top left) or "Back to workout" goes back. The grid button (top right)
  opens the list of games. Leaving pauses Snake and cancels a Reaction countdown; Plate Merge and
  Memory match simply wait where you left them.

## 2. The games

| Game | How to play | Controls | Best score |
| --- | --- | --- | --- |
| Snake | Eat, grow, don't hit the walls or yourself. 15 × 15 board. Starts on your first turn; speeds up from 165 ms to 85 ms per step as you score. | Swipe on the board, the on-screen arrow pad, or arrow keys / WASD. Space or P pauses, Enter starts again after a crash. | Highest score |
| Plate Merge | Slide every plate on a 4 × 4 rack. Two matching plates join into one twice as heavy (1.25, 2.5, 5 … 640). Reach 640 to win, then keep going if you like. | Swipe on the rack, the arrow pad, or arrow keys / WASD. | Highest score |
| Memory match | Turn two cards per move to find eight pairs of fitness icons. A missed pair turns back after a moment, or straight away when you turn the next card. | Tap a card. | Fewest moves |
| Reaction | Tap to start, wait for the panel to change colour, then tap as fast as you can. A tap before the change (or within 90 ms of it) counts as too early. | Tap anywhere on the panel. | Fastest time (ms) |

The rules are pure functions in `src/features/games/<game>/logic.ts` (no React, no timers, no
storage). Each game state carries its own seeded random number generator
(`src/features/games/rng.ts`, mulberry32), so a game started from the same seed always plays out
the same way, which is what the tests rely on.

"Plate Merge" is Forge's own name and art: round weight plates on a rack, coloured from the
current theme.

## 3. The rest timer stays in charge

- **Always visible.** A rest bar sits at the bottom of the games screen with the time left,
  the next set, −30 / +30, Skip and pause/resume (tap the time). It is the same timer as on
  the workout screen; the games screen just shows it.
- **Rest over.** When the rest ends the bar turns into "Rest over — Back to workout" (with
  the overtime when count-up is on). The game is not stopped or covered, and the app never
  navigates on its own. The normal end-of-rest alert (sound, vibration, notification) still
  fires as it always does.
- **Independent.** Games never write to the rest timer or the workout draft:
  - `src/features/games/store.ts` (the games store) does not import the timer or workout
    stores at all;
  - only `GameRestBar.tsx` touches the timer, through the same actions the workout screen uses;
  - the route only reads whether a workout draft exists;
  - the rest timer panel imports nothing from the games apart from the tiny `gate.ts`, so the
    games code is loaded only when you open them.
  `tests/games.test.ts` checks all of this, including a test that plays for 25 simulated
  seconds and confirms the timer and the stored draft did not change.

## 4. Battery and performance

- **Nothing runs when you can't see it.** `useGameVisible()` combines screen focus with app
  state (`AppState` on native, `document.visibilityState` on the web). When the games screen
  is hidden, the app is in the background or you go back to the workout, Snake's step timer
  stops, Reaction's countdown is cancelled and Memory settles a missed pair at once. Snake
  pauses itself and stays paused until you resume.
- **Only what's needed.** Snake runs one interval while playing and none when paused, not yet
  started or over. The turn-based games have no timers at all. The rest bar redraws once per
  displayed second, lined up with the second boundary, and not at all while the timer is
  paused or finished.
- **Light drawing.** Snake is one SVG with the checkerboard as a single path and the body as
  a single stroked path. Plate Merge and Memory are plain views. Plate slides are a short CSS
  transition on the web and are turned off with Reduce motion. There is no audio.
- **Rare storage writes.** Game state is kept in memory only (`useGames`), so it survives going
  back to the workout and returning, but not a full app restart. The only write is the best
  scores (`kv` key `games.best`), and only when a best actually improves.

## 5. Accessibility and layout

- Every control has an accessible label; the Plate Merge rack and Memory cards describe their
  contents, and the rest bar's time button reads the time left, the next set and what tapping
  does.
- Buttons are at least 44 pt. The arrow pad reacts on press-in, so quick taps are not lost.
- Haptics follow the app's haptics setting (native only); Reduce motion turns off the plate
  slide and merge pulse.
- Colours come from the current theme (`src/features/games/colors.ts`), with contrast checked
  for every theme in the tests.
- Phones (360–430 pt wide) put the board above the controls, sized to fit one-handed use.
  Wide screens (tablet landscape, desktop) put the scores and controls in a column beside the
  board.

## 6. Tests

- `tests/games.test.ts`: logic for each game (moves, merges, collisions, matching, early taps,
  determinism), pause/resume/suspend, best scores (only written on improvement), the settings
  switch, the entry gate, the rest bar tick timing, colour contrast, and the independence
  checks above.
- `e2e/games.cjs`: browser test against a PWA build.

  ```sh
  EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out /tmp/forge-dist
  node e2e/games.cjs /tmp/forge-dist            # 390 × 844 and 412 × 915
  node e2e/games.cjs /tmp/forge-dist --viewports small,tabletLandscape --shots /tmp/shots
  ```

  It logs a set, opens the games from the rest timer, plays each game, and checks that the
  timer keeps counting while Snake runs and while it is paused, that the workout's sets, typed
  values and scroll position are unchanged on return, that the paused game is still there,
  and that "Rest over — Back to workout" appears without navigating. Screenshots are in
  `docs/screenshots/phase10/games/`.

These runs use Chromium's device emulation only; they have not been checked on a physical
phone or tablet.
