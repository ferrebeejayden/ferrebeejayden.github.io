# 10. Friends and the optional free backend

Forge works fully without an account or a server. Logging, templates, programs, nutrition,
body and progress data, analytics, backups (**Profile → Export & import**) and every setting
live on the device. The live site, https://ferrebeejayden.github.io/forge/, runs like this
today ("local-only mode"), and nothing in this guide takes that away: people who never sign
in keep using everything above.

An optional, free Supabase project adds:

- **Accounts (Forge 1.8):** create an account with an email address and a password, confirm
  the email, sign in on any device, reset a forgotten password, change email or password, and
  delete the account. Using Forge without an account stays possible.
- **Sync:** a copy of your data in your account, so it is the same on your phone and computer
  and survives a lost phone. Everything is still saved on the device first and works offline.
- **Apple Health through Shortcuts:** an iPhone shortcut sends the day's steps, sleep and
  weight to your account (section 15).
- **Friends:** profiles, invite links, a feed of posted workouts and PRs with kudos, shared
  templates and programs, and small challenges. Optionally, friends can also see the levels,
  ranks, streak and achievements each person chooses to share, compare them, and take part in
  opt-in leaderboards (section 9).
- **Delete account:** removes everything the server holds about a person.
- **Online food search on the web** (optional): the `food-search` function holds a free USDA
  key, so no key is ever in browser code.

The **AI assistant** is not part of this setup. It is the only piece that can cost money (it
needs a paid AI provider key), so this guide skips it. Skipping it costs nothing, and the rest
of Forge does not depend on it.

This guide is for the person who runs the site (the "owner"). Every step fits Supabase's Free
plan and costs $0. Nothing has been set up for you, and no secret belongs in this repository.

> **Testing status.** The database part has been tested with SQL tests against a local
> PostgreSQL that imitates Supabase. Accounts and sync (1.8) have been tested end to end in
> Chromium against a local copy of Supabase's own Auth and PostgREST servers with a mail
> catcher (`supabase/local/stack.mjs`, `e2e/accounts.cjs`). **None of it has yet been run
> against a real Supabase project, and nothing has been tested on a physical iPhone.** Supabase also
> renames dashboard labels from time to time. If something you see differs from this guide,
> look for the closest match, check the linked Supabase page, and see
> [Troubleshooting](#13-troubleshooting).

Contents:
[before you start](#before-you-start) ·
[free plan facts](#what-the-free-plan-means-in-practice) ·
[1. create the project](#1-create-the-free-project) ·
[2. tables](#2-create-the-database-tables-migrations) ·
[3. functions](#3-deploy-the-edge-functions) ·
[4. sign-in settings](#4-authentication-settings) ·
[5. email](#5-email-delivery) ·
[6. connect the app](#6-connect-the-app) ·
[7. test with a friend](#7-test-it-with-a-friend) ·
[8. row-level security](#8-row-level-security-what-protects-the-data) ·
[9. privacy](#9-privacy-what-is-shared-and-what-is-not) ·
[10. costs](#10-costs) ·
[11. closing sign-ups](#11-closing-sign-ups-friends-only) ·
[12. turning it off](#12-turning-it-off-and-staying-local) ·
[13. troubleshooting](#13-troubleshooting) ·
[14. keeping it running](#14-keeping-it-running) ·
[for developers](#for-developers)

## Before you start

You need:

- A free Supabase account (supabase.com; you can sign up with GitHub or an email address).
- Owner access to this GitHub repository, to add two variables and run the deploy workflow.
- An email account that will send the sign-in codes (step 5).
- **For step 3 only:** a computer (Windows, macOS or Linux) with a current Node.js LTS release
  and a copy of this repository. The repository's own build uses Node 22. Every other step
  works in a web browser, including on a phone.
- About an hour.

### Public values and secrets

| Value | Where it goes | Public? |
|---|---|---|
| **Project URL** (`https://<ref>.supabase.co`) | GitHub repository variable `EXPO_PUBLIC_SUPABASE_URL` | Yes. It is in the app's JavaScript. |
| **Publishable key** (`sb_publishable_…`), or the legacy **anon** key | GitHub repository variable `EXPO_PUBLIC_SUPABASE_ANON_KEY` | **Yes, public by design.** It only lets a browser talk to your project. What each person can read or change is decided by row-level security (section 8), not by this key. |
| **Secret key** (`sb_secret_…`), or the legacy **service_role** key | **Nowhere.** Supabase hands it to the edge functions by itself. | **Never.** It bypasses row-level security. Never put it in the repository, in GitHub variables or secrets, in the app, in a browser, or in a chat or issue. |
| Database password | Your password manager | Never. The app does not need it. |
| SMTP password (a Brevo SMTP key or a Gmail app password) | Supabase dashboard, SMTP settings only | Never |
| USDA FoodData Central key (optional) | Supabase Edge Function secret `FDC_API_KEY` | Never in the repository or the app |
| AI provider key (Anthropic or OpenAI) | Not used. Don't create one for this. | — |

If a secret ever lands somewhere public (a commit, an issue, a screenshot), replace it at once:
create a new one where it came from (Supabase **Settings → API Keys**, Brevo, or your Google
Account), put the new one where it belongs, and delete the old one.

## What the free plan means in practice

Checked against Supabase's documentation on **5 December 2026**. Supabase can change these, so
check the linked pages if a number matters to you.

| Limit | Free plan | What it means for Forge |
|---|---|---|
| Price | $0. Supabase's cost-control page says you "will not be charged while using the Free Plan". A credit card is only required for paid plans. | Never press **Upgrade** and never add add-ons (section 10). |
| Projects | Two active Free projects per person, counted across every organization where you are an Owner or Administrator. Paused projects don't count. | Forge needs one. |
| Pausing | A Free project with too little database activity over the past week may be paused. It can be resumed from the dashboard (Supabase says for up to a year after pausing). | Friends and sync stop until you press **Resume project**. Local use is not affected, and nothing on anyone's phone is lost. A few syncs a day usually keep it awake. |
| Database size | 500 MB per project (the disk is 2 GB and switches to read-only at 95 % full). | Forge caps each account at 50 MB and 300,000 rows of synced data. For scale: docs/09 measured about 30 MB for six years of heavy logging. Progress photos are never uploaded. |
| Monthly active users | 50,000 | Not a concern for a group of friends. |
| Edge Function invocations | 500,000 per month | Only "Delete account" and online food search call functions. |
| Egress (data sent out) | 5 GB uncached plus 5 GB cached per month | Sync sends only changed rows. |
| Built-in email | Only to your Supabase organization's team members, and 2 emails per hour for the whole project. | Friends get no codes until you set up custom SMTP (step 5). |
| Going over a limit | Supabase emails you and starts a grace period. If you stay over, it restricts the service. The Free plan does not send a bill for overuse. | You get an email and a grace period before anything is restricted. |

Sources (all read on 5 December 2026):
[billing and quotas](https://supabase.com/docs/guides/platform/billing-on-supabase) ·
[billing FAQ and fair use](https://supabase.com/docs/guides/platform/billing-faq) ·
[cost control and Spend Cap](https://supabase.com/docs/guides/platform/cost-control) ·
[project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) ·
[database size](https://supabase.com/docs/guides/platform/database-size) ·
[egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress) ·
[custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) ·
[Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits).

## 1. Create the free project

1. Go to https://supabase.com/dashboard and sign in, or choose **Sign up**.
2. If you are asked to create an organization, give it any name and pick the **Free** plan.
   If a page asks for a credit card, stop: you are on a paid plan's page.
3. Choose **New project** and fill in:
   - **Project name:** `forge`.
   - **Database password:** choose **Generate a password**, then save it in your password
     manager. The app never needs it.
   - **Region:** the one closest to you and your friends.
   - If the form shows security or **Data API** options: keep **Enable Data API** on, and keep
     **Automatically expose new tables** on. Forge's tables were tested with Supabase's usual
     table permissions; the check in step 2 tells you if one is missing. Row-level security
     still protects every table.
   - Leave everything else as it is and choose **Create new project**. It takes a minute or two.
4. Note two values. Both are on the **Connect** button at the top of the project page, and
   the key is also under **Settings → API Keys**:
   - the **Project URL**, `https://<ref>.supabase.co`. The `<ref>` part is your project's ID
     (it also appears in the dashboard's web address, after `/project/`);
   - the **Publishable key**, `sb_publishable_…`. If your project only shows legacy keys, use
     the **anon** key instead. Supabase is retiring the legacy anon and service_role keys, so
     prefer the publishable key when you have one.
5. Do not copy the **secret** or **service_role** key anywhere.
6. Leave the legacy keys **enabled** under **Settings → API Keys**, even if you use the
   publishable key in the app. Forge's edge functions currently read the legacy keys first, so
   turning them off would break **Delete account** and online food search.

## 2. Create the database tables (migrations)

**New project (the simple way):** open [`forge/supabase/setup.sql`](../supabase/setup.sql) on
GitHub, copy the whole file (**Copy raw file**), paste it into **SQL Editor → New query** and
press **Run** once. It is all the files below, in order, in one file. Then go to
[Check the result](#check-the-result).

The database is described by eight files in
[`forge/supabase/migrations/`](../supabase/migrations/). If you apply them one by one instead,
apply them **in this order, each exactly once**:

| # | File | Adds |
|---|---|---|
| 1 | `20261202000100_ai_usage.sql` | Assistant usage counters (empty unless you ever add the assistant) |
| 2 | `20261202000200_sync.sql` | The copy in each account that sync uses |
| 3 | `20261203000100_hardening.sql` | Security fixes, per-account storage limits, a server clock, a project-wide assistant cap |
| 4 | `20261203000200_social.sql` | Friends: profiles, invites, friendships, blocks, posts, kudos, shares, challenges |
| 5 | `20261203000300_account_deletion.sql` | The function that "Delete account" uses |
| 6 | `20261205000100_sync_grants.sql` | Lets signed-in people read and delete their own cloud copy, without relying on project defaults |
| 7 | `20261208000100_progression_social.sql` | Progression on Friends (Forge 1.4): six more sharing switches (all off), shared levels and ranks, weekly summaries for leaderboards and progress challenges |
| 8 | `20261223000100_accounts_health_link.sql` | Accounts (Forge 1.8): "Delete account" without an edge function, and the Apple Health shortcut key and its receiving function |

Already set up a project before Forge 1.8? Apply only the files it doesn't have yet (file 8 for
a 1.4–1.7 project). Before Forge 1.4, also file 7: see
[Adding progression to an existing project](#adding-progression-to-an-existing-project).

Pick **one** of the two ways below and stick with it.

### Option A: the SQL Editor (no installs, works on a phone)

1. On GitHub, open the repository, then `forge/supabase/migrations/`, then file 1.
2. Copy the whole file: use the **Copy raw file** button, or open **Raw** and select all.
3. In the Supabase dashboard, open **SQL Editor** and start a new query (the **+** button).
4. Paste the file and press **Run**. If the editor warns that the query has destructive
   operations, confirm. (The only "destructive" lines replace security rules that the same
   file creates; no data is touched.)
5. Wait for a success message (for example "Success. No rows returned").
6. Repeat steps 1 to 5 for files 2 to 7, in order.

Do not run a file twice. File 4 in particular stops with `relation "profiles" already exists`
if it was applied before. That error is harmless, but it means you already ran it. File 7 is
the exception: it only adds what is missing, so running it again changes nothing.

### Option B: the Supabase CLI (on a computer)

In a terminal, from the repository's `forge` folder:

```sh
npx supabase@3 login
npx supabase@3 link --project-ref <ref>
npx supabase@3 db push --remote
```

- `login` opens your browser to sign in to Supabase.
- `link` connects this folder to your project. Replace `<ref>` with your project ID. If it
  asks for the database password, use the one you saved in step 1.
- `db push --remote` lists the migrations not yet applied and asks once for confirmation (the default
  answer is No). Type `y`.
- `supabase@3` pins version 3 of the CLI, which these commands are written for. (Older version
  2 had no `--remote`; it pushed to the linked project with plain `db push`.)
- The CLI may create small files under `forge/supabase/` (for example a `.temp` folder). They
  hold no keys, but don't commit them.

If you used Option A and later want to use the CLI for a new migration, first tell the CLI which
files are already applied (add `20261208000100` only if you also applied file 7 by hand):

```sh
npx supabase@3 migration repair --status applied 20261202000100 20261202000200 20261203000100 20261203000200 20261203000300 20261205000100 20261208000100 20261223000100 --remote
```

### Check the result

In the **SQL Editor**, run:

```sql
select n.nspname as schema, c.relname as table_name, c.relrowsecurity as rls_on
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public', 'private') and c.relkind = 'r'
order by 1, 2;
```

You should see 18 tables (15 in `public`, 3 in `private`), and `rls_on` must be `true` on
every row. `progress_profiles` and `progress_weeks` come from file 7, `private.health_links`
from file 8.

Then run:

```sql
select
  has_table_privilege('authenticated', 'public.sync_rows', 'select') as signed_in_can_read,
  has_table_privilege('authenticated', 'public.sync_rows', 'delete') as signed_in_can_delete,
  has_table_privilege('anon', 'public.sync_rows', 'select') as visitors_can_read;
```

Expected: `true`, `true`, `false`. File 6 grants the first two. If either is still `false`
(for example because file 6 was skipped), run this once:

```sql
grant select, delete on public.sync_rows to authenticated;
```

Row-level security still limits every account to its own rows. The Friends tables grant their
permissions explicitly and need nothing extra.

Finally, open **Integrations → Data API → Settings** (older dashboards: **Project Settings →
Data API**). Under **Exposed schemas**, keep `public` (and `graphql_public` if it is listed).
**Never add the `private` schema**: it holds internal helpers and limits.

### Adding progression to an existing project

Forge 1.4 adds progression (levels, attributes, exercise mastery, a weekly streak and
achievements). It is worked out on each device and needs no server. Sharing parts of it with
friends needs file 7. Until file 7 is applied, the 1.4 app keeps every earlier Friends feature
working and shows "This Friends server hasn’t been updated for progression yet" wherever
shared progression would appear.

1. In the **SQL Editor**, start a new query, paste the whole of
   `forge/supabase/migrations/20261208000100_progression_social.sql` and press **Run**. With
   the CLI, `npx supabase@3 db push --remote` applies just this file.
2. Check it:

   ```sql
   select count(*) as new_tables from pg_tables
   where schemaname = 'public' and tablename in ('progress_profiles', 'progress_weeks') and rowsecurity;
   select column_name from information_schema.columns
   where table_schema = 'public' and table_name = 'social_settings'
     and (column_name like 'share%' or column_name = 'appear_on_leaderboards')
   order by 1;
   ```

   Expected: `new_tables` is `2`, and the columns include `share_level`, `share_mastery`,
   `share_streak`, `share_achievements`, `share_avatar_figure` and `appear_on_leaderboards`.
   Everyone's new switches start off. Nothing is shared until each person turns a switch on.

The file is additive: it adds two tables, six columns and some functions, and changes one
check on `challenges` (to allow the four new challenge kinds). It deletes nothing and rewrites
no data, so it is safe on a project that already has friends and posts, and running it twice
changes nothing.

## 3. Deploy the edge functions

| Function | What it is for | Deploy it? |
|---|---|---|
| `delete-account` | The **Delete account** button, for projects without file 8 (Forge 1.8 deletes accounts with a database function from file 8 and uses this only as a fallback) | Optional with file 8 |
| `food-search` | Online USDA food search on the web, without each person needing their own key | Optional |
| `ai-proxy` | The AI assistant, which needs a paid AI key | **No, skip it.** Not deploying it costs nothing. |

You need the computer from "Before you start". From the `forge` folder (run `login` and `link`
from step 2, Option B, first if you haven't):

```sh
npx supabase@3 functions deploy delete-account --use-api
npx supabase@3 functions deploy food-search --use-api
```

The second line is only needed if you want online food search.

- `--use-api` builds the function on Supabase's servers, so you don't need Docker.
- If it asks you to confirm the deploy, type `y`.
- **Keep JWT verification on.** It is on by default; do not add `--no-verify-jwt`. Supabase then
  refuses any call that has no valid signed-in token before the function even starts, and each
  function checks the token again itself. Supabase's check accepts both older and newer kinds of
  sign-in token, so nothing else is needed.

### Function secrets

Open **Edge Functions → Secrets** in the dashboard and add:

| Name | Value | Used by |
|---|---|---|
| `ALLOWED_ORIGINS` | `https://ferrebeejayden.github.io` | All functions. Exactly this: no `/forge`, no trailing slash. Browsers on any other website are refused. To allow more sites (for example local development), separate them with commas. Without it, any website may call the functions (a signed-in token is still required). |
| `FDC_API_KEY` | Your free key from https://fdc.nal.usda.gov/api-key-signup (it is an api.data.gov key; the default limit is 1,000 requests an hour) | `food-search` only |

Optional `food-search` limits (defaults in brackets): `FOOD_SEARCH_PER_MINUTE` (20 per person),
`FOOD_SEARCH_PER_DAY` (500 per person), `FOOD_SEARCH_UPSTREAM_PER_MINUTE` (15 calls to USDA).

Do **not** set:

- `SUPABASE_URL` or any Supabase key: Supabase provides them to functions automatically.
- `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or any `AI_…` setting: that would be the paid assistant.

You can also set a secret from the terminal, for example
`npx supabase@3 secrets set ALLOWED_ORIGINS=https://ferrebeejayden.github.io`. Use the
dashboard for keys, so they don't end up in your terminal history.

**No computer?** Everything else works, but the in-app **Delete account** button shows an
error until `delete-account` is deployed. Until then, you can delete a person for them:
**Authentication → Users**, open the user, **Delete user**. Every Forge table is linked to the
sign-in and is removed with it.

**About the assistant.** With a backend configured, the app shows the **AI assistant** screen,
but each person must switch it on, and without `ai-proxy` it only shows an error. If you ever
deploy `ai-proxy` without a key, it answers "not configured". Either way it costs nothing. Its
settings are documented at the top of `supabase/functions/ai-proxy/index.ts`; don't add an AI
key unless you accept paying for it.

## 4. Authentication settings

**How Forge signs in (1.8 and later).** Email and password. Creating an account sends a
confirmation email with a link. The person opens it (on an iPhone it opens in Safari, which is
fine), returns to Forge and taps **I’ve confirmed**. A forgotten password uses Supabase's
**Reset password** email, and changing the email address its **Change email address** email.
Every link comes back to `https://ferrebeejayden.github.io/forge/account/callback/`, a real page
in the build, so the one-time tokens in the link never reach GitHub's servers. The code is in
`src/services/auth.ts` and `src/app/account/`.

1. **Authentication → Sign In / Providers**:
   - **Allow new users to sign up:** on for now. Section 11 shows how to close the group later.
   - **Allow anonymous sign-ins:** off (see the note below).
   - Open the **Email** provider and make sure it is enabled. Then:
     - **Confirm email:** on. Nobody can create an account for an address they can't read.
     - **Secure email change:** on (a change needs a link from the old and the new address).
     - **Minimum password length:** 8 or more. Forge asks for at least 8 characters; with a
       higher minimum, Supabase's own message explains the rule. **Leaked password
       protection** is only on paid plans; Forge doesn't need it.
     - Save.
2. **Authentication → URL Configuration**:
   - **Site URL:** `https://ferrebeejayden.github.io/forge/` (it starts as
     `http://localhost:3000`).
   - **Redirect URLs:** add `https://ferrebeejayden.github.io/forge/**`. **This is required**:
     without it, links in emails go to the Site URL instead of Forge's confirmation page, and a
     password reset can't show the new-password form.
3. **Authentication → Emails → Templates**: the default templates work, because they contain
   the link. You may change the subjects (for example "Confirm your Forge account"). Keep the
   link in **Confirm sign up**, **Reset password** and **Change email address**: it is
   Supabase's variable that looks like **&#123;&#123; .ConfirmationURL &#125;&#125;** (two
   opening curly braces, a space, a full stop, `ConfirmationURL`, a space, two closing curly
   braces; described rather than printed because pages here must not contain two curly braces
   in a row). If you followed an earlier version of this guide, which replaced **Confirm sign
   up** with a 6-digit code, put the link back.
4. Leave **CAPTCHA** protection off. Forge doesn't send CAPTCHA answers, so turning it on would
   block every sign-in.

**Accounts from before 1.8.** People who signed in with a 6-digit code have no password. Their
devices stay signed in. To sign in on a new device they tap **Forgot your password?** on the
sign-in screen and set one from the email. Changing the password or deleting the account always
asks for the current password; without one, Account offers **Email me a link to set one**.

**A new device.** Signing in on a device with nothing on it downloads the account first and
sends nothing until that download is complete; until then setup is held back, so the new
device's defaults can't replace the account's settings. A device that synced with an account
before 1.8 is linked to it on its first sync; any other device is linked on the Account screen,
where the person chooses how its data joins the account.

**Anonymous sign-ins.** Friends and sync only work with an email sign-in; the database refuses
anonymous sessions. The only thing anonymous sign-ins change is `food-search`: the app starts an
anonymous session to use it when nobody is signed in.

- **Off** (recommended): people who are signed in with their email can use online food search.
  Signed-out people see "Couldn't start a session with Forge's search server", and can still use
  the built-in foods, barcodes, or their own free USDA key in **Nutrition settings** (the
  options button on the Nutrition tab).
- **On:** signed-out people can use online food search too. It is free, and anonymous sessions
  cannot sync or use Friends. (Supabase allows 30 anonymous sign-ins per hour per IP address.)

## 5. Email delivery

### The built-in sender and its limits

Until you set up your own SMTP server, Supabase sends emails with a built-in service that
(as of 5 December 2026, per [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp),
[rate limits](https://supabase.com/docs/guides/auth/rate-limits) and
[testing auth flows](https://supabase.com/docs/guides/auth/testing-auth-flows)):

- sends **only to your Supabase organization's team members**. Other addresses fail with
  "Email address not authorized" (`email_address_not_authorized`);
- sends at most **2 emails per hour for the whole project**. After that, sign-in fails with
  "email rate limit exceeded" (`over_email_send_rate_limit`);
- is best-effort only, with no delivery guarantee, and is meant for trying things out.

So you can test with your own address, but **your friends need custom SMTP**. Don't add friends
to your Supabase team to get around this: team members can open the dashboard and read the
whole database, including everyone's synced data.

### Two free options

| | Option A: Brevo, Free plan | Option B: Gmail with an app password |
|---|---|---|
| Cost | $0; Brevo says no credit card is needed | $0 |
| Daily limit | 300 emails a day | about 500 emails a day (Google's limit for personal accounts) |
| Sender address | An address you verify in Brevo. Free-mail addresses (gmail.com and similar) can't be authenticated, and Brevo may show a Brevo address instead for some recipients. It works best with a domain you own. | Your Gmail address. Every friend who gets a code sees it. |
| Setup | Brevo account, verified sender, SMTP key | 2-Step Verification, app password |

Either one is far more than a group of friends needs. Supabase itself allows 30 emails an hour
by default once custom SMTP is on. If you have no domain of your own, Gmail is the simpler of
the two. Consider a separate Gmail account just for Forge, so friends don't see your personal
address.

### Option A: Brevo

1. Create a free account at brevo.com and stay on the **Free** plan. Don't enter a card.
2. Add the address you'll send from as a **sender** in Brevo and confirm it the way Brevo asks.
   If you own a domain, also authenticate it in Brevo (Brevo walks you through adding DKIM and
   DMARC records); that gives the best delivery. A sender that isn't verified won't work.
3. In Brevo, open **Settings → SMTP & API**, then the **SMTP** tab:
   - Note the **SMTP server** (`smtp-relay.brevo.com`), the **Port** (`587`) and the **Login**.
     Copy the login exactly: depending on the account it is either your Brevo email address or
     an address ending in `@smtp-brevo.com`.
   - Generate a new **SMTP key** and name it, for example, "Supabase Forge". Copy it straight
     away; Brevo shows it only once. It must be an **SMTP key**, not an API key.
4. In Supabase, open **Authentication → Emails → SMTP Settings** and turn on custom SMTP:
   - **Sender email:** the sender address you verified in Brevo
   - **Sender name:** `Forge`
   - **Host:** `smtp-relay.brevo.com`
   - **Port:** `587`
   - **Username:** the Brevo **Login** value
   - **Password:** the SMTP key
   - Save.

### Option B: Gmail with an app password

1. Sign in to the Gmail account you'll send from.
2. Turn on **2-Step Verification** (Google Account → **Security**).
3. Create an **app password**: Google Account → **Security** → **2-Step Verification** →
   **App passwords** (or search the account settings for "App passwords"). Name it "Supabase
   Forge" and copy the 16-character password. Notes:
   - The option is missing for work or school accounts, accounts in Advanced Protection, and
     accounts whose 2-Step Verification uses only security keys.
   - Changing the Google account password cancels all app passwords; you'd then create a new
     one and paste it into Supabase.
4. In Supabase, open **Authentication → Emails → SMTP Settings** and turn on custom SMTP:
   - **Sender email:** the same Gmail address
   - **Sender name:** `Forge`
   - **Host:** `smtp.gmail.com`
   - **Port:** `587` (port `465` also works)
   - **Username:** the full Gmail address
   - **Password:** the app password, without spaces
   - Save.

### After saving

- The SMTP password stays in the Supabase dashboard only. Never put it in the repository, in
  GitHub variables or secrets, or in the app.
- Supabase now allows 30 emails per hour (change it under **Authentication → Rate Limits** if
  you ever need to). With Brevo, the free plan still stops at 300 a day.
- One address can be sent a new email only every 60 seconds. There are also per-IP limits on
  sign-in attempts (by default 30 requests per 5 minutes).
- You'll send the first real email in step 7.

## 6. Connect the app

1. On GitHub, open the repository's **Settings → Secrets and variables → Actions**, select the
   **Variables** tab, and choose **New repository variable**. Add two variables:
   - **Name** `EXPO_PUBLIC_SUPABASE_URL`, **Value** your Project URL, for example
     `https://<ref>.supabase.co` (no trailing slash). Choose **Add variable**.
   - **Name** `EXPO_PUBLIC_SUPABASE_ANON_KEY`, **Value** your publishable key (or the legacy
     anon key). Choose **Add variable**.

   Use **Variables**, not Secrets: the workflow reads `vars.EXPO_PUBLIC_SUPABASE_URL` and
   `vars.EXPO_PUBLIC_SUPABASE_ANON_KEY`. Both values are public and end up in the JavaScript that
   anyone can download. That is expected and safe, because row-level security decides who can
   read what. **Never** add the secret or service_role key, the database password, an SMTP
   password or any API key to GitHub, as a variable or as a secret. The deploy needs none of
   them.
2. Open the **Actions** tab, choose **Deploy site + Forge to GitHub Pages** on the left, then
   **Run workflow**. Keep branch `main`, leave the "What to deploy" box empty, and press the
   green **Run workflow** button. It type-checks, runs the unit tests, builds and deploys; that
   takes about 3 to 5 minutes.
3. Nothing else to edit. The build adds your project to the page's Content-Security-Policy by
   itself: `scripts/build-pwa.mjs` passes `EXPO_PUBLIC_SUPABASE_URL` to `scripts/pwa/lib.mjs`,
   which adds `https://<ref>.supabase.co` and `wss://<ref>.supabase.co` to `connect-src`. The URL
   must start with `https://`.
4. Open https://ferrebeejayden.github.io/forge/. An open copy picks up the new version through
   **Profile → Install & offline → Check for update**, then **Restart** on the "ready" pill
   above the tab bar.
5. Check: a new visitor's first screen offers **Create an account**, **Sign in** and
   **Continue without an account**, and **Profile → Account & sync** no longer says "Accounts
   aren’t set up in this copy of Forge".

For local development, put the same two variables in `forge/.env.local`, which git ignores.

## 7. Test it with a friend

You need steps 1 to 6 done, plus a friend with their own phone. "You" and "your friend" each
use their own device.

1. **Create an account and confirm the email (you).** Open **Profile → Account & sync →
   Create an account** (a new visitor sees **Create an account** on the first screen). Type your
   email and a password and tap **Create account**. Open the email (check spam), tap its link,
   then go back to Forge and tap **I’ve confirmed**. Your data on this device moves into the
   account and sync is on. In the dashboard, **Authentication → Users** now lists your
   address.
2. **Create your profile (you).** Under **Create your Friends profile**, choose a **Handle** (3
   to 20 lowercase letters, digits or underscores) and a **Display name**, then tap **Create
   profile**.
3. **Create an invite (you).** Open the **Friends** tab and tap **Invite a friend**. Choose
   **1 person** and **7 days**, tap **Create invite link**, then **Share invite** and send it to
   your friend. The link looks like `https://ferrebeejayden.github.io/forge/invite/ABCD-EFGH-JKMN`.
4. **Accept it (your friend).** They open the link (or go to **Profile → Friends → Friends** tab,
   type the code under **Have an invite code?** and tap **Open**). They create their own account
   (the first email may land in spam), create their profile, see your name and tap **Accept**. You now appear in each other's **Friends** tab.
5. **Turn on sharing (both).** In **Friends**, tap the settings icon (top right) to open
   **Friends settings**. Switch on **Share workouts**, and **Share PRs** if you like. Everything
   there starts off.
6. **Share a workout and give kudos.** You: finish a workout, then **Friends → Feed → Post a
   workout**, pick it and tap **Post**. Your friend: open **Feed**, see the post and tap
   **Kudos**. You see the kudos count go up.
7. **Share a template (you), import it (your friend).** You: **Training**, open a template,
   tap **Template options** (the "···" button at the top right), then **Share** and **Send to
   friends in Forge**, tick your friend and tap **Share with 1**. (Without an account, **Share**
   also offers a `.forge.json` file or a text code; see `docs/qa/phase12-w8.md`.) Your friend: **Friends → Feed**, under **Shared
   with you** open it and tap **Import as my copy**. The copy appears in their templates;
   your target weights are not included.
8. **Sync on a second device (you).** On device 2 (a computer, say), open Forge and choose
   **Sign in** on the first screen with the same email and password. Your data arrives and Forge
   opens on Home, with your settings and Home layout. Log a weigh-in there and tap **Sync now**
   in **Profile → Account & sync**; on device 1 it appears after the next sync (when the app
   opens, comes back online, or within about 30 seconds of a change). On iPhone, the Home Screen
   app and Safari have separate storage, so use the installed app.
9. **Delete an account (your friend, or a spare test account).** **Profile → Account & sync →
   Delete account**, type the password and confirm. This removes everything the server holds for
   that account (`delete_my_account` in `supabase/migrations/20261223000100_accounts_health_link.sql`,
   which calls `delete_user_data` from `20261203000300_account_deletion.sql`; the
   `delete-account` edge function is only a fallback for projects without file 8):
   - the cloud copy (sync rows) and the assistant usage counters;
   - the Friends profile, and with it their Friends settings, invites, friendships, blocks,
     posts, kudos, shared templates and programs (and who they were sent to), the challenges
     they created (with all memberships), their memberships in other challenges, and their
     rate-limit counters;
   - finally the sign-in itself.

   Data on their devices stays, and Forge keeps working offline for them. Your feed no longer
   shows their posts. Copies you already imported stay on your device, because they are yours
   now. In the dashboard, **Authentication → Users** no longer lists them.

If a step fails, see [Troubleshooting](#13-troubleshooting).

## 8. Row-level security: what protects the data

Row-level security (RLS) is a database feature: each table has rules that say which rows a
signed-in person may read or change. Every Forge table has RLS turned on. Signed-out visitors
(the `anon` role) can't read or change any Forge table or call any Forge function. Changes that
must follow rules go through database functions that check them (for example, accepting an
invite or sharing a template).

| Data | Who can read it | Who can change it |
|---|---|---|
| Cloud copy (`sync_rows`) | Only the account it belongs to | Only through `sync_push`, which checks every row and enforces the per-account limits (50 MB, 300,000 rows, 64 KB per row). The owner may delete their own rows. Anonymous sessions can't sync. |
| Assistant usage (`ai_usage`) | The account's own counters | Only the server functions |
| Profiles | You, your friends, people in a challenge with you, and people you blocked (so you can unblock them; they can't see you) | Only you |
| Friends settings | Only you | Only you (the sharing switches) |
| Shared progression (`progress_profiles`) | You and your friends | Only through `post_progress_profile`, which keeps a field only while its switch is on (200 a day). Turning a switch off clears its field straight away. You can delete your row. |
| Weekly summaries (`progress_weeks`) | You, and friends who also appear on leaderboards. People in a progress challenge with you see only totals, through `challenge_progress`. | Only through `post_progress_weeks` (1–4 Monday–Sunday weeks from the last 13, whole numbers in fixed ranges, 300 a day). Kept only while you appear on leaderboards or are in a progress challenge. |
| Invites | Only the person who created them | Created through `create_invite` (1 to 10 uses, up to 30 days, at most 10 open and 20 a day); used through `redeem_invite` |
| Friendships | The two people | Only made by accepting an invite; either person can end it |
| Blocks | The person who blocked | The person who blocked |
| Feed posts | The author, plus friends while the author's matching share switch is on | The author, only while sharing is on (60 posts a day) |
| Kudos | People who can see the post | On friends' posts only, never your own (300 a day) |
| Shared templates and programs | The sender and the chosen friends, while they are still friends | Only sent to friends (1 to 50 at a time, 30 a day, 200 in total) |
| Challenges | The creator, members, and the creator's friends | Creating and joining need **Appear in challenges**; 50 members at most |
| `private` schema (limits, rate counters, helpers) | Not reachable through the API | — |

Friendships, blocks and settings are visible only to the people they belong to. Blocking
someone ends the friendship, withdraws shares and kudos between you, and takes each of you out
of the other's challenges. Leaderboard and challenge scores are worked out on the server from
the weekly summaries (`progress_leaderboard`, `challenge_progress`), so nobody can post a
score directly.

**How to check it yourself:**

1. Run the first query from [step 2's check](#check-the-result): `rls_on` must be `true` for
   every table.
2. Open **Advisors → Security Advisor** in the dashboard. It should report no "RLS disabled in
   public" problem.
3. Remember that the dashboard itself bypasses RLS: the Table Editor and SQL Editor run as the
   database administrator. That's normal, and it's why dashboard access must stay with you.

**Automated tests in this repository.** From `forge/`, run `npm run test:db`. It needs
PostgreSQL 15 or newer server programs (`apt install postgresql`, or point `PG_BIN` at them),
starts a throwaway database, loads Supabase stand-ins (`supabase/tests/supabase-stub.sql`) and
all seven migrations, and runs `supabase/tests/*.test.sql` as different users. The tests cover:

- RLS on every table;
- no views that bypass RLS;
- safe settings on every privileged function;
- no functions for signed-out visitors;
- sync, assistant usage, profiles and invites, feed and shares, and challenges, blocking and
  deletion;
- progression sharing (`60_progression_social.test.sql`): switches off by default and
  owner-only, fields kept only while their switch is on, friends-only reads, input limits,
  leaderboard and progress-challenge scores, and a check that no table has a column for body
  weight, measurements, nutrition, sleep, health data or photos.

They run against a local imitation of Supabase, not against your project. Findings are in
[qa/findings-social-security.md](qa/findings-social-security.md).

## 9. Privacy: what is shared and what is not

- **Nothing is shared by default.** Every Friends switch starts off: **Share workouts**, **Post
  my workouts automatically**, **Share PRs**, **Share new PRs automatically**, **Appear in
  challenges**, **Share my drawn avatar**, and the progression switches below. Signing in from
  **Friends** does not turn on sync.
- **Friends can see** your profile (handle, display name, avatar colour and initials), and only
  what you post or send:
  - workout summaries: name, date, duration, exercises, sets, reps and volume;
  - PRs (records that would reveal your body weight are never shared);
  - templates and programs you send them, without your target weights;
  - challenge totals, which come from workouts you posted.

  People in a challenge with you see your profile and those totals.
- **Friends never see** your email address, body weight, measurements, nutrition, sleep,
  water, health data, progress photos, notes or gyms. The Friends tables have no place to store
  any of them.

### Progression on Friends

Progression (levels, attributes, mastery, streak, achievements) is worked out on the device and
works the same with no account. Friends see a part of it only if its switch is on in **Friends
settings → Progression**, and only while **Progression on Friends** is on in the progression
settings. Turning a switch off removes that part from the server straight away.

| Switch | What friends see |
|---|---|
| **Share level and attributes** | Overall level and the five attribute levels (not the XP behind them) |
| **Share mastery ranks** | Up to 20 exercises: name, rank (E to S) and mastery level. The rank also shows on PRs you post. |
| **Share streak** | The number of weeks in a row you met your weekly target |
| **Share pinned achievements** | Achievements you pinned, with the day each was earned |
| **Share my drawn avatar** | The avatar you built (its option ids, such as hair style and colours). Never a photo: the server rejects anything that could hold an image or a link. |
| **Appear on leaderboards** | A small summary per Monday–Sunday week: training days, completed workouts, personal records, exercises that beat last time, planned sessions done and the weekly target, and mastery totals. Friends see it only if they also appear. |

- **Comparisons** show only what both people share. If one of you doesn't share something, it
  isn't shown for either.
- **Leaderboards** (consistency, improvement, plan completion, mastery, completed workouts) are
  among friends only and need you to appear yourself. With **Progression on Friends** off,
  they are hidden entirely. There are no prizes, currencies or penalties, and friends with
  nothing shared for the chosen weeks aren't listed.
- **Progress challenges** (training days, improvement, plan completion, mastery) use the same
  weekly summaries, only for the weeks of the challenge, and only while you're a member with
  **Appear in challenges** on. Leaving the challenge deletes the summaries it needed.
- **Never shared:** body weight, measurements, nutrition, sleep, steps, heart rate, health
  data, photos and notes. The progression tables have no columns for them, and a database test
  checks that no Friends table does. The avatar's "height" and "build" are drawing proportions
  of a cartoon, not measurements.
- **Never leaves the device:** progress photos and assistant chats. They are not synced either.
- **Sync comes with an account, and an account is optional.** When someone signs in, a copy of their workouts, templates,
  programs, gyms and equipment settings, custom exercises, food log, recipes and meal plans,
  targets, body measurements, sleep, water, activity, habits, supplements and settings is stored
  in **your** Supabase project:
  - only that person's account can read it through the app (RLS);
  - it is **not end-to-end encrypted**, so anyone with access to the Supabase dashboard (you,
    and anyone you add to your Supabase team) can read it, and Supabase hosts it;
  - tell your friends this before they turn sync on. **Export & import** is the alternative
    that keeps everything on their device.
- **Email addresses** are visible to you in **Authentication → Users**, never to friends.
- **Taking things back:**
  - **Delete** a post, **Unshare** a template, **Remove friend** or **Block**;
  - turn a progression switch off to remove that part straight away;
  - **Leave Friends** (in Friends settings) deletes the Friends profile and everything shared,
    including shared progression and weekly summaries;
  - **Delete cloud copy** removes the synced copy only;
  - **Delete account** removes everything (step 7).

## 10. Costs

- **Supabase Free plan: $0.** You are not charged while on the Free plan, and only paid plans
  need a card. If usage goes over a Free quota, Supabase emails you, gives a grace period, and
  then restricts the service. It doesn't send a bill.
- **Never** press **Upgrade**. Don't add compute, add-ons, a custom domain, or any other paid
  extra. The **Spend Cap** setting only exists on the paid Pro plan, so on Free there is nothing
  to set.
- **Email:** Brevo's Free plan and Gmail are $0. Don't buy a Brevo plan.
- **USDA key:** free.
- **GitHub Pages and Actions:** free for this public repository (docs/09).
- **AI assistant:** skipped, so $0.
- **Watching usage:** the organization's **Usage** page in the Supabase dashboard.

## 11. Closing sign-ups (friends only)

Anyone who finds the site can create an account. Without an invite they see nothing, and each
account is capped at 50 MB, but you may prefer a closed group:

1. After your friends have signed in once, open **Authentication → Sign In / Providers**, turn
   off **Allow new users to sign up**, and save. Existing accounts keep signing in with codes;
   a new address gets the error "Signups not allowed for otp".
2. To add someone later: **Authentication → Users → Add user → Create new user**. Enter their
   email and a long random password (they never use it), tick **Auto Confirm User** if it's
   shown, and create the user. Then send them an invite link as in step 7. They sign in with a
   code as usual. Avoid **Send invitation**: it emails a link, which Forge doesn't use.

## 12. Turning it off and staying local

- Forge stays fully usable without an account. Nobody has to sign in.
- **To put the site back into local-only mode:**
  1. Delete the two repository variables (**Settings → Secrets and variables → Actions →
     Variables**).
  2. Run the workflow again (step 6).

  After the update, **Account & sync** says accounts aren’t set up, and **Friends** says it
  needs the optional server. Everything on each device stays.
- **Server data** stays in Supabase until you remove it:
  - pausing the project (**Settings → General → Pause project**) keeps it;
  - deleting the project (**Settings → General**, at the bottom) erases every cloud copy and
    all Friends data for good. Tell your friends first; their devices keep their own data.
- **To turn it back on,** add the variables again and rerun the workflow.

## 13. Troubleshooting

| What you see | Why | What to do |
|---|---|---|
| "Email address not authorized" | The built-in sender only mails your Supabase team. | Set up custom SMTP (step 5). |
| "email rate limit exceeded" | Built-in sender: 2 an hour for the whole project. With custom SMTP: 30 an hour by default. | Wait, finish step 5, or raise the limit under **Authentication → Rate Limits**. |
| "For security purposes, you can only request this after … seconds" | One code per address every 60 seconds. | Wait a minute, then **Send code** again. |
| No email arrives | Spam folder; SMTP settings wrong; the Brevo sender isn't verified; the Brevo or Gmail daily limit was reached | Check spam and mark the message "not spam". Recheck the SMTP host, port, username and password. Look in Brevo's logs or Gmail's **Sent** folder. Make sure the sender address is verified. |
| The email has a link instead of a code, or the code is missing | The template still has the default content. | Fix **Confirm sign up** and **Magic link** (step 4). |
| "Token has expired or is invalid" | The code is older than 1 hour, was already used (for example by tapping a link in the email), or a newer code replaced it. | Send a new code and use the newest email. |
| SMTP error 535, or "authentication failed" | Wrong username or password. | Brevo: use the **Login** value and an **SMTP key** (not an API key). Gmail: use the full address and an app password; check that 2-Step Verification is still on and the Google password hasn't changed. |
| "Signups not allowed for otp" | Sign-ups are closed (section 11). | Add the person under **Authentication → Users**. |
| An email link opens `localhost:3000`, or "Invalid redirect URL" | **Site URL** is still the default, or a template still contains a link. Forge itself sends no redirects. | Set the **Site URL** and use code-only templates (step 4). |
| Browser console: "blocked by CORS policy", or "This site may not call this server" | `ALLOWED_ORIGINS` doesn't match the site exactly. | Set it to `https://ferrebeejayden.github.io` (no `/forge`, no trailing slash). If it still fails a few minutes later, deploy the function again (step 3). |
| Browser console: "Refused to connect … Content Security Policy" | The site was built before the variables existed, or the URL doesn't start with `https://`. | Check the variables, then run the workflow again (step 6). |
| "Sync is not configured in this build" | The variables are missing or empty, or the site wasn't rebuilt. | Step 6. |
| Sync fails with "permission denied for table sync_rows" | The table permissions were not granted (the project was created with **Automatically expose new tables** off). | Run the `grant` line from [step 2's check](#check-the-result). |
| "Couldn't start a session with Forge's search server" | Nobody is signed in and anonymous sign-ins are off. | Sign in, turn on anonymous sign-ins (step 4 note), or add your own USDA key in **Nutrition settings**. |
| "Forge's search server isn't set up yet" | `food-search` isn't deployed (it is optional). | Deploy it (step 3), or ignore it. |
| "Online search isn't set up on Forge's server" | `food-search` is deployed but `FDC_API_KEY` is missing. | Add the secret (step 3). |
| Online search says "didn't accept the session", or **Delete account** says "Session expired", while sign-in and sync work | The functions read Supabase's legacy keys first, so they fail if the legacy keys were turned off. | Re-enable the legacy keys under **Settings → API Keys** (step 1). |
| **Delete account** fails with a 404 | `delete-account` isn't deployed. | Step 3, or delete the user in **Authentication → Users**. |
| A function answers 401 "Invalid JWT" or "Session expired" | The sign-in has expired. | Sign out and sign in again. |
| Everything online stops after a quiet week | The Free project was paused for inactivity. | Dashboard → the project → **Resume project**. It's free, and phones keep working offline meanwhile. |
| "Your cloud storage is full" | That account reached its 50 MB (or 300,000 rows) limit. Their data is safe on the device. | Raise the limit (section 14). |
| "This Friends server hasn’t been updated for progression yet" | File 7 (`20261208000100_progression_social.sql`) isn't applied. Everything else in Friends keeps working. | Apply it ([Adding progression to an existing project](#adding-progression-to-an-existing-project)). |

## 14. Keeping it running

- **Paused project:** Dashboard → the project → **Resume project**. Supabase says a paused
  project can be resumed for up to a year. Phones keep working offline, and sync catches up
  afterwards.
- **Per-account storage limits:** to raise them, run SQL such as
  `update private.sync_limits set max_bytes = 104857600;` (100 MB) in the SQL Editor. Keep the
  total well under the 500 MB Free quota.
- **New migrations:** if a new file appears in `supabase/migrations/`, apply only that file, the
  same way as in step 2. Never edit or re-run a file that has already been applied. If a
  function's code changes, deploy it again (step 3).
- **Keys:** if any key or password leaks, replace it ("Public values and secrets" above).

## For developers

- **Network seam:** every Friends request goes through `src/features/social/api.ts`.
  - Unit tests: `setSocialApi(createMemorySocialWorld().as(userId))` (`memoryApi.ts`).
  - Browser tests: build with `EXPO_PUBLIC_SOCIAL_STUB=1`. The app then uses
    `globalThis.__FORGE_SOCIAL_API__` if a test page defines it, else a seeded in-memory demo
    world (friends "Sam" and "Jo", and invite code `SQUA-T234-5678`).
  - Production builds never set that variable.
- **Progression seam:** Friends reads the user's own progression only through
  `localProgression()` in `src/features/social/progressionSource.ts` (install the engine with
  `setProgressionSource`, computed with `{ events: true }` because the weekly summaries are
  counted from events). What is sent is built by the pure functions in
  `src/features/social/progression.ts` (`buildProgressProfile`, `buildProgressWeeks`) and sent
  by `src/features/social/progressSync.ts`, which the auto-post loop runs on devices where
  Friends was opened. Without a progression state nothing numeric is sent and nothing is shown;
  there are no sample numbers. Stub builds read `globalThis.__FORGE_PROGRESSION_STATE__` if a
  test page sets it, and the demo world adds friends "Sam" (shares progression) and "Jo"
  (leaderboards only). Tests: `tests/socialProgression.test.ts`.
- **Sign-in:** `sendCode` / `verifyCode` in `src/services/sync.ts` (`signInWithOtp` with
  `shouldCreateUser: true`, then `verifyOtp` with type `email`). The client is created in
  `src/services/supabase.ts` with `detectSessionInUrl: false`, so no redirect URL is involved.
- **Invite links:** `src/features/social/ui.tsx` builds them from `EXPO_PUBLIC_INVITE_BASE_URL`,
  which is the full prefix including `/invite/` (default
  `https://ferrebeejayden.github.io/forge/invite/`). The deploy workflow doesn't pass this
  variable; add it there only if the site ever moves.
- **Database tests:** `npm run test:db` (section 8). Add a new `NN_name.test.sql` for new
  tables. Never edit a migration that has been applied; add a new one.
- **Edge function tests:** `tests/edgeFunctions.test.ts` (vitest) runs `delete-account` and
  `ai-proxy` with Deno and supabase-js stubbed. `tests/nutrition.online.test.ts` covers the
  `food-search` handler.
- **Function keys:** `supabase/functions/_shared/http.ts` reads `SUPABASE_ANON_KEY` /
  `SUPABASE_SERVICE_ROLE_KEY` first and only falls back to the newer
  `SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS` when those are unset.
  `food-search/index.ts` reads `SUPABASE_ANON_KEY` directly. That is why step 1 says to keep
  the legacy keys enabled.
