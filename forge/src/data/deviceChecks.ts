/**
 * The physical-device test plan (Profile › Check this device, and docs/11-DEVICE-TESTING.md).
 * Each check says how to do it and what should happen. Results are kept on the device only.
 * tests/deviceChecks.test.ts keeps the ids unique and the document in step with this list.
 */
export interface DeviceCheck {
  id: string;
  area: string;
  title: string;
  /** What to do (short steps). */
  how: string[];
  /** What should happen. */
  expect: string;
  /** Only relevant on this platform. */
  only?: 'ios' | 'android';
}

export const DEVICE_CHECKS: readonly DeviceCheck[] = [
  // ── Install ──
  {
    id: 'install-ios',
    area: 'Install',
    title: 'Install from Safari',
    only: 'ios',
    how: ['Open the Forge link in Safari (not Chrome or an in-app browser).', 'Tap Share (the square with an arrow), then "Add to Home Screen", then "Add".', 'Open Forge from the new home screen icon.'],
    expect: 'Forge opens full screen with no Safari address bar, and Profile › Install & offline says "Installed app".',
  },
  {
    id: 'install-android',
    area: 'Install',
    title: 'Install from Chrome',
    only: 'android',
    how: ['Open the Forge link in Chrome.', 'Tap "Install app" when Chrome offers it, or ⋮ › "Install app" / "Add to Home screen".', 'Open Forge from the new icon.'],
    expect: 'Forge opens in its own window without the Chrome address bar.',
  },
  {
    id: 'onboarding',
    area: 'Set up',
    title: 'Onboarding',
    how: ['In the installed app, tap "Get started" and answer each step.', 'On Home, follow the app tour with Next to the last step, then tap "Maybe later".'],
    expect: 'The tour highlights each tab in turn and its card never covers the highlighted tab or button; it does not open again. Home shows your steps, sleep, water and weight, and Nutrition shows your calorie target. Nothing is cut off or hidden behind the notch or the home bar, and there is no black band under the buttons.',
  },
  {
    id: 'gym',
    area: 'Set up',
    title: 'Create a gym',
    how: ['Profile › Gyms & equipment › "Add gym".', 'Name it, then "Make active gym".'],
    expect: 'The gym shows as active, and new workouts start at it.',
  },
  {
    id: 'routine',
    area: 'Set up',
    title: 'Create a workout routine',
    how: ['Training › "Build a workout", add 3–4 exercises with sets and reps, then "Create workout".'],
    expect: 'It appears under My workouts and Training offers to start it.',
  },
  {
    id: 'plan',
    area: 'Set up',
    title: 'Start a training plan',
    how: ['Training › Training plans, open a plan that fits your week and tap "Save to my plans".', 'Tap "Start training plan" and choose the first day.'],
    expect: 'Today’s workout from the plan shows on Home and Training, with Start, Preview and Change.',
  },
  {
    id: 'equipment',
    area: 'Set up',
    title: 'Add custom equipment',
    how: ['Profile › Gyms & equipment › your gym › "Add equipment".', 'Add a machine you use, with its brand and weight steps.'],
    expect: 'It appears under Equipment and can be chosen as the machine for an exercise during a workout.',
  },
  // ── Workout ──
  {
    id: 'seat',
    area: 'Workout',
    title: 'Save a machine seat height',
    how: ['Start a workout with a machine exercise.', 'Tap "Setup" under the exercise and enter the seat height (and any pad positions).', 'Finish the workout, then start that exercise again another time.'],
    expect: 'The setup is filled in for you the next time at the same gym.',
  },
  {
    id: 'sets',
    area: 'Workout',
    title: 'Log warm-up and working sets',
    how: ['Add warm-up sets ("Add warm-up"), then working sets.', 'Type weight and reps; tick each set when done.'],
    expect: 'Warm-ups are marked as warm-ups and don’t count as working sets. The keyboard never covers the field you’re typing in.',
  },
  {
    id: 'set-plan',
    area: 'Workout',
    title: 'Follow a set-by-set plan',
    how: ['Build a workout with one exercise: a warm-up set and two working sets of 6–8 reps, the first at 1 RIR and the second at 0 RIR.', 'Start it.'],
    expect: 'The plan shows under the exercise during the workout ("Warm-up …", "Set 1 …"), separately from last time’s numbers.',
  },
  {
    id: 'rest-timer',
    area: 'Workout',
    title: 'Rest timer',
    how: ['Tick a set and watch the rest timer.', 'Try −30 / +30, tap the time to pause, and Skip.'],
    expect: 'It starts by itself, counts down smoothly and tells you when rest is over.',
  },
  {
    id: 'lock',
    area: 'Workout',
    title: 'Lock and unlock the phone mid-workout',
    how: ['During a rest, lock the phone for about a minute.', 'Unlock and go back to Forge.'],
    expect: 'The workout is exactly as you left it and the timer shows the right time left (or that rest is over). A web app can’t make sounds while the phone is locked: note whether you got any alert.',
  },
  {
    id: 'switch-apps',
    area: 'Workout',
    title: 'Switch to another app and back',
    how: ['Mid-workout, open another app (music, messages) for a few minutes.', 'Come back to Forge.'],
    expect: 'Same workout, same sets, timer correct. Forge doesn’t restart or show the start screen.',
  },
  {
    id: 'close-reopen',
    area: 'Workout',
    title: 'Close and reopen mid-workout',
    how: ['Type a weight in a set but don’t tick it.', 'Swipe Forge away in the app switcher to close it fully.', 'Open it again from the home screen.'],
    expect: 'The workout reopens with every set, including the typed value you hadn’t ticked.',
  },
  {
    id: 'repeat',
    area: 'Workout',
    title: 'Repeat a previous workout',
    how: ['Finish a workout. Another day, start it again ("Repeat last workout" or the saved workout).'],
    expect: 'Last time’s weights and reps are shown next to each set, and a suggested next step where it applies.',
  },
  {
    id: 'history',
    area: 'Workout',
    title: 'View historical performance',
    how: ['Training › Workout history (the clock button), then open an exercise to see its history and chart.'],
    expect: 'Past sessions and best sets are listed and the chart reads correctly in light and dark mode.',
  },
  {
    id: 'share-image',
    area: 'Workout',
    title: 'Share a workout image',
    how: ['Finish a workout. On the summary tap "Share", then share the image (for example to Messages or Photos).'],
    expect: 'The phone’s share sheet opens with the picture. Gym name, body weight, notes and start time are left out unless you switch them on.',
  },
  // ── Daily logging ──
  {
    id: 'food',
    area: 'Daily logging',
    title: 'Log food',
    how: ['Nutrition › "Search food" › search (for example "banana") and log it.', 'Try the barcode scanner on a packaged food.'],
    expect: 'Search is quick, the entry is added to the right meal, and the day total updates. The camera opens for barcodes (allow camera access when asked).',
  },
  {
    id: 'water-sleep-steps-weight',
    area: 'Daily logging',
    title: 'Log water, sleep, steps and body weight',
    how: ['Home: add a glass of water.', 'Health: log last night’s sleep and today’s steps.', 'Log your body weight.'],
    expect: 'Each shows on Home and Health straight away and is still there after closing and reopening Forge.',
  },
  {
    id: 'targets',
    area: 'Daily logging',
    title: 'Adjust nutrition targets',
    how: ['Nutrition › Targets.', 'Under "Calorie target" pick "300 kcal deficit", then "Small surplus, 250 kcal", then "Save targets".'],
    expect: 'The target, the expected weekly change and the macros change together, any warning says why, and Nutrition shows the new target.',
  },
  // ── Look and layout ──
  {
    id: 'edges',
    area: 'Look and layout',
    title: 'Edges of the installed app',
    how: [
      'Open Forge from the home screen icon.',
      'Look at the bottom of Home and Training, and at the buttons of Profile › Goals › "Redo full setup" (close it with ✕ to keep everything as it is).',
      'Scroll to the end of Training and Health.',
    ],
    expect: 'No black band under the tab bar or the setup buttons, the tab bar sits just above the home bar, and the last item scrolls fully clear of the tab bar.',
  },
  {
    id: 'look-kept',
    area: 'Look and layout',
    title: 'Your look is kept',
    how: ['Profile › Appearance: pick a look other than Graphite, change the accent and set Navigation to translucent.', 'Close Forge fully and open it again.'],
    expect: 'The same look, accent and navigation style come back, and all text stays easy to read.',
  },
  {
    id: 'home-edit',
    area: 'Look and layout',
    title: 'Edit Home',
    how: ['On Home tap "Edit Home" (or press and hold a widget).', 'Add a widget, drag one to a new place and make one compact, then tap Done.', 'Close Forge fully and open it again.'],
    expect: 'Dragging follows your finger without scrolling the page, and Home looks the same after reopening.',
  },
  {
    id: 'profile-picture',
    area: 'Look and layout',
    title: 'Profile picture',
    how: ['Profile › tap your picture.', 'Choose a photo from your library, then Save.', 'Close Forge fully and open it again.'],
    expect: 'The photo shows on Home and Profile, cropped to a circle, and is still there after reopening.',
  },
  {
    id: 'themes',
    area: 'Look and layout',
    title: 'Try the themes',
    how: ['Profile › Appearance.', 'Pick a few themes (including Light and True Black) and a custom accent colour.', 'Look at Home, a workout and Nutrition in each.'],
    expect: 'Text, buttons and charts stay easy to read in every theme; nothing disappears into the background.',
  },
  {
    id: 'big-screen',
    area: 'Look and layout',
    title: 'Tablet or computer',
    how: ['Open the Forge link on a tablet or in a computer browser.', 'On a tablet, turn it between portrait and landscape.'],
    expect: 'A rail or sidebar replaces the bottom tabs, and screens use the space in columns instead of a stretched phone layout.',
  },
  // ── Progression (1.4) ──
  {
    id: 'system-look',
    area: 'Progression (1.4)',
    title: 'The System look',
    how: ['Profile › Appearance: choose System.', 'Look at Home, Training and a workout, then scroll a long screen.'],
    expect: 'Dark midnight panels with a blue edge and numbers in the display font. Scrolling stays smooth, and all text is easy to read.',
  },
  {
    id: 'status-window',
    area: 'Progression (1.4)',
    title: 'Status window on Home',
    how: ['Look at the status window at the top of Home (if you arranged Home in 1.3, tap "Add to Home" on the notice first).', 'Tap the chevron to switch between compact and expanded, then tap the window.'],
    expect: 'It shows your level, XP to the next level and attributes from your own history, never sample numbers. The progression screen opens, and the compact or expanded choice is kept after reopening Forge.',
  },
  {
    id: 'level-up',
    area: 'Progression (1.4)',
    title: 'Finish a workout with progression',
    how: ['Log a short workout with a few working sets and tap Finish.', 'On the summary, scroll while any level-up card is showing, then tap "Finish and save".'],
    expect: 'The summary says the workout is saved and shows XP by source. Any level-up card closes by itself within about two seconds and never stops you scrolling or finishing; with the phone\'s Reduce Motion on, there is no animation.',
  },
  {
    id: 'record-marker',
    area: 'Progression (1.4)',
    title: 'Record marker during a workout',
    how: ['In a workout, tick a set heavier than any you have logged for that exercise.'],
    expect: 'A small trophy appears on that set straight away, with a light vibration if Haptics is on. Nothing pops up and logging the next set is not slowed down.',
  },
  {
    id: 'achievements',
    area: 'Progression (1.4)',
    title: 'Achievements',
    how: ['Profile › Progression › Achievements.', 'Open an earned achievement, pin it, then share it.'],
    expect: 'Badges are clear at this size, earned ones show their date, pinning shows it at the top, and the share image opens the phone\'s share sheet.',
  },
  {
    id: 'avatar',
    area: 'Progression (1.4)',
    title: 'Build an avatar',
    how: ['Profile › tap your picture › Avatar.', 'Change the skin tone, hair, clothes and pose, then Save.', 'Close Forge fully and open it again.'],
    expect: 'The avatar is drawn sharply on Home, Profile and the status window, the controls are easy to tap, and it is still there after reopening.',
  },
  {
    id: 'progress-photos',
    area: 'Progression (1.4)',
    title: 'Progress photo session',
    how: ['Health › More health › Progress photos › "Start photo session".', 'Take a front photo with the camera, check the outline, then save.', 'Open "Compare photos" once there are two sessions.'],
    expect: 'The camera opens and the photo is saved to the private timeline. Comparison works side by side and with the slider, and nothing is uploaded.',
  },
  {
    id: 'exercise-guide',
    area: 'Progression (1.4)',
    title: 'Exercise guide and muscle map',
    how: ['Open an exercise such as Bench Press (Barbell): watch the Demonstration, then tap "Search YouTube".', 'Training › Muscle map: tap a muscle on the front and on the back.'],
    expect: 'The drawing animates smoothly (it stays still with Reduce Motion), YouTube opens outside Forge, and each muscle shows its weekly sets, exercises and when you last trained it.',
  },
  {
    id: 'rest-games',
    area: 'Progression (1.4)',
    title: 'Games while resting',
    how: ['During a workout, tick a set so the rest timer starts, then tap "Play while resting".', 'Play a game until rest ends, then tap "Back to workout".'],
    expect: 'The rest timer stays visible while you play, rest ending is announced, and the workout is exactly as you left it.',
  },
  {
    id: 'progression-off',
    area: 'Progression (1.4)',
    title: 'Turn progression off',
    how: ['Profile › Progression: turn off Level and XP, Attributes, Exercise mastery and Achievements.', 'Look at Home and finish a short workout.'],
    expect: 'Home and the workout summary look like Forge 1.3 with no empty boxes, and turning the switches back on brings everything back.',
  },
  // ── Training (1.5) ──
  {
    id: 'app-tour',
    area: 'Training (1.5)',
    title: 'Replay the app tour',
    how: ['Profile › Help & about › "Show the app tour".', 'Go forward with Next and back once with Back, then start it again and tap Skip.', 'If you use VoiceOver or TalkBack, go through two steps with it on.'],
    expect: 'Each highlighted control is fully visible, never under the notch, the home bar or the tabs. The tour switches the real tabs, Skip ends it straight away, and a screen reader reads each step and reaches Next and Skip.',
  },
  {
    id: 'build-plan',
    area: 'Training (1.5)',
    title: 'Build a plan with the muscle map',
    how: ['Training › Build a plan › "Recommended for me".', 'Answer the questions. On the muscle map, tap a muscle on the front and one on the back; make one Priority and one Extra emphasis.', 'Compare two split cards, pick one, and save the plan.'],
    expect: 'Each muscle is easy to hit with a finger and the right one lights up. Split cards are readable without zooming, and after saving, Training shows this week from the new plan.',
  },
  {
    id: 'premade-versions',
    area: 'Training (1.5)',
    title: 'Premade plan with your own versions',
    how: ['Training › Build a plan › "Start from a premade plan", and pick a Push / Pull / Legs plan.', 'Tap Push A, preview two other versions in the sheet and choose one. Save the plan.', 'Open the same plan in the premade library again.'],
    expect: 'The version sheet scrolls smoothly and shows each version\'s exercises. Your saved plan uses the version you chose, and the library plan is unchanged.',
  },
  {
    id: 'training-dashboard',
    area: 'Training (1.5)',
    title: 'Training dashboard',
    how: ['Open the Training tab and tap a few days in the week strip, including a rest day.', 'Use Preview, then Edit, then Start workout on today\'s workout.'],
    expect: 'The week strip fits the screen without sideways scrolling; done, missed, rest and moved days look different; on a rest day Training offers recovery instead of a workout; every button is easy to tap.',
  },
  {
    id: 'swap-today',
    area: 'Training (1.5)',
    title: 'Swap an exercise for today',
    how: ['In a workout from a saved routine, tap ⋯ on an exercise › "Replace exercise".', 'Read the reasons, pick a close equivalent, then choose "Only today". Finish the workout.', 'Start the same routine again.'],
    expect: 'Close equivalents and same-muscle options are listed separately, each with a reason. The routine still has the original exercise, and each exercise keeps its own history.',
  },
  {
    id: 'missed-workout',
    area: 'Training (1.5)',
    title: 'A missed workout',
    how: ['With a plan active, leave a planned workout undone until the next day.', 'Open Training and choose "Do it today" (or "Shift my plan").'],
    expect: 'Only the missed workout is offered, never a rest day. The moved workout shows a dashed ring on its new day, and your streak is not broken by rest days.',
  },
  {
    id: 'suggestion-use',
    area: 'Training (1.5)',
    title: 'A progression suggestion',
    how: ['Finish a workout where every working set of one exercise reaches the top of its rep range.', 'Start that exercise again, read its suggestion, then tap "Use suggestion".'],
    expect: 'Your sets keep the last numbers until you tap Use; the suggestion says why. Nothing in your routine changes by itself.',
  },
  {
    id: 'workout-killed',
    area: 'Training (1.5)',
    title: 'Close Forge mid-set',
    how: ['During a workout, type a weight and reps for a set, then straight away swipe Forge away in the app switcher.', 'Open Forge again.'],
    expect: 'The workout is still in progress with the numbers you typed, and the other sets are as you left them.',
  },
  {
    id: 'game-features-off',
    area: 'Training (1.5)',
    title: 'One switch for game features',
    how: ['Profile › Progression: turn off "Game features".', 'Look at Home and Training, and finish a short workout.'],
    expect: 'No XP, levels, ranks or achievements appear anywhere, with no empty boxes. Turning it back on brings everything back as it was.',
  },
  // ── Forge 1.6 ──
  {
    id: 'update-16',
    area: 'Forge 1.6',
    title: 'Update from 1.5.1',
    how: ['Before updating, note your calorie target, your level and XP, and how your Home looks.', 'Open the installed app, wait for "Update ready" and tap Restart.', 'Look at Home, Nutrition and Profile.'],
    expect: 'Your calorie and macro targets, level and XP are the same as before. A Home you arranged looks exactly as it did; a Home you never changed shows the new layout, and Edit Home can add steps, sleep or water back.',
  },
  {
    id: 'logger-16',
    area: 'Forge 1.6',
    title: 'Log a workout with the bottom bar',
    how: ['Start a workout. Type a weight and reps for a set and tick it, then tap "+ Set" in the bottom bar.', 'On an exercise with a suggestion, compare the suggestion, the set row and the bottom bar, then tap Use.', 'Add a timed set (a plank), tap Hold, and Stop after the beep.'],
    expect: 'The suggestion, the row and the bottom bar show the same numbers, the weight only goes up after you tap Use, "+ Set" adds a set without scrolling, and the hold timer gives a short get-ready count, beeps at the target time (and buzzes, where the phone allows), and Stop logs the time held.',
  },
  {
    id: 'food-search-16',
    area: 'Forge 1.6',
    title: 'Search and log food with the phone keyboard',
    how: ['Nutrition › Diary › search. Type "chiken brest", then "150 g rice", then a food you logged before.', 'Log one with the + on its row, and delete it from the diary, then tap Undo.'],
    expect: 'The typo still finds chicken breast, the amount is filled in from what you typed, the + logs the amount you used last time, and Undo brings the entry back. The keyboard never covers the results.',
  },
  {
    id: 'barcode-16',
    area: 'Forge 1.6',
    title: 'Scan a barcode with the camera',
    how: ['Nutrition › Diary › scan. Allow the camera.', 'Scan a packaged food, then a shop\'s own price label or a coupon if you have one.'],
    expect: 'A known product opens with its label values and its source named. A shop or coupon code gets a clear screen to search or type the label instead of a failed lookup.',
  },
  {
    id: 'checkin-16',
    area: 'Forge 1.6',
    title: 'Weekly check-in',
    how: ['After a week of logging and at least three weigh-ins, open Nutrition › Weekly check-in.', 'Read the estimate and suggestion, then tap "Keep current" (or Apply).'],
    expect: 'Nothing changes until you tap a button, a suggestion moves calories by at most 150 kcal, and the numbers fit the screen without zooming.',
  },
  {
    id: 'health-entry-16',
    area: 'Forge 1.6',
    title: 'Steps and sleep from the Health tab',
    how: ['On a day with nothing logged, tap the Steps tile.', 'Go back and tap the Sleep tile.'],
    expect: 'Steps opens with the entry ready and the number keyboard up, and the Save button stays above the keyboard. Sleep opens the log sheet straight away.',
  },
  {
    id: 'apple-health-16',
    area: 'Forge 1.6',
    title: 'Import an Apple Health export (iPhone)',
    how: ['In the Health app: your picture › Export All Health Data, and save export.zip to Files.', 'Forge › Health › Import › Apple Health export: choose the file, read the preview, import.', 'Import the same file again.'],
    expect: 'The file is read without the app freezing, the preview counts what will be added, and the second import adds nothing new. Your own entries are unchanged.',
  },
  {
    id: 'share-16',
    area: 'Forge 1.6',
    title: 'Share a workout with a friend',
    how: ['Open a saved workout › Share, and send it as a file or a text code through Messages.', 'On the other phone, open the file or paste the code in Forge.'],
    expect: 'The other phone shows a preview and adds a new copy; nothing of theirs is overwritten, and no account is needed.',
  },
  {
    id: 'demo-16',
    area: 'Forge 1.6',
    title: 'Exercise demonstrations',
    how: ['Open an exercise with an illustration (Bench Press) and watch it.', 'Turn on Reduce Motion in the phone\'s settings and open it again.', 'Open one with a video link and tap it.'],
    expect: 'The two pictures cross-fade smoothly, stay still with Reduce Motion on, and the video loads only after you tap it, labelled "not reviewed by Forge".',
  },
  // ── Offline and data ──
  {
    id: 'offline',
    area: 'Offline and data',
    title: 'Use it without internet',
    how: ['Turn on Airplane Mode.', 'Close Forge fully, then open it from the home screen.', 'Log a set or a glass of water. Turn Airplane Mode off.'],
    expect: 'Forge opens and works normally offline, and what you logged is still there afterwards.',
  },
  {
    id: 'export',
    area: 'Offline and data',
    title: 'Export a backup',
    how: ['Profile › Export & import › "Full backup (JSON)".', 'On iPhone choose "Save to Files"; on Android it downloads.'],
    expect: 'A file named forge-backup-<date>.json is saved where you can find it again.',
  },
  {
    id: 'restore',
    area: 'Offline and data',
    title: 'Restore the backup',
    how: [
      'Without deleting anything: open the Forge link in a normal browser tab (on iPhone, Safari keeps separate storage from the home screen app, so it starts empty).',
      'On the welcome screen tap "Restore from a backup" and pick the file.',
    ],
    expect: 'Your profile, workouts, food and settings appear in that tab. Your installed app is untouched.',
  },
  {
    id: 'update',
    area: 'Offline and data',
    title: 'Install an update',
    how: ['When "Update ready" appears above the tab bar, tap "Restart".'],
    expect: 'Forge restarts on the new version (Profile shows the version number), Home says what’s new once, and all your data is still there.',
  },
  {
    id: 'days-later',
    area: 'Offline and data',
    title: 'Still there days later',
    how: ['Leave Forge unopened for three or more days, then open it.'],
    expect: 'Everything is still there.',
  },
];

export type CheckStatus = 'pass' | 'fail' | 'skip';
export interface CheckResult {
  status: CheckStatus;
  note?: string;
  at: number;
}

/** The checks for this phone (both install checks on a desktop or an unknown device). */
export function checksFor(platform: 'ios' | 'android' | 'desktop' | 'other' | string): DeviceCheck[] {
  return DEVICE_CHECKS.filter((c) => !c.only || platform === c.only || (platform !== 'ios' && platform !== 'android'));
}

/** Markdown summary of the results, for sharing with whoever is fixing things. */
export function resultsMarkdown(checks: readonly DeviceCheck[], results: Record<string, CheckResult | undefined>, diagnostics: string[]): string {
  const icon = (s?: CheckStatus) => (s === 'pass' ? 'PASS' : s === 'fail' ? 'PROBLEM' : s === 'skip' ? 'skipped' : 'not tested');
  const done = checks.filter((c) => results[c.id]).length;
  const fails = checks.filter((c) => results[c.id]?.status === 'fail').length;
  const lines = [`# Forge device test`, '', `${done} of ${checks.length} checked, ${fails} with a problem.`, ''];
  let area = '';
  for (const c of checks) {
    if (c.area !== area) {
      area = c.area;
      lines.push(`## ${area}`, '');
    }
    const r = results[c.id];
    lines.push(`- **${c.title}**: ${icon(r?.status)}${r?.note ? ` (${r.note.replace(/\s+/g, ' ').trim()})` : ''}`);
  }
  lines.push('', '## Device', '', ...diagnostics.map((d) => `- ${d}`), '');
  return lines.join('\n');
}
