# 17. Apple Health, steps and other devices

Forge is a web app (a PWA). A web app on an iPhone cannot read Apple Health: Safari offers no
HealthKit access, and Apple gives HealthKit only to native apps. So Forge 1.8 brings Health data
in three ways, from most to least automatic:

| Way | What it brings | Automatic? | Needs |
|---|---|---|---|
| **A. Shortcuts** (Account › Apple Health) | steps, and optionally sleep, weight, distance, active energy, resting heart rate | Yes, once a day, by a Shortcuts automation | A Forge account (sync), the free Shortcuts app |
| **B. File import** (Health › Connections › Import a file) | steps, sleep, weight, heart rate and more from the Health app's export | No, by hand | Nothing; works without an account |
| **C. Native app** (HealthKit, Health Connect) | everything, in the background | Yes | Not available: see the last section |

> **Testing status.** The server side of A (the key, the receiving function, replace-not-add,
> range checks, the 60-day window and the daily limit) is covered by SQL tests and by an
> end-to-end journey that sends requests shaped like the shortcut's (`e2e/accounts.cjs`, journey
> E). **The shortcut itself has not been run on a physical iPhone.** The Shortcuts action names
> below follow iOS 18 and published descriptions of the actions; Apple renames them from time to
> time. Everything marked "check on an iPhone" needs a person with an iPhone to confirm it.

## A. Shortcuts: how it works

1. In **Profile › Account & sync › Apple Health**, the person taps **Connect: make my key**. The
   server makes a random personal key (`fhs_` and 48 hex characters), stores only its SHA-256
   fingerprint, and shows the key once.
2. The person builds a shortcut that reads today's totals from Health and sends them, with the
   key, to the Forge server's `health_ingest` function (the screen lists each action).
3. A Shortcuts automation runs it every evening.
4. Forge receives the values at its next sync and shows them under Health with the source
   "Apple Health" and the time it last arrived.

### What the key can and cannot do

- It can only **write** a few numbers for **one** account: steps, distance, active energy,
  resting heart rate, sleep minutes and weight, for a date between 60 days ago and tomorrow.
- It cannot read anything, sign in, change settings or reach anyone else's data.
- It is not an administrator key. The shortcut also carries the project's public key (the same
  one every visitor's browser has); no secret or service key is ever in a shortcut.
- At most 300 sends a day per key. Values out of range (for example more than 200,000 steps, or
  a weight under 20 kg) are refused.
- **Make a new key** stops the old one at once; **Disconnect** stops it and removes the link.
  Deleting the account removes it too.

### Repeated sends never add up

Each send **replaces** that day's Apple Health values (row `ahs-act-<date>` in the account). If
the shortcut runs three times on the same evening, the day keeps the last value; it is never
the sum. Journey E sends 8,412 and then 9,034 for the same day and checks that Forge shows
9,034, not 17,446.

A **zero** for steps, distance, active energy or sleep is not saved: it usually means Health had
no samples yet (a Watch that hadn't synced, a night that wasn't tracked), and saving it would
replace the day's real number. The reply lists it under `ignored_zero`, and Account › Apple
Health says so. A send with only zeros saves nothing. Tested in
`supabase/tests/70_accounts_health_link.test.sql`.

### Steps from several places are never added together

Forge keeps one value per day **per source** and shows the highest-priority one (this is the
default order; **Health › Connections** can change it):

1. steps typed in Forge (manual),
2. Apple Health (shortcut or file import),
3. Health Connect,
4. any other file.

So a manual entry, a shortcut send and a file import for the same day give one number, never
their total. The Steps screen shows which source the number came from.

### Things to check on an iPhone

- [ ] The action names: **Find Health Samples**, **Calculate Statistics**, **Format Date**,
      **Get Contents of URL**, and **Automation › Time of Day › Run Immediately**.
- [ ] With an Apple Watch, whether the sum of step samples matches the Health app. Published
      reports say it can be too high, because the shortcut adds up the samples from both the
      iPhone and the Watch while the Health app removes the overlap. The fix in the app's
      instructions is a **Source** filter on Find Health Samples, so only one device is read.
- [ ] Whether the automation runs while the iPhone is locked. Health data is protected while the
      phone is locked, so an automation that runs then may get no data. The instructions suggest
      a late-evening time and running it by hand if a day is missing.
- [ ] That the first run asks for permission to read Health and to contact the server, and that
      a successful send shows `{"ok":true,...}`.
- [ ] Time zones: the shortcut sends the date formatted on the phone (`yyyy-MM-dd`), so the day
      is the phone's local day, the same day Forge uses.

## B. File import

**Health › Connections › Import a file** reads the `export.zip` (or `export.xml`) that the Health app
makes under **Profile picture › Export All Health Data**. The import is repeat-safe: importing
the same file twice, or two overlapping exports, keeps one value per day per source. It needs no
account. It is not automatic: Apple offers no way for a web app to ask for a new export.

## C. Native HealthKit and Health Connect (research; not built)

- **Apple HealthKit** is only for native iOS apps. A web app cannot use it. Putting Forge in a
  native shell (Expo can build one from this code base) would work technically, but:
  - installing it on an iPhone without the App Store needs Xcode on a Mac. With a free Apple ID
    ("Personal Team") the app stops opening after 7 days and has to be reinstalled, and developer
    forum reports say free teams can't always enable HealthKit;
  - TestFlight and the App Store need the paid Apple Developer Program.

  So it is not part of this phase, which must not need paid memberships.
- **Android Health Connect** is also only for native Android apps. An Android build could be
  installed directly (sideloaded) for free, but publishing it on Google Play needs a one-time paid
  developer account and Google's review of the health permissions. Not built in this phase.

If a native app is ever built, its import should write the same per-source daily rows
(`apple_health` or `health_connect`), so the rule that sources are never added together keeps
holding.

Sources: [Find Health Samples action](https://matthewcassinelli.com/actions/find-health-samples/),
[steps summed twice with an Apple Watch](https://talk.macpowerusers.com/t/shortcut-to-calculate-sum-of-steps-walked-for-the-week/37000),
[HealthKit and free developer accounts](https://developer.apple.com/forums/thread/722522),
[Configuring HealthKit access](https://developer.apple.com/documentation/xcode/configuring-healthkit-access),
[Health Connect aggregation](https://developer.android.com/health-and-fitness/health-connect/aggregate-data).
