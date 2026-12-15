/**
 * Phase 11.1 usability journeys (U1–U15), run as a suite of e2e/training-journeys.cjs, which owns
 * the browser, the clock, the report and the page helpers:
 *
 *   node e2e/training-journeys.cjs <dist> --suite usability [--only 110,112] [--devices iphone13,desktop]
 *
 * Ids are 101–115 (U1 = 101). Each journey is judged the way the user's brief states the problem,
 * not by what the build happens to do: a beginner's sessions must be manageable and fit the time
 * chosen, a built plan must be on Training without a manual "start", Home, Training, the week list
 * and the calendar must agree, and so on. Report: DIR/usability-journeys.json.
 *
 * DEVICES ARE CHROMIUM EMULATION, NOT PHYSICAL DEVICES, and not Safari/WebKit.
 */
'use strict';

const NAMES = {
  101: 'U1 Beginner, 3 days',
  102: 'U2 Beginner, 5 days, 60 minutes (the reported plan)',
  103: 'U3 Intermediate, 5 days',
  104: 'U4 Advanced, 6-day push/pull/legs, higher volume',
  105: 'U5 Low volume, high effort',
  106: 'U6 Machine-based gym',
  107: 'U7 Home dumbbells',
  108: 'U8 Several priority muscles',
  109: 'U9 Fully custom routine',
  110: 'U10 Activate from the builder (no manual start)',
  111: 'U11 Repeat until stopped, then a fixed length',
  112: 'U12 Home, Training, week list and calendar agree',
  113: 'U13 Log a realistic Push workout',
  114: 'U14 Complete a workout, then progression',
  115: 'U15 Edit the active plan',
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun' };

module.exports = function register(RUN, names, PENDING, h) {
  Object.assign(names, NAMES);
  const { T0, at, addDays, shortDay, btn, vis, esc, open, reload, route, text, toast, shows, sheetOf, todayCard, dayLabel, openDay, dayCards, closeSheet, exerciseNames, discardWorkout } = h;
  const { builderStart, builderAnswers, builderNext, stripCells, reviewSessions, exName, fact, seed } = h;
  const MON = '2026-12-14';

  // ───────────── helpers ─────────────

  /** From the focus step to the review (volume and split as given, else the suggestions). */
  async function toReview(page, { volume = null, split = null } = {}) {
    await builderNext(page); // focus › volume and extras
    if (volume) await vis(page.getByRole('radio', { name: new RegExp(`^${esc(volume)}\\b`) })).click();
    await builderNext(page); // › split
    if (split) await vis(page.getByRole('radio', { name: split })).click();
    await builderNext(page, 'Choose workouts');
    await builderNext(page, 'Review plan');
  }
  /** The activation card's chips that are selected ("Repeat until I stop it", "Start Monday, Dec 14"). */
  async function pressed(page) {
    return page.locator('[aria-pressed="true"]').evaluateAll((els) => els.filter((e) => !e.closest('[inert]') && e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('aria-label') || e.textContent));
  }
  /** "Activate training plan" on the review; lands on Training. Returns the toast. */
  async function activate(page, { other = null } = {}) {
    await vis(btn(page, 'Activate training plan')).click();
    if (other) {
      const sh = page.locator('[aria-modal="true"]').filter({ has: page.getByRole('heading', { name: /^You’re following / }) }).last();
      await sh.waitFor();
      await sh.getByRole('button', { name: new RegExp(`^${esc(other)} `) }).click();
    }
    await page.waitForURL(/\/training$/, { timeout: 20_000 });
    return toast(page, /^Training plan active\./);
  }
  /** Training's "This week" rows: [{ day: 'Monday', date: 'Dec 14', title, state }]. */
  async function weekRows(page) {
    const loc = page.getByRole('button', { name: /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \w{3} \d+: .+\. Open day$/ });
    await vis(loc).waitFor({ timeout: 20_000 });
    const labels = await loc.evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
    return labels.map((l) => {
      const m = /^(\w+), (\w{3} \d+): (.+?)(?:, (done|today|missed|moved|skipped|extra))?\. Open day$/.exec(l);
      return { day: m[1], date: m[2], title: m[3], state: m[4] || null, label: l };
    });
  }
  /** "2 of 4 done" beside "This week". */
  const weekDone = (page) => text(page, /^\d+ of \d+ done$/);
  /** The review strip as { Mon: 'Upper', … } (rest days left out). */
  const planWeek = (cells) => Object.fromEntries(cells.filter((c) => c.title !== 'Rest').map((c) => [c.day, c.title]));
  /** Training's week rows as { Mon: 'Upper', … } (rest days left out). */
  const rowWeek = (rows) => Object.fromEntries(rows.filter((r) => r.title !== 'Rest').map((r) => [SHORT[r.day], r.title]));
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const show = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ');
  /** Opens the active plan from My training plans; returns its id. */
  async function openActivePlan(page) {
    await open(page, 'programs');
    await vis(page.getByRole('button', { name: /^Open .+, (Week \d+|Day \d+|Cycle \d+|Starts)/ })).click();
    await page.waitForURL(/\/programs\/[^/]+$/, { timeout: 15_000 });
    return route(page).split('/').pop();
  }
  /** Sets the clock to 09:30 on `day` and reloads (the app rolls the plan forward on start). */
  async function goToDay(page, day) {
    await page.clock.setSystemTime(at(day));
    await reload(page);
  }

  // ───────────── U10: activate from the builder ─────────────

  RUN[110] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    const when = await builderAnswers(j, page, { days: 4, level: 'Intermediate' });
    j.ok(/^Training on Mon\b/.test(when), 'Week step: four weekdays from Monday (today)', when);
    await toReview(page);
    j.ok(/Review and start$/i.test(await h.builderStep(page)), 'The last step is "Review and start"', await h.builderStep(page));
    const sel = await pressed(page);
    j.ok(sel.includes('Repeat until I stop it') && sel.includes(`Start ${h.longDay(MON)}`), 'Defaults: repeat until stopped, first day today', sel.join(' | '));
    const first = await text(page, /^First workout: /);
    const cells = await stripCells(page);
    const week = planWeek(cells);
    const sessions = await reviewSessions(page);
    const todayName = week.Mon;
    j.ok(!!todayName && first.startsWith(`First workout: ${todayName} · Today`), 'The card names today’s workout before activating', first);
    j.ok(await vis(btn(page, 'Save as draft')).isEnabled(), '"Save as draft" is offered beside "Activate training plan"');
    await j.shot(page, 'review-activate', { key: true });

    const t = await activate(page);
    j.ok(route(page) === '/training' && t.startsWith(`Training plan active. First workout: ${todayName}`), 'One tap: back on Training with a confirmation', `${route(page)} · ${t}`);
    const today = await todayCard(page);
    j.ok(today.includes(todayName) && today.includes('Start workout'), 'Training shows today’s workout with Start, without starting the plan by hand', today);
    j.ok(/\d+ exercises/.test(today) && /\d+ working sets/.test(today) && /≈ .*(min|h)/.test(today), 'Today’s card: exercises, working sets and time', today);
    const rows = await weekRows(page);
    j.ok(same(rowWeek(rows), week), 'This week lists each workout by name on its weekday, as reviewed', show(rowWeek(rows)));
    j.ok((await weekDone(page)) === `0 of ${Object.keys(week).length} done`, 'Weekly completion starts at 0', await weekDone(page));
    const cell = await dayLabel(page, MON);
    j.ok(/Planned/.test(cell), 'The calendar has today planned', cell);
    await j.shot(page, 'training');

    // Home: today's workout is one tap away (added to the default Home).
    await open(page, '');
    await text(page, /^Today’s workout$/i);
    j.ok(await shows(vis(page.getByText(todayName, { exact: true }))), 'Home shows today’s workout');
    await j.shot(page, 'home');

    // Kept after a reload, and Start opens the reviewed exercises.
    await open(page, 'training');
    await reload(page);
    j.ok((await todayCard(page)).includes(todayName), 'Still active after a reload');
    await vis(btn(page, 'Start workout')).click();
    await page.waitForURL(/\/workout$/, { timeout: 20_000 });
    const names = await exerciseNames(page);
    const reviewed = sessions.find((s) => s.name === todayName).exercises.map(exName);
    j.ok(JSON.stringify(names) === JSON.stringify(reviewed), 'Start opens the workout as reviewed', names.join(', '));
    await discardWorkout(page);
  };

  // ───────────── U11: repeat until stopped, then a fixed length ─────────────

  RUN[111] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 3, level: 'Beginner' });
    await toReview(page);
    const caption = await text(page, /^(Repeats until you stop it|Ends after)/);
    j.ok(/^Repeats until you stop it, in \d+-week blocks/.test(caption), 'Default length: repeats until stopped, in blocks', caption);
    j.ok((await fact(page, 'Length')) === 'Length: Repeats', 'Review fact: Length repeats', await fact(page, 'Length'));
    const week = planWeek(await stripCells(page));
    await activate(page);
    const id = await openActivePlan(page);
    const over = await text(page, /^Week \d+( of \d+)?$/i);
    j.ok(/^Week 1$/i.test(over), 'Plan screen: "Week 1" with no end', over);
    await text(page, /^Repeats · \d+-week blocks$/);
    await j.shot(page, 'plan-repeat');

    // Ten weeks later (past the first block): still planned, week 11.
    const later = addDays(MON, 70);
    await goToDay(page, later);
    j.ok(/^Week 11$/i.test(await text(page, /^Week \d+( of \d+)?$/i)), 'Ten weeks later the plan is in week 11', route(page));
    await open(page, 'training');
    const rows = await weekRows(page);
    j.ok(same(rowWeek(rows), week), 'Week 11 on Training: the same workouts on the same weekdays', show(rowWeek(rows)));
    const tc = await todayCard(page);
    j.ok(week.Mon ? tc.includes(week.Mon) && tc.includes('Start workout') : /Rest day|Next/.test(tc), 'Today’s card follows the plan in week 11', tc);
    const far = await dayLabel(page, addDays(later, 6));
    j.ok(far && !/^$/.test(far), 'The calendar is filled ahead', far);
    await j.shot(page, 'week-11', { key: true });

    // A second plan with a fixed length replaces the first (asked, not silent).
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 3, level: 'Beginner' });
    await toReview(page);
    await vis(btn(page, '4 weeks')).click();
    const cap4 = await text(page, /^(Repeats until you stop it|Ends after)/);
    j.ok(/^Ends after 4 weeks/.test(cap4), 'Choosing 4 weeks: "Ends after 4 weeks"', cap4);
    await vis(btn(page, 'Activate training plan')).click();
    const ask = page.locator('[aria-modal="true"]').filter({ has: page.getByRole('heading', { name: /^You’re following / }) }).last();
    await ask.waitFor();
    const askText = await ask.innerText();
    j.ok(/Pause /.test(askText) && /Replace /.test(askText), 'Another plan is active: asked to pause or replace it', askText.replace(/\n+/g, ' | ').slice(0, 200));
    await j.shot(page, 'ask-other');
    await ask.getByRole('button', { name: /^Replace / }).click();
    await page.waitForURL(/\/training$/, { timeout: 20_000 });
    await toast(page, /^Training plan active\./);
    const id2 = await openActivePlan(page);
    j.ok(id2 !== id && /^Week 1 of 4$/i.test(await text(page, /^Week \d+( of \d+)?$/i)), 'The new plan: week 1 of 4', id2);
    await open(page, 'programs');
    const listed = await page.getByRole('button', { name: /^Open / }).evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
    j.ok(listed.length === 1 && (await shows(vis(page.getByRole('button', { name: /^Archived plans, 1$/ })))), 'The replaced plan moved to the archive, history kept', listed.join(' | '));
  };

  // ───────────── U12: one plan everywhere ─────────────

  RUN[112] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    const when = await builderAnswers(j, page, { days: 3, level: 'Beginner' });
    await toReview(page);
    const week = planWeek(await stripCells(page));
    const w = week.Mon;
    j.ok(!!w && !week.Tue, 'Plan: a workout today (Monday), rest tomorrow', `${when} · ${show(week)}`);
    await activate(page);

    const tc = await todayCard(page);
    const rows = await weekRows(page);
    await open(page, '');
    await text(page, /^Today’s workout$/i);
    const homeHas = await shows(vis(page.getByText(w, { exact: true })));
    await open(page, 'training');
    let sh = await openDay(page, MON, MON);
    const dayText = await dayCards(sh);
    await closeSheet(sh);
    j.ok(tc.includes(w) && rows.find((r) => r.day === 'Monday').title === w && homeHas && dayText.includes(w), 'Home, Training, the week list and the calendar all show the same workout today', `${w}: today card, week row, Home, day sheet`);

    // Reschedule today's workout to tomorrow from Training.
    await vis(btn(page, `Reschedule ${w}`)).click();
    sh = sheetOf(page, `Today · ${shortDay(MON)}`);
    await sh.waitFor();
    await j.shot(page, 'reschedule');
    await sh.getByRole('button', { name: `Move to ${h.longDay(addDays(MON, 1))}`, exact: true }).click();
    await toast(page, new RegExp(`^${esc(w)} moved to tomorrow$`));
    await closeSheet(sh).catch(() => {});
    const tc2 = await todayCard(page);
    j.ok(/Nothing planned today/.test(tc2) && tc2.includes(`Next workout: ${w} · Tomorrow`), 'Training: nothing today, the workout is next, tomorrow', tc2);
    const rows2 = await weekRows(page);
    const tue = rows2.find((r) => r.day === 'Tuesday');
    j.ok(tue.title === w && tue.state === 'moved' && rows2.find((r) => r.day === 'Monday').title === 'Rest', 'This week: Monday is free, Tuesday has the moved workout', `${tue.label}`);
    await j.shot(page, 'moved', { key: true });
    await open(page, '');
    await text(page, /^Nothing planned today$/);
    j.ok(true, 'Home agrees: nothing planned today, next tomorrow');

    // Tomorrow: Training and Home show it with Start.
    await goToDay(page, addDays(MON, 1));
    await text(page, w);
    await open(page, 'training');
    const tc3 = await todayCard(page);
    j.ok(tc3.includes(w) && tc3.includes('Start workout'), 'Next day: the moved workout is today’s, with Start', tc3);
    j.ok((await weekRows(page)).find((r) => r.day === 'Tuesday').state === 'today', 'The week list marks Tuesday as today');
  };

  // ───────────── U15: edit the active plan ─────────────

  RUN[115] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 4, level: 'Intermediate' });
    await toReview(page);
    const week = planWeek(await stripCells(page));
    await activate(page);
    // Train today, briefly.
    await vis(btn(page, 'Start workout')).click();
    await page.waitForURL(/\/workout$/, { timeout: 20_000 });
    const [first] = await exerciseNames(page);
    await h.logSets(page, first, [[40, 10, 2]]);
    await h.finishWorkout(page);
    await h.saveSummary(page);
    await open(page, 'training');
    const before = await weekRows(page);
    j.ok(before.find((r) => r.day === 'Monday').state === 'done' && /^1 of \d+ done$/.test(await weekDone(page)), 'Monday’s workout is done', await weekDone(page));

    // Turn one later training day into a rest day in the plan editor.
    const later = Object.keys(week).find((d) => d !== 'Mon' && d !== 'Tue') || Object.keys(week).find((d) => d !== 'Mon');
    const long = WEEKDAYS.find((x) => SHORT[x] === later);
    const id = await openActivePlan(page);
    await vis(btn(page, 'Edit training plan')).click();
    await page.waitForURL(/\/programs\/edit/);
    await vis(page.getByRole('button', { name: new RegExp(`^${long}: .*\\. Edit day$`) })).click();
    const day = sheetOf(page, long);
    await day.waitFor();
    await day.getByRole('button', { name: 'Rest', exact: true }).click();
    await day.getByRole('button', { name: 'Done', exact: true }).click();
    await vis(btn(page, 'Save training plan')).click();
    const msg = await toast(page, /^Training plan updated/);
    j.ok(/your moves and swaps are kept/.test(msg), 'Saving an active plan says moves and swaps are kept', msg);
    await open(page, 'training');
    const after = await weekRows(page);
    const changed = after.find((r) => r.day === long);
    j.ok(changed.title === 'Rest', `${long} is now a rest day on Training`, changed.label);
    j.ok(after.find((r) => r.day === 'Monday').state === 'done', 'Monday’s completed workout is kept');
    const planned = Object.keys(week).length - 1;
    j.ok((await weekDone(page)) === `1 of ${planned} done`, 'Weekly completion counts the edited week', await weekDone(page));
    await j.shot(page, 'edited', { key: true });
    j.ok((await h.historyCount(page)) === 1, 'History still has the workout');
    j.note(`Plan ${id}`);
  };

  // Generator, equipment and logging journeys are added once those streams are merged.
  for (const id of [101, 102, 103, 104, 105, 106, 107, 108, 109, 113, 114]) if (!RUN[id]) PENDING[id] = 'Added at integration (needs the generator, equipment and logging changes).';
};
