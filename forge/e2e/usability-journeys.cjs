/**
 * Phase 11.1 usability journeys (U1–U15), run as a suite of e2e/training-journeys.cjs, which owns
 * the browser, the clock, the report and the page helpers:
 *
 *   node e2e/training-journeys.cjs <dist> --suite usability [--only 110,112] [--devices iphone13,desktop]
 *
 * Ids are 101–116 (U1 = 101; U16 covers 1.7's "Why this exercise?", locks and kept exercises). Each journey is judged the way the user's brief states the problem,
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
  116: 'U16 Why this exercise, locks and kept exercises (1.7)',
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun' };

module.exports = function register(RUN, names, PENDING, h) {
  Object.assign(names, NAMES);
  const { T0, at, addDays, shortDay, btn, vis, esc, open, reload, route, text, toast, shows, sheetOf, todayCard, dayLabel, openDay, dayCards, closeSheet, exerciseNames, discardWorkout, card } = h;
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
    // 1.6: the card shows three big figures ("5 / exercises", "15 / sets", "40–50 / minutes"); the sets figure counts working sets only.
    // todayCard joins lines with " | ", so each figure and its label read as "5 | exercises".
    const flat = today.replace(/\s*\|\s*/g, ' ');
    j.ok(/\d+\s+exercises/.test(flat) && /\d+\s+(working )?sets/.test(flat) && /\b\d+–\d+\s+min(utes)?\b|~?\d+\s+min(utes)?\b/.test(flat), 'Today’s card: exercises, working sets and time (as a range)', today);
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
    j.ok(/^Repeats until you stop it(, in \d+-week blocks; the last week of each block is lighter)?\.$/.test(caption), 'Default length: repeats until stopped', caption);
    // Blocks are named only when the plan has a lighter week; the plan screen must say the same.
    const blockWeeks = /in (\d+)-week blocks/.exec(caption)?.[1] ?? null;
    j.ok((await fact(page, 'Length')) === 'Length: Repeats', 'Review fact: Length repeats', await fact(page, 'Length'));
    const week = planWeek(await stripCells(page));
    await activate(page);
    const id = await openActivePlan(page);
    const over = await text(page, /^Week \d+( of \d+)?$/i);
    j.ok(/^Week 1$/i.test(over), 'Plan screen: "Week 1" with no end', over);
    const repeats = await text(page, /^Repeats( · \d+-week blocks| until you stop it)$/);
    j.ok(repeats === (blockWeeks ? `Repeats · ${blockWeeks}-week blocks` : 'Repeats until you stop it'), 'Plan screen describes the repeat as the review did', `${repeats} | review: ${caption}`);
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

  // ───────────── generated plans (U1–U8) ─────────────
  //
  // Thresholds come from the brief's report, not from what the generator happens to produce: the
  // reported beginner plan had 17–20 working sets a session, 90 a week, four chest movements in
  // Push and strict pull-ups. A beginner session here may hold at most 14 working sets and a
  // beginner week 70; a session's upper estimate may pass the chosen time by at most 5 minutes; a
  // beginner session has at most two chest movements (an intermediate's three); a beginner gets no
  // strict pull-up, chin-up or dip; heavy barbell compounds keep 2 reps in reserve for beginners
  // and at least 1 for anyone.

  const HARD_BW = /\b(Pull-Up|Chin-Up|Dip)\b/;
  const EASIER = /Assisted|Band|Eccentric|Scapular|Negative|Bench Dip/;
  const CHEST = /Bench Press|Chest Press|Pec Deck|\bFly\b|\bFlye\b|Push-Up|Crossover|Chest Dip|Floor Press|Svend/i;
  const NOT_CHEST = /Reverse|Close-Grip|Rear/i;
  const HEAVY = /\((Barbell|Trap Bar)\)/;
  const HEAVY_LIFT = /Squat|Deadlift|Bench Press|Overhead Press|Shoulder Press|Military Press|Row|Lunge|Hip Thrust|Good Morning|Clean/;

  /** "Bench Press (Barbell), 3 × 6–10 reps · 2 RIR, last set 1 · 2 warm-ups" → parts. */
  function rowOf(row) {
    const name = exName(row);
    const m = / (\d+) × (?:(\d+)(?:–(\d+))? reps|(\d+) (s|min)|reps)/.exec(row) || [];
    const rir = /· (\d) RIR(?:, last set (\d))?/.exec(row);
    return {
      name,
      sets: Number(m[1] || 0),
      reps: m[2] ? [Number(m[2]), Number(m[3] || m[2])] : null,
      timed: !!m[4],
      rir: rir ? Number(rir[1]) : null,
      lastRir: rir ? Number(rir[2] ?? rir[1]) : null,
      warmups: Number((/· (\d+) warm-ups?/.exec(row) || [])[1] || 0),
      row,
    };
  }
  /** "45–55 min", "~50 min", "~1 h 5 min" → { lo, hi } minutes. */
  function minutesOf(label) {
    let m = /(\d+)–(\d+) min/.exec(label);
    if (m) return { lo: Number(m[1]), hi: Number(m[2]), label: m[0] };
    m = /~(?:(\d+) h)?(?: ?(\d+) min)?/.exec(label);
    if (m && (m[1] || m[2])) {
      const v = Number(m[1] || 0) * 60 + Number(m[2] || 0);
      return { lo: v, hi: v, label: m[0] };
    }
    return null;
  }
  /**
   * Review sessions with their header: [{ name, rows: [rowOf], count, sets, time: { lo, hi, label } }].
   * The header is the session card's "N exercises · N sets · 45–55 min" line.
   */
  async function sessionCards(page) {
    const sessions = await reviewSessions(page);
    const heads = await page.evaluate(() => {
      const out = [];
      for (const b of document.querySelectorAll('[aria-label^="Rename "]')) {
        if (b.closest('[inert]') || b.getBoundingClientRect().width === 0) continue;
        let el = b.parentElement;
        while (el && !(/\b\d+ exercises?\b/.test(el.innerText || '') && /\b\d+ sets\b/.test(el.innerText || ''))) el = el.parentElement;
        out.push({ name: b.getAttribute('aria-label').slice(7), text: el ? el.innerText : '' });
      }
      return out;
    });
    return sessions.map((s, i) => {
      const t = (heads[i] && heads[i].text) || '';
      const rows = s.exercises.map(rowOf);
      return {
        name: s.name,
        rows,
        count: Number((/\b(\d+) exercises?\b/.exec(t) || [])[1] || 0),
        sets: Number((/\b(\d+) sets\b/.exec(t) || [])[1] || 0),
        rowSets: rows.filter((r) => !r.timed).reduce((a, r) => a + r.sets, 0),
        time: minutesOf(t.replace(/\n/g, ' ')),
      };
    });
  }
  const chestMoves = (s) => s.rows.filter((r) => CHEST.test(r.name) && !NOT_CHEST.test(r.name)).map((r) => r.name);
  const hardForBeginner = (s) => s.rows.filter((r) => HARD_BW.test(r.name) && !EASIER.test(r.name)).map((r) => r.name);
  const heavyRows = (s) => s.rows.filter((r) => HEAVY.test(r.name) && HEAVY_LIFT.test(r.name) && r.rir != null);
  const minRir = (r) => Math.min(r.rir, r.lastRir ?? r.rir);
  const brief = (cards) => cards.map((s) => `${s.name}: ${s.count} ex, ${s.sets} sets, ${s.time ? s.time.label : '?'}`).join(' | ');
  const weekTotal = (cards) => cards.reduce((a, s) => a + s.sets, 0);

  /** Shared checks for a generated plan; returns the cards. */
  async function checkGenerated(j, page, { level, minutes, maxSessionSets, maxWeekSets = null, maxChest }) {
    const cards = await sessionCards(page);
    j.ok(cards.length > 0 && cards.every((s) => s.sets === s.rowSets && s.count === s.rows.length), 'Each workout’s header matches its exercise rows', cards.map((s) => `${s.name} ${s.sets}/${s.rowSets} sets, ${s.count}/${s.rows.length} ex`).join(' | '));
    j.ok(cards.every((s) => s.sets <= maxSessionSets), `Every workout has at most ${maxSessionSets} working sets`, brief(cards));
    if (maxWeekSets != null) j.ok(weekTotal(cards) <= maxWeekSets, `At most ${maxWeekSets} working sets a week`, `${weekTotal(cards)} a week`);
    j.ok(cards.every((s) => s.time && s.time.lo < s.time.hi), 'Each workout shows its time as a range', cards.map((s) => (s.time ? s.time.label : 'none')).join(', '));
    j.ok(cards.every((s) => s.time && s.time.hi <= minutes + 5), `Every workout fits the ${minutes} minutes chosen (upper estimate within 5 min)`, cards.map((s) => (s.time ? s.time.label : 'none')).join(', '));
    const session = await fact(page, 'Session length');
    j.ok(/^Session length: \d+–\d+ min$/.test(session), 'Review fact: session length as a range', session);
    j.ok(cards.every((s) => chestMoves(s).length <= maxChest), `No workout has more than ${maxChest} chest movements`, cards.filter((s) => chestMoves(s).length).map((s) => `${s.name}: ${chestMoves(s).join(', ')}`).join(' | ') || 'no chest work');
    const heavy = cards.flatMap(heavyRows);
    const floor = level === 'Beginner' ? 2 : 1;
    j.ok(heavy.every((r) => minRir(r) >= floor), `Heavy barbell compounds keep at least ${floor} rep${floor > 1 ? 's' : ''} in reserve`, heavy.map((r) => `${r.name} ${r.rir}${r.lastRir !== r.rir ? `/${r.lastRir}` : ''} RIR`).join(', ') || 'none in the plan');
    if (level === 'Beginner') {
      const hard = cards.flatMap(hardForBeginner);
      j.ok(hard.length === 0, 'No strict pull-ups, chin-ups or dips for a beginner', hard.join(', ') || cards.flatMap((s) => s.rows.map((r) => r.name)).filter((n) => /Pull|Chin|Dip|Pulldown/.test(n)).join(', '));
    }
    return cards;
  }
  /** Picks the week (days, fixed weekdays, minutes), goal, level and place; leaves the builder on the focus step. */
  async function weekAnswers(j, page, { weekdays, minutes, level, place = 'Full gym', goal = 'Build muscle' }) {
    await vis(btn(page, `${weekdays.length} days a week`)).click();
    await vis(page.getByRole('tab', { name: 'Fixed weekdays', exact: true })).click();
    for (const d of Object.values(SHORT)) {
      const b = vis(btn(page, d));
      const on = (await b.getAttribute('aria-pressed')) === 'true';
      if (on !== weekdays.includes(d)) await b.click();
    }
    await vis(page.getByLabel('Session length', { exact: true }).getByRole('button', { name: `${minutes} min`, exact: true })).click();
    const when = await text(page, /^Training on /);
    j.ok(weekdays.every((d) => when.includes(d)), `Week step: training on ${weekdays.join(', ')}`, when);
    await builderNext(page);
    await vis(page.getByRole('radio', { name: new RegExp(`^${esc(goal)}\\b`) })).click();
    await vis(page.getByRole('tab', { name: level, exact: true })).click();
    await builderNext(page);
    await vis(page.getByRole('radio', { name: new RegExp(`^${esc(place)}\\b`) })).click();
    await builderNext(page);
    return when;
  }
  /** Picks the split card whose name matches `re` (else keeps the suggestion); returns the chosen card. */
  async function pickSplit(page, re) {
    const cards = await h.splitCards(page);
    const want = re ? cards.find((c) => re.test(c.name)) : null;
    if (want && !want.checked) await vis(page.getByRole('radio', { name: want.label, exact: true })).click();
    return want || cards.find((c) => c.checked) || cards.find((c) => c.suggested);
  }
  /** From the focus step through volume and split to the review. */
  async function focusToReview(page, { volume = null, split = null } = {}) {
    await builderNext(page); // › volume and extras
    if (volume) await vis(page.getByRole('radio', { name: new RegExp(`^${esc(volume)}\\b`) })).click();
    await builderNext(page); // › split
    const chosen = await pickSplit(page, split);
    await builderNext(page, 'Choose workouts');
    await builderNext(page, 'Review plan');
    return chosen;
  }
  /** The "Why this plan" text on the review (opened if it is folded). */
  async function whyText(page) {
    const toggle = page.getByRole('button', { name: /^Why this plan/ }).filter({ visible: true });
    if ((await toggle.count()) && (await toggle.first().getAttribute('aria-expanded')) === 'false') await toggle.first().click();
    return (await h.bodyText(page)).replace(/\s+/g, ' ');
  }

  // ───────────── U1: beginner, 3 days ─────────────

  RUN[101] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 3, level: 'Beginner', minutes: '60 min' });
    await focusToReview(page);
    const cards = await checkGenerated(j, page, { level: 'Beginner', minutes: 60, maxSessionSets: 14, maxWeekSets: 45, maxChest: 2 });
    j.ok(cards.every((s) => s.count <= 7), 'At most 7 exercises in a beginner workout', cards.map((s) => s.count).join(', '));
    const why = await whyText(page);
    j.ok(/Workload: \d+ working sets a week/.test(why), '"Why this plan" states the weekly workload', (/Workload: [^.]+\./.exec(why) || ['none'])[0]);
    await j.shot(page, 'review', { key: true });
    const week = planWeek(await stripCells(page));
    await activate(page);
    const tc = await todayCard(page);
    const first = cards.find((s) => s.name === week.Mon);
    // The card shows the figure over its label ("45–55 | minutes"); the review says "45–55 min".
    const tcFlat = tc.replace(/\s*\|\s*/g, ' ');
    j.ok(!!first && tc.includes(first.name) && tcFlat.includes(first.time.label), 'Training’s card shows the same time range as the review', `${first && first.time.label} · ${tc}`);
  };

  // ───────────── U2: the reported plan ─────────────

  RUN[102] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await weekAnswers(j, page, { weekdays: ['Tue', 'Wed', 'Thu', 'Sat', 'Sun'], minutes: 60, level: 'Beginner' });
    const split = await focusToReview(page, { split: /^Upper \/ Lower \+ (Push|PPL)/ });
    j.note(`Split: ${split && split.name}`);
    const strip = planWeek(await stripCells(page));
    j.ok(same(strip, { Tue: 'Upper', Wed: 'Lower', Thu: 'Push', Sat: 'Pull', Sun: 'Legs' }), 'Review: Tue Upper, Wed Lower, Thu Push, Sat Pull, Sun Legs (as reported)', show(strip));
    const cards = await checkGenerated(j, page, { level: 'Beginner', minutes: 60, maxSessionSets: 14, maxWeekSets: 70, maxChest: 2 });
    const push = cards.find((s) => s.name === 'Push');
    j.ok(!!push && chestMoves(push).length <= 2, 'Push: at most two chest movements (was four)', push ? chestMoves(push).join(', ') : 'no Push');
    const pull = cards.find((s) => s.name === 'Pull');
    const vertical = pull ? pull.rows.filter((r) => /Pull-Up|Chin-Up|Pulldown/.test(r.name)).map((r) => r.row) : [];
    j.ok(!!pull && vertical.every((r) => !HARD_BW.test(r) || EASIER.test(r)), 'Pull: a pulldown or assisted pull-up, not a strict pull-up at 6–15 reps', vertical.join(' | ') || 'no vertical pull');
    j.note(`Week: ${weekTotal(cards)} working sets (reported: 90); ${brief(cards)}`);
    await j.shot(page, 'review', { key: true });
    await activate(page);
    const rows = await weekRows(page);
    j.ok(same(rowWeek(rows), strip), 'Training’s week list keeps the same weekdays', show(rowWeek(rows)));
    await goToDay(page, addDays(MON, 1));
    await open(page, 'training');
    const tc = await todayCard(page);
    j.ok(tc.includes('Upper') && tc.includes('Start workout'), 'Tuesday: Upper with Start', tc.replace(/\n+/g, ' | '));
  };

  // ───────────── U3: intermediate, 5 days ─────────────

  RUN[103] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 5, level: 'Intermediate', minutes: '60 min' });
    await focusToReview(page);
    const cards = await checkGenerated(j, page, { level: 'Intermediate', minutes: 60, maxSessionSets: 20, maxWeekSets: 100, maxChest: 3 });
    const sets = await h.weeklySets(page);
    // Revised in 1.6 (TR-12): "4 direct sets for every listed muscle" scored a press as nothing for
    // the triceps and a row as nothing for the rear delts, and asked for isolation work a coach
    // would not add. Now every major area reaches 6 sets a week (direct + half where it helps) and
    // side delts, biceps and triceps have a direct exercise; smaller areas are reported only.
    const cov = h.coverage(sets, { level: 'Intermediate', direct: ['Side delts', 'Biceps', 'Triceps'] });
    j.ok(!cov.short.length && !cov.noDirect.length, `Every major muscle gets at least ${cov.floor} sets a week (direct + half where it helps), side delts and arms directly`, `${cov.major}${cov.short.length ? ` · short: ${cov.short.join(', ')}` : ''}${cov.noDirect.length ? ` · no direct: ${cov.noDirect.join(', ')}` : ''}`);
    j.note(`Smaller muscles: ${cov.minor}`);
    j.note(`Week: ${weekTotal(cards)} working sets; ${brief(cards)}`);
    await j.shot(page, 'review', { key: true });
  };

  // ───────────── U4: advanced, 6-day PPL, higher volume ─────────────

  RUN[104] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 6, level: 'Advanced', minutes: '75 min' });
    const split = await focusToReview(page, { volume: 'Standard', split: /^Push \/ Pull \/ Legs$|^Push \/ Pull \/ Legs ×2/ });
    j.note(`Split: ${split && split.name}`);
    const standard = await sessionCards(page);
    await h.builderBack(page, 3);
    j.ok(/· Volume and extras$/i.test(await h.builderStep(page)), 'Back on the volume step', await h.builderStep(page));
    await vis(page.getByRole('radio', { name: /^High\b/ })).click();
    await builderNext(page);
    await pickSplit(page, split ? new RegExp(`^${esc(split.name)}$`) : null);
    await builderNext(page, 'Choose workouts');
    await builderNext(page, 'Review plan');
    const cards = await checkGenerated(j, page, { level: 'Advanced', minutes: 75, maxSessionSets: 25, maxChest: 4 });
    j.ok(weekTotal(cards) > weekTotal(standard) && weekTotal(cards) >= 100, 'Higher volume: more weekly sets than standard, and at least 100', `${weekTotal(standard)} → ${weekTotal(cards)} a week`);
    j.ok(cards.length === 6, 'Six workouts a week', cards.map((s) => s.name).join(', '));
    j.note(brief(cards));
    await j.shot(page, 'review', { key: true });
  };

  // ───────────── U5: low volume, high effort ─────────────

  RUN[105] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 4, level: 'Intermediate', minutes: '45 min' });
    await builderNext(page); // › volume
    const sel = await pressed(page);
    j.ok(sel.includes('Working sets per exercise: automatic'), 'Sets per exercise default to Auto (two sets is a choice, not the default)', sel.join(' | '));
    await vis(page.getByRole('radio', { name: /^Low\b/ })).click();
    await j.shot(page, 'volume');
    await builderNext(page);
    await pickSplit(page, null);
    await builderNext(page, 'Choose workouts');
    await builderNext(page, 'Review plan');
    const cards = await checkGenerated(j, page, { level: 'Intermediate', minutes: 45, maxSessionSets: 14, maxChest: 3 });
    const rows = cards.flatMap((s) => s.rows).filter((r) => r.rir != null);
    const light = rows.filter((r) => !(HEAVY.test(r.name) && HEAVY_LIFT.test(r.name)));
    j.ok(light.length > 0 && light.filter((r) => minRir(r) <= 1).length >= light.length / 2, 'Most machine, cable and isolation sets are taken to 0–1 reps in reserve', light.map((r) => `${r.name} ${r.rir}${r.lastRir !== r.rir ? `/${r.lastRir}` : ''}`).join(', '));
    j.ok(rows.every((r) => r.sets <= 3), 'No exercise has more than 3 working sets', rows.filter((r) => r.sets > 3).map((r) => r.row).join(' | ') || 'all ≤ 3');
    j.note(`Week: ${weekTotal(cards)} working sets; ${brief(cards)}`);
    await j.shot(page, 'review', { key: true });
  };

  // ───────────── U6: machine-based gym ─────────────

  RUN[106] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 3, level: 'Beginner', minutes: '45 min', place: 'Machines only' });
    await focusToReview(page);
    const cards = await checkGenerated(j, page, { level: 'Beginner', minutes: 45, maxSessionSets: 14, maxChest: 2 });
    const all = cards.flatMap((s) => s.rows.map((r) => r.name));
    const FREE = /Barbell|Dumbbell|Kettlebell|EZ|Trap Bar|Landmine/i;
    const bad = all.filter((n) => FREE.test(h.equipOf(n) || ''));
    j.ok(all.length >= 9 && bad.length === 0, 'No barbell, dumbbell or kettlebell exercises', `${all.length} exercises: ${[...new Set(all.map((n) => h.equipOf(n) || '(bodyweight)'))].join(', ')}${bad.length ? `; not allowed: ${bad.join(', ')}` : ''}`);
    await j.shot(page, 'review', { key: true });
  };

  // ───────────── U7: home dumbbells ─────────────

  RUN[107] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 4, level: 'Beginner', minutes: '45 min', place: 'Home dumbbells' });
    await focusToReview(page);
    const cards = await checkGenerated(j, page, { level: 'Beginner', minutes: 45, maxSessionSets: 14, maxChest: 2 });
    const all = cards.flatMap((s) => s.rows.map((r) => r.name));
    const NOT = /Barbell|Cable|Machine|Smith|Plate-Loaded|Selectorized|Hammer|EZ|Trap Bar|Landmine|Sled|Lever|Assisted/i;
    const bad = all.filter((n) => NOT.test(h.equipOf(n) || ''));
    j.ok(all.length >= 12 && bad.length === 0, 'Every exercise uses dumbbells, a bench or bodyweight', `${all.length} exercises: ${[...new Set(all.map((n) => h.equipOf(n) || '(bodyweight)'))].join(', ')}${bad.length ? `; not allowed: ${bad.join(', ')}` : ''}`);
    await j.shot(page, 'review', { key: true });
  };

  // ───────────── U8: several priority muscles ─────────────

  RUN[108] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 4, level: 'Intermediate', minutes: '60 min' });
    await focusToReview(page);
    const base = await h.weeklySets(page);
    const baseCards = await sessionCards(page);
    await h.builderBack(page, 4);
    j.ok(/· Focus muscles$/i.test(await h.builderStep(page)), 'Back to the focus step', await h.builderStep(page));
    const AREAS = ['Chest', 'Side delts', 'Biceps', 'Glutes', 'Calves'];
    for (const m of AREAS) await vis(page.getByRole('button', { name: new RegExp(`^${esc(m)}: not chosen\\.`) })).click();
    await j.shot(page, 'focus');
    await focusToReview(page);
    const prio = await h.weeklySets(page);
    const cards = await checkGenerated(j, page, { level: 'Intermediate', minutes: 60, maxSessionSets: 20, maxChest: 3 });
    j.ok(AREAS.every((m) => prio[m] && prio[m].priority), 'Every focus area is listed in the weekly breakdown and marked', AREAS.map((m) => `${m} ${prio[m] ? `${prio[m].sets}${prio[m].priority ? ' ★' : ''}` : 'missing'}`).join(', '));
    j.ok(AREAS.filter((m) => prio[m] && base[m] && prio[m].sets > base[m].sets).length >= 4, 'Focus areas get more direct sets than without a focus', AREAS.map((m) => `${m} ${base[m] ? base[m].sets : '?'} → ${prio[m] ? prio[m].sets : '?'}`).join(', '));
    j.ok(weekTotal(cards) <= weekTotal(baseCards) + 4, 'The week does not grow: focus sets are moved, not added', `${weekTotal(baseCards)} → ${weekTotal(cards)} working sets a week`);
    const labels = await page.locator('[aria-label*=" sets a week"]').evaluateAll((els) => els.filter((e) => !e.closest('[inert]')).map((e) => e.getAttribute('aria-label')));
    const split = labels.filter((l) => /direct work/.test(l) && /plus about [\d.]+ from exercises where it helps/.test(l));
    j.ok(split.length >= 3, 'The breakdown shows direct sets apart from secondary sets', split.slice(0, 4).join(' | '));
    const why = await whyText(page);
    // The reason names the sets moved and where they came from ("… by moving them …: 2 to glutes from quads …").
    const moved = /Focus areas get their extra sets by moving them[^.]*\d+ to [a-z ]+ from [a-z ]+[^.]*\./.exec(why);
    j.ok(!!moved, '"Why this plan" explains where the focus sets came from', moved ? moved[0].trim() : why.slice(0, 300));
    j.note(Object.entries(prio).map(([k, v]) => `${k} ${base[k] ? base[k].sets : '-'}→${v.sets}`).join(', '));
    await j.shot(page, 'review', { key: true });
  };

  // ───────────── U9: a fully custom routine ─────────────

  RUN[109] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Build from scratch');
    await builderAnswers(j, page, { days: 2, level: 'Intermediate', minutes: '45 min' });
    await builderNext(page);
    await builderNext(page);
    await builderNext(page, 'Choose workouts');
    for (const s of await h.slotRows(page)) await h.chooseVersion(page, s.name, (l) => /^Your own exercises/.test(l));
    await builderNext(page, 'Review plan');
    const WANT = [
      ['Goblet Squat', 'Push-Up', 'Plank'],
      ['Romanian Deadlift (Dumbbell)', 'Lat Pulldown', 'Biceps Curl (Dumbbell)'],
    ];
    const sessions = await reviewSessions(page);
    for (const [i] of sessions.entries()) {
      await page.getByRole('button', { name: 'Add exercise', exact: true }).filter({ visible: true }).nth(i).click();
      await page.waitForURL(/\/exercises\/pick/);
      for (const q of WANT[i]) {
        const search = vis(page.getByLabel('Search exercises', { exact: true }));
        await search.fill(q);
        await vis(page.getByRole('checkbox', { name: new RegExp(`^${esc(q)}( \\([^)]+\\))?, `) })).first().click();
        await search.fill('');
      }
      await vis(page.getByRole('button', { name: /^Add 3$/ })).click();
      await page.waitForURL(/\/plans\/build/);
    }
    // Two sets on the first exercise (a custom choice, not the default).
    const first = (await reviewSessions(page))[0];
    const row = first.exercises[0];
    j.ok(!/^.+, 2 × /.test(row), 'Added exercises do not default to 2 sets', row);
    await vis(page.getByRole('button', { name: `${row}. Edit`, exact: true })).click();
    const ed = page.locator('[aria-modal="true"]').last();
    await ed.waitFor();
    const setsField = ed.getByRole('button', { name: 'Decrease Working sets', exact: true });
    const target = Number((/, (\d+) × /.exec(row) || [])[1] || 3);
    for (let k = target; k > 2; k--) await setsField.first().click();
    await closeSheet(ed);
    const after = (await reviewSessions(page))[0].exercises[0];
    j.ok(/, 2 × /.test(after), 'The first exercise now has 2 sets', after);
    await page.getByLabel('Plan name', { exact: true }).fill('Two-day routine');
    await j.shot(page, 'review', { key: true });
    const t = await activate(page);
    j.ok(/^Training plan active\./.test(t), 'The custom routine is activated in one tap', t);
    const rows = await weekRows(page);
    j.ok(rows.filter((r) => r.title !== 'Rest').length === 2, 'Training lists both workouts this week', show(rowWeek(rows)));
    const tc = await todayCard(page);
    if (/Start workout/.test(tc)) {
      await vis(btn(page, 'Start workout')).click();
      await page.waitForURL(/\/workout$/, { timeout: 20_000 });
      const names = await exerciseNames(page);
      j.ok(names.length === 3, 'Start opens the custom workout', names.join(', '));
      await discardWorkout(page);
    } else j.note(`Today: ${tc.replace(/\n+/g, ' | ')}`);
  };

  // ───────────── U13: log a realistic Push workout ─────────────

  /** A plausible first-time working weight by equipment (null = bodyweight). */
  const startKg = (name) => {
    const e = h.equipOf(name) || '';
    if (/Barbell|Smith|EZ|Trap/.test(e)) return 50;
    if (/Dumbbell|Kettlebell/.test(e)) return 16;
    if (/Cable|Machine|Plate|Selectorized|Lever|Hammer/.test(e)) return 30;
    return null;
  };
  /** Where set `label` of card `c` sits relative to the rest timer and dock. */
  async function besideDock(c, label) {
    return vis(c.getByRole('checkbox', { name: new RegExp(`^(Complete ${esc(label)}|${esc(label)} done\\. Tap to undo)$`) }))
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        // The dock is the part of the screen below the scrolling list: the child, on the timer's
        // side, of the closest element that holds both the timer and this row. (Not "the first
        // ancestor as wide as the window": on desktop the dock sits in the content column beside
        // the sidebar, and that rule climbed to the page root, whose top is 0.)
        const skip = [...document.querySelectorAll('[aria-label="Skip rest"]')].pop();
        let dock = null;
        for (let p = skip; p && p.parentElement; p = p.parentElement) {
          if (p.parentElement.contains(el)) {
            dock = p;
            break;
          }
        }
        const top = dock ? dock.getBoundingClientRect().top : window.innerHeight;
        return { rowTop: Math.round(r.top), rowBottom: Math.round(r.bottom), dockTop: Math.round(top), viewport: window.innerHeight, visible: r.top >= 0 && r.bottom <= top };
      })
      .catch(() => null);
  }
  const skipRest = async (page) => {
    if (await shows(vis(btn(page, 'Skip rest')), 1500)) await vis(btn(page, 'Skip rest')).click();
  };

  RUN[113] = async (j) => {
    const { page } = await j.open();
    await seed(page, h.server, { empty: true, now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 3, level: 'Intermediate', minutes: '60 min' });
    await focusToReview(page, { split: /^Push \/ Pull \/ Legs$/ });
    const week = planWeek(await stripCells(page));
    const push = (await sessionCards(page)).find((s) => s.name === week.Mon);
    j.ok(!!push && /Push/.test(push.name), 'Monday’s workout is Push', show(week));
    await activate(page);
    await vis(btn(page, 'Start workout')).click();
    await page.waitForURL(/\/workout$/, { timeout: 20_000 });
    const names = await exerciseNames(page);
    j.ok(names.length === push.rows.length && names.every((n, i) => n === push.rows[i].name), 'The workout opens with the reviewed Push exercises', names.join(', '));

    let taps = 0;
    let fields = 0;
    let logged = 0;
    const NOTE = 'Elbows tucked, pause on the chest';
    const half = Math.ceil(names.length / 2);
    for (const [i, name] of names.entries()) {
      if (i === half) {
        // Mid-workout reload: everything ticked, typed and noted comes back.
        await reload(page);
        await page.waitForURL(/\/workout$/, { timeout: 20_000 });
        const c0 = card(page, names[0]);
        const back = [];
        for (let k = 1; k <= push.rows[0].sets; k++) back.push(await h.setInputs(c0, `Set ${k}`));
        j.ok(back.every((x) => x.done && x.reps), 'After a reload mid-workout: the first exercise’s sets are still ticked with their numbers', back.map((x) => `${x.kg ?? '–'}×${x.reps}${x.done ? ' ✓' : ''}`).join(', '));
        j.ok(await shows(vis(c0.getByRole('button', { name: `Note: ${NOTE}. Edit`, exact: true }))), 'The note typed earlier is still there after the reload');
      }
      const row = push.rows[i];
      const c = card(page, name);
      const kg = startKg(name);
      const reps = row.reps ? row.reps[1] : 10;
      await h.setValues(c, 'Set 1', kg, reps, row.rir);
      fields += (kg != null ? 1 : 0) + 1 + ((await c.getByLabel('Set 1 reps in reserve', { exact: true }).count()) && row.rir != null ? 1 : 0);
      await h.tick(c, 'Set 1');
      taps++;
      logged++;
      if (i === 0) {
        await page.waitForTimeout(400);
        const pos = await besideDock(c, 'Set 2');
        j.ok(!!pos && pos.visible, 'After the first tick, Set 2 stays in view above the rest timer', JSON.stringify(pos));
        const timer = await text(page, /^Next: /).catch(() => '');
        j.ok(/Set 2/.test(timer), 'The rest timer names the next set', timer);
        await j.shot(page, 'resting', { key: true });
        await skipRest(page);
        await vis(c.getByRole('button', { name: `Add a note to ${name}`, exact: true })).click();
        taps++;
        const field = vis(page.getByLabel(`Note for ${name}`, { exact: true }));
        await field.fill(NOTE);
        await page.locator('[aria-modal="true"]').last().getByRole('button', { name: 'Done', exact: true }).click();
        taps++;
      } else await skipRest(page);
      for (let k = 2; k <= row.sets; k++) {
        await h.tick(c, `Set ${k}`);
        taps++;
        logged++;
        await skipRest(page);
      }
      const s2 = row.sets > 1 ? await h.setInputs(c, 'Set 2') : null;
      if (i === 0) j.ok(!s2 || (s2.done && s2.kg === (kg == null ? s2.kg : String(kg)) && s2.reps === String(reps)), 'Set 2 records Set 1’s numbers with one tap', s2 ? `${s2.kg}×${s2.reps}` : 'one set');
    }
    j.note(`${logged} working sets: ${taps} taps and ${fields} typed fields (${(taps / logged).toFixed(2)} taps a set; numbers typed only on each exercise’s first set). Rest timers skipped by the test, not counted.`);
    await h.finishWorkout(page);
    await j.shot(page, 'summary');
    await h.saveSummary(page);
    await open(page, 'training');
    const rows = await weekRows(page);
    j.ok(rows.find((r) => r.day === 'Monday').state === 'done' && /^1 of 3 done$/.test(await weekDone(page)), 'Training: Monday’s Push is done, 1 of 3 this week', await weekDone(page));
    j.ok((await h.historyCount(page)) === 1, 'History has the workout');
  };

  // ───────────── U14: complete a workout, then progression ─────────────

  RUN[114] = async (j) => {
    const { page } = await j.open();
    let tpl;
    const BENCH = 'Bench Press (Barbell)';
    const LATERAL = 'Lateral Raise (Dumbbell)';
    await seed(page, h.server, {
      empty: true,
      now: T0,
      extend: (b) => {
        // As saved from a training plan: a rep range and effort, no fixed reps per set, so the
        // empty fields show last time's numbers and a suggestion can only arrive through "Use".
        tpl = h.addTemplate(b, 'Push', [
          { id: 'bench-press-barbell', sets: 3, repMin: 6, repMax: 8, rir: 2, targetReps: null },
          { id: 'lateral-raise-dumbbell', sets: 3, repMin: 12, repMax: 15, rir: 1, targetReps: null },
        ]);
        h.addSession(b, {
          date: '2026-12-10',
          name: 'Push',
          templateId: tpl,
          exercises: [
            { id: 'bench-press-barbell', name: BENCH, load: 'total', repMin: 6, repMax: 8, rir: 2, sets: [[70, 7, 2], [70, 7, 2], [70, 7, 2]] },
            { id: 'lateral-raise-dumbbell', name: LATERAL, load: 'per_dumbbell', repMin: 12, repMax: 15, rir: 1, sets: [[10, 13, 1], [10, 13, 1], [10, 13, 1]] },
          ],
        });
      },
    });
    const planned = await h.templateExercises(page, tpl);
    const plannedRows = await page.getByRole('button', { name: /^\d+\. .+\. \d+ working sets?\./ }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    await h.startSaved(page, tpl);
    const bench = card(page, BENCH);
    const lat = card(page, LATERAL);
    const sugOf = async (c) => {
      const l = c.locator('[aria-label^="Suggestion: "]');
      return (await l.count()) ? l.first().getAttribute('aria-label') : null;
    };
    const ph = async (c, label) => `${await c.getByLabel(`${label} weight in kg`, { exact: true }).getAttribute('placeholder')} × ${await c.getByLabel(`${label} reps`, { exact: true }).getAttribute('placeholder')}`;
    const b1 = await sugOf(bench);
    j.ok(/^Suggestion: Try 70 kg × 8\. .{12,}/.test(b1 || ''), 'Bench (3 × 7 at 70 kg last time, range 6–8): “Try 70 kg × 8” with a reason', b1);
    // 1.6: one more rep at the same weight is today's target, so the rows, the dock and the
    // suggestion agree (more weight still waits for "Use"; see below).
    j.ok((await ph(bench, 'Set 1')) === '70 × 8', 'Same weight, one more rep: Set 1 already shows today’s target, 70 × 8', await ph(bench, 'Set 1'));
    const l1 = await sugOf(lat);
    j.ok(/^Suggestion: Try 10 kg each × 14\. .{12,}/.test(l1 || ''), 'Lateral raise (3 × 13 at 10 kg each, range 12–15): “Try 10 kg each × 14” with a reason', l1);
    await j.shot(page, 'suggestions', { key: true });

    // The bench is logged by hand; the lateral raise is ticked as shown.
    await h.logSets(page, BENCH, [[70, 8, 2], [70, 8, 2], [70, 8, 2]]);
    await skipRest(page);
    j.ok((await lat.getByRole('button', { name: /^Use suggestion for / }).count()) === 0 && (await ph(lat, 'Set 1')) === '10 × 14', 'No “Use” needed for one more rep: the lateral raise rows show 10 × 14', await ph(lat, 'Set 1'));
    for (const k of [1, 2, 3]) {
      await h.tick(lat, `Set ${k}`);
      await skipRest(page);
    }
    await h.finishWorkout(page);
    await h.saveSummary(page);
    const after = await h.templateExercises(page, tpl);
    const afterRows = await page.getByRole('button', { name: /^\d+\. .+\. \d+ working sets?\./ }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    // The rows also say what was lifted last time ("Last time 70 × 8."), which a finished workout
    // rightly changes; the plan is everything else on the row, and the saved rows themselves.
    const plan = (rows) => rows.map((r) => r.replace(/ Last time [^.]*\./, ''));
    j.ok(JSON.stringify(after) === JSON.stringify(planned), 'The saved workout’s rows are unchanged: no weights or reps rewritten without approval', JSON.stringify(after).slice(0, 300));
    j.ok(JSON.stringify(plan(afterRows)) === JSON.stringify(plan(plannedRows)), 'The saved workout shows the same plan (only “Last time” moved on)', `${plannedRows.join(' | ')} → ${afterRows.join(' | ')}`);

    // Next Push, three days later: the bench reached the top of its range on every set.
    await goToDay(page, addDays(MON, 3));
    await h.startSaved(page, tpl);
    const b2 = await sugOf(card(page, BENCH));
    j.ok(/^Suggestion: Try 72\.5 kg × 6\. .{12,}/.test(b2 || ''), 'Next time: 3 × 8 at 70 kg (the top of 6–8, 2 RIR) → “Try 72.5 kg × 6”, with the reason', b2);
    j.ok((await ph(card(page, BENCH), 'Set 1')) === '70 × 8', 'Still not applied: Set 1 shows last time, 70 × 8, until “Use”', await ph(card(page, BENCH), 'Set 1'));
    const l2 = await sugOf(card(page, LATERAL));
    j.ok(/^Suggestion: Try 10 kg each × 15\. /.test(l2 || ''), 'Lateral raise after 3 × 14: “Try 10 kg each × 15”', l2);
    await j.shot(page, 'next-time');
    await discardWorkout(page);
    await open(page, 'training');
    const strength = await h.strengthRows(page).catch(() => []);
    j.note(`Strength progress: ${JSON.stringify(strength).slice(0, 300)}`);
  };
  // ───────────── U16 (1.7): why this exercise, locks and kept exercises ─────────────

  /** The review's exercise row for `name` in workout `session` ("Bench Press (Barbell), locked, 3 × 6–10 reps …"). */
  async function reviewRow(page, session, name) {
    const sessions = await reviewSessions(page);
    const s = sessions.find((x) => x.name === session);
    return s ? s.exercises.find((r) => exName(r) === name) || null : null;
  }

  RUN[116] = async (j) => {
    const { page } = await j.open();
    // The default seed has an active upper/lower plan: the builder keeps its exercises.
    await seed(page, h.server, { now: T0 });
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 5, level: 'Intermediate', minutes: '60 min' });
    await focusToReview(page);
    const keeps = await shows(vis(page.getByText(/^Keeps the exercises from /)), 6000);
    j.ok(keeps, 'Review: says it keeps the current plan’s exercises where they fit, with a way to pick fresh ones', keeps ? await text(page, /^Keeps the exercises from /) : 'not shown');
    j.ok(await shows(vis(btn(page, 'Pick fresh exercises')), 3000), 'Review: “Pick fresh exercises” is offered');
    const sessions = await reviewSessions(page);
    const upper = sessions.find((x) => /^Upper/.test(x.name));
    j.ok(!!upper && upper.exercises.length >= 4, 'Review: the Upper workout is listed with its exercises', upper ? upper.exercises.map(exName).join(', ') : sessions.map((x) => x.name).join(', '));
    const first = upper.exercises[0];
    const name = exName(first);
    await vis(page.getByRole('button', { name: `${first}. Edit`, exact: true })).click();
    const sh = sheetOf(page, name);
    await sh.waitFor();
    await h.animationsDone(page);
    const whyBtn = sh.getByRole('button', { name: 'Why this exercise?', exact: true });
    j.ok((await whyBtn.count()) === 1 && (await whyBtn.getAttribute('aria-expanded')) === 'false', 'Exercise sheet: “Why this exercise?” is there, folded');
    await whyBtn.click();
    const lines = await sh.locator('div[dir="auto"], span').evaluateAll((els) => [...new Set(els.map((e) => (e.textContent || '').trim()).filter((t) => /^(Main lift|Second|Isolation work|Extra compound|Kept from|Locked by|Chest work|Long-length|A supported|One of your|You've logged|The week's only|Extra work|Stable machine|A different movement)/.test(t)))]);
    j.ok(lines.length >= 2 && /^Main lift for /.test(lines[0]), 'Why this exercise? opens with the lift’s job, then what made it the pick or how the week fits', lines.join(' | '));
    await j.shot(page, 'why', { key: true });
    const sw = sh.getByRole('switch', { name: 'Lock in my plan', exact: true });
    await sw.click();
    j.ok((await sw.getAttribute('aria-checked')) === 'true', '“Lock in my plan” switches on');
    await closeSheet(sh);
    const lockedRow = await reviewRow(page, upper.name, name);
    j.ok(!!lockedRow && /, locked, /.test(lockedRow), 'The row says the exercise is locked', lockedRow);

    // Change an answer (60 → 75 minutes): the plan is rebuilt and the lock stays.
    for (let n = 0; n < 9 && !/· Your week$/i.test(await h.builderStep(page)); n++) await h.builderBack(page);
    await vis(page.getByLabel('Session length', { exact: true }).getByRole('button', { name: '75 min', exact: true })).click();
    await builderNext(page); // › goal
    await builderNext(page); // › place
    await builderNext(page); // › focus
    await focusToReview(page);
    const after = await reviewRow(page, upper.name, name);
    j.ok(!!after && /, locked, /.test(after), 'After changing the session length, the locked exercise is still in Upper and still locked', after || (await reviewSessions(page)).map((x) => `${x.name}: ${x.exercises.map(exName).join(', ')}`).join(' / '));

    // Pick fresh exercises: everything is chosen again, except the lock.
    await btn(page, 'Pick fresh exercises').click();
    const ok = page.getByRole('button', { name: 'Pick fresh', exact: true });
    if (await shows(ok, 2500)) await ok.click();
    j.ok(await shows(vis(btn(page, 'Keep my exercises')), 6000), 'Fresh picks: the button now offers to keep the exercises again');
    const fresh = await reviewRow(page, upper.name, name);
    j.ok(!!fresh && /, locked, /.test(fresh), 'Fresh picks keep the locked exercise', fresh);
    await j.shot(page, 'fresh');

    // Saved with the plan, the lock is remembered for the next build.
    await h.saveBuiltPlan(page);
    await builderStart(page, 'Recommended for me');
    await builderAnswers(j, page, { days: 5, level: 'Intermediate', minutes: '60 min' });
    await focusToReview(page);
    const again = await reviewRow(page, upper.name, name);
    j.ok(!!again && /, locked, /.test(again), 'Building again later: the lock was remembered', again);
  };
};
