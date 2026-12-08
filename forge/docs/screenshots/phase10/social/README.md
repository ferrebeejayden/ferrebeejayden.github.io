# Progression on Friends: screenshots

**Chromium phone emulation, not physical devices.** Taken with Playwright by
[`e2e/progression-social-shots.cjs`](../../../../e2e/progression-social-shots.cjs) at 390 × 844 and
412 × 915 CSS px, 2× (dark mode).

**Test build, not real data.** Shots 01–10 come from a web build made with
`EXPO_PUBLIC_SOCIAL_STUB=1`, which replaces the Friends server with an in-memory stand-in. "Sam
Rivera" and "Jo Okafor" and everything they share are that stand-in's demo people. "Your"
progression (Jay: level 11 and so on) is a fixture the test page injects, because the progression
engine isn't wired into this build yet. A real build never shows demo people or sample numbers.
Shot 11 is a normal build with no server configured.

| # | Screen | Shows |
|---|---|---|
| 01 | Friends settings → Progression | The new switches, all off by default, with the level disclaimer |
| 02 | Friends settings → Progression | Level, mastery, streak and leaderboards switched on |
| 03 | Feed | A friend's PR with their mastery rank (they share mastery) |
| 04 | Friend profile | Level, weekly streak, attributes and top mastery ranks a friend shares |
| 05 | Friend profile, further down | Pinned achievements, "as of" date, Compare, Remove friend and Block |
| 06 | Compare | Side by side, only what both people share, including common exercises |
| 07 | Leaderboards | Consistency over 4 weeks (opt-in, friends only) |
| 08 | Leaderboards | Plan completion |
| 09 | Progress challenge | The consent dialog before joining |
| 10 | Progress challenge | Its board, scored on the server from weekly summaries |
| 11 | Friends, no server configured | The honest "needs the optional Forge server" state |

Files: `<nn>-<screen>-390x844.jpg` and `<nn>-<screen>-412x915.jpg`. `results.json` lists, per
shot, horizontal overflow, controls smaller than 44 × 44 CSS px and console errors (all empty
for this set).

Refresh:

```sh
EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out /tmp/stub
node scripts/build-pwa.mjs --base /forge --out /tmp/plain
NODE_PATH=$(npm root -g) node e2e/progression-social-shots.cjs /tmp/stub /tmp/plain docs/screenshots/phase10/social
```
