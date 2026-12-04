# Friends and the optional backend

Forge works fully without an account or a server: logging, templates, programs, nutrition,
body and progress data, analytics, backups and the assistant setting all live on the device.
These features need the optional Supabase backend:

- **Backup & sync**: a copy of your data in the cloud, so it syncs between your devices.
- **Friends**: profiles, invites, shared templates and programs, the feed and challenges.
- **Online food search on the web** (optional): the `food-search` function holds a free USDA
  key, so no key is ever in browser code. Without it, people can enter their own free key, or
  use the bundled foods and barcode lookups, which need no server.
- **AI assistant** (off by default, and the only part that can cost money): the proxy that
  holds the AI key.

This guide is for the person who runs the Forge site (the "owner"). Everything here fits in
Supabase's free plan. Nothing is deployed for you, and no secret belongs in this repository.

## What the free plan means in practice

These are the limits that matter for a small group of friends. They come from Supabase's
documentation as of December 2026; check the pricing page if in doubt.

| Limit | Free plan | What it means for Forge |
|---|---|---|
| Project pausing | A project with too little database activity over about a week is paused. | Friends, sync and the assistant stop working until you press **Restore** in the dashboard. Local use is not affected, and nothing on anyone's phone is lost. A few syncs a day from anyone keep it awake. |
| Built-in email sender | Delivers **only to members of your Supabase organization**, and only **2 emails per hour** for the whole project. | Friends cannot receive sign-in codes until you set up custom SMTP (step 4). |
| Code requests | One code per address every 60 s (default). There are also per-IP limits on sign-in and verify requests. | "Send code" twice in a row shows an error. Wait a minute. |
| Anonymous sign-ins | 30 per hour per IP. | Only used by the assistant (if you allow it). |
| Database size | 500 MB per project (the disk is 2 GB and goes read-only at 95 %). | Forge limits each account to 50 MB of synced data (about years of normal logging) and 300,000 rows, so one account cannot fill it. Progress photos are never uploaded. |
| Monthly active users | 50,000 | Not a concern for friends. |
| Edge Function invocations | 500,000 per month | Only online food search, the assistant and account deletion use functions. |
| Egress | 5 GB per month | Sync sends only changed rows. |

## Owner setup

### 1. Create the project

1. Sign in at supabase.com (free plan) and create a project. Choose a region near you and save
   the database password in your password manager.
2. Open **Project Settings → API** (or **API Keys**) and note:
   - the **Project URL** (`https://<ref>.supabase.co`);
   - the **anon** key (or the newer **publishable** key, `sb_publishable_…`). This key is
     public by design: row-level security protects the data.
   - Never copy the `service_role` / secret key anywhere outside Supabase.

### 2. Create the database tables

Apply every file in `forge/supabase/migrations/` **in filename order**. They only add things,
and they are safe to apply to a project that already has the first two.

| File | Adds |
|---|---|
| `20261202000100_ai_usage.sql` | Assistant usage counters |
| `20261202000200_sync.sql` | Cloud copy for Backup & sync |
| `20261203000100_hardening.sql` | Security fixes, a project-wide assistant cap, per-account storage limits, server clock |
| `20261203000200_social.sql` | Friends: profiles, invites, friendships, blocks, posts, kudos, shares, challenges |
| `20261203000300_account_deletion.sql` | Used by the "Delete account" function |

You can apply them in either of two ways:

- **Without installing anything:** Dashboard → **SQL Editor** → New query. Paste one file and
  press **Run**. Repeat for each file in order.
- **With the CLI** (from `forge/`):
  `npx supabase login`, `npx supabase link --project-ref <ref>`, then
  `npx supabase db push --remote`. Older CLI versions push to the linked project with plain
  `npx supabase db push`. If the CLI asks for `supabase/config.toml`, run `npx supabase init`
  once and do not commit anything it creates that contains secrets.

Then, under **Project Settings → Data API**, keep the exposed schemas as `public` (and
`graphql_public`). **Never expose the `private` schema.**

### 3. Auth settings (Dashboard → Authentication)

1. **Sign In / Providers → Email**: enabled. Keep **Confirm email** on. Keep **Allow new users
   to sign up** on while you invite friends (see "Closing sign-ups" below).
2. **Email templates**: Forge signs in with a code, not a link. In both **Magic Link** and
   **Confirm signup**, replace the body with something like:

   ```html
   <h2>Your Forge code</h2>
   <p>Enter this code in Forge: <strong>{{ .Token }}</strong></p>
   <p>If you didn't ask for it, ignore this email.</p>
   ```

   In **Sign In / Providers → Email**, set **Email OTP length** to 6 if it isn't already. The
   app asks for a 6-digit code (it also accepts up to 8 digits).
3. **URL Configuration → Site URL**: `https://ferrebeejayden.github.io/forge/`. Codes don't
   use redirects, but emails and links mention the site URL.
4. **Anonymous sign-ins**: turn this on only if people may use the assistant without an email
   account. If you leave it off, also set `AI_ALLOW_ANONYMOUS=false` (step 5) so the assistant
   asks them to sign in.

### 4. Email for friends (custom SMTP)

The built-in sender only mails your own Supabase organization's members, so friends need
custom SMTP. Under **Authentication → Emails → SMTP Settings** (older dashboards: **Project
Settings → Authentication**), turn on custom SMTP and enter:

- the host, port, user name and password from any SMTP service;
- a sender address and name (for example `Forge`).

Free options include a transactional email service's free tier, or your own mailbox's SMTP
with an app password (for example a Gmail account with 2-step verification and an app
password: host `smtp.gmail.com`, port 587). After saving, Supabase applies its own email rate
limit (30 per hour by default; adjustable under **Rate Limits**). Send yourself a code from
the app to test it.

### 5. Deploy the edge functions (from `forge/`)

```sh
npx supabase functions deploy delete-account --use-api
npx supabase functions deploy food-search --use-api   # optional: online USDA search on the web
npx supabase functions deploy ai-proxy --use-api      # optional: only if you want the assistant
```

`--use-api` bundles on Supabase's side, so Docker is not needed. Keep JWT verification on (do
not pass `--no-verify-jwt`). Both functions also check the user's token themselves.

Set function secrets under **Edge Functions → Secrets**, or with
`npx supabase secrets set NAME=value`:

| Secret | Needed for | Default |
|---|---|---|
| `ALLOWED_ORIGINS` | All functions. Set it to `https://ferrebeejayden.github.io`. Browsers from other sites are refused; the native app sends no origin and is allowed. | any origin |
| `FDC_API_KEY` | `food-search`: a free key from api.data.gov (USDA FoodData Central, about 1,000 requests an hour). Without it the app still searches its bundled foods, and people can enter their own free key under Nutrition → Settings. Optional limits: `FOOD_SEARCH_PER_MINUTE` (20 per user), `FOOD_SEARCH_PER_DAY` (500 per user), `FOOD_SEARCH_UPSTREAM_PER_MINUTE` (15). | — |
| `ANTHROPIC_API_KEY` | The assistant (Anthropic). Leave it unset for no assistant at all (and no cost). | — |
| `OPENAI_API_KEY`, `AI_OPENAI_MODEL` | The assistant (OpenAI), optional. | — |
| `AI_DAILY_REQUEST_LIMIT` | Assistant calls per signed-in user per day. | 300 |
| `AI_ANON_DAILY_LIMIT` | Assistant calls per anonymous user per day. | 50 |
| `AI_ALLOW_ANONYMOUS` | `false` makes the assistant require an email sign-in. | allowed |
| `AI_GLOBAL_DAILY_LIMIT` | Assistant calls for the whole project per day: the hard cap on your AI bill. Also set a spending limit with the AI provider. | 2000 |

`SUPABASE_URL` and the project keys are provided to functions automatically: don't set them.
The assistant stays off in the app until each person turns it on in **Profile → AI assistant**.

### 6. Build the site with the backend (GitHub Actions)

The app reads two **public** values at build time. In GitHub: repository **Settings →
Secrets and variables → Actions → Variables → New repository variable**:

- `EXPO_PUBLIC_SUPABASE_URL` = the Project URL;
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` = the anon or publishable key.

The workflow `.github/workflows/deploy-forge-pages.yml` already passes both variables to the
build (`scripts/build-pwa.mjs`), and the build adds the project's host to the page's
Content-Security-Policy (`connect-src`) by itself. Run the workflow again after adding or
changing them.

These values end up in the public JavaScript bundle, which is expected. Never add the service
role / secret key, the database password or an AI key to GitHub, `.env` files or the app.

Optional variables:

- `EXPO_PUBLIC_INVITE_BASE_URL`: set it only if the site is not at
  `https://ferrebeejayden.github.io/forge/` (invite links are `<base>/invite/<code>`).

For local development, put the same two variables in `forge/.env.local`. It is not committed.

### 7. Check it

1. Open the site → **Profile → Backup & sync**, enter your email, then enter the code. Sync
   runs and shows "Last synced".
2. **Profile → Friends**: create your profile (handle and name).
3. Optional: **Profile → AI assistant**: turn it on and ask a question.

## Inviting friends: exact steps

**You (once per friend, or one link for several):**

1. Open Forge → **Profile → Friends**. Sign in with your email code if asked, and create your
   profile.
2. Go to the **Friends** tab and tap **Invite a friend**.
3. Choose how many people may use the link (1, 3, 5 or 10) and for how long (1, 7 or 30 days).
   Tap **Create invite link**.
4. Tap **Share** and send it in a message, or read out the 12-character code. The link looks
   like `https://ferrebeejayden.github.io/forge/invite/ABCD-EFGH-JKMN`. You can revoke unused
   links on the same screen.

**Your friend:**

1. Opens the link on their phone. Forge opens in the browser (they can **Add to Home Screen**
   to install it). Or, in the app: **Profile → Friends → Invite code**, type the code and tap
   **Open**.
2. Enters their email, then the code from the email (check spam the first time).
3. Picks a handle and display name. Forge shows "<your name> invited you". They tap **Accept**.
4. You are now friends. Nothing is shared yet: each of you turns on what you want in
   **Friends → settings (top right)**. The options are **Share workouts**, **Share PRs**,
   automatic posting and **Appear in challenges**.

**What friends can and cannot see:** only what each person posts or shares: workout
summaries (name, date, duration, exercises, sets, reps, volume), PRs, shared templates and
programs, and challenge totals from posted workouts. Body weight, measurements, nutrition,
sleep, health data, progress photos, notes and gyms are never shared; the server has no place
to store them. Remove, Block, delete a post, Unshare and **Leave Friends** (which deletes your
Friends data) are in the app.

**If a friend gets no code:** check that custom SMTP is set up (step 4). The built-in sender
does not mail people outside your Supabase organization. Wait 60 seconds between requests.

### Closing sign-ups (optional)

Anyone who finds the site can create an account. They see nothing without an invite, and each
account is limited to 50 MB, but you may prefer a closed group:

1. After your friends have signed in once, turn off **Allow new users to sign up**. Existing
   accounts keep working.
2. To add someone later, open **Authentication → Users → Add user → Create new user**. Enter
   their email and a long random password (they never use it), tick **Auto Confirm User**, and
   send them an invite link as above.

## Keeping it running

- **Paused project:** Dashboard → the project → **Restore**. People's phones keep working
  offline, and sync catches up afterwards.
- **Storage limits:** to raise the per-account limits, run SQL such as
  `update private.sync_limits set max_bytes = 104857600;` (100 MB).
- **Account deletion:** **Backup & sync → Delete account** calls the `delete-account`
  function. It removes the person's cloud copy, assistant usage, Friends data and sign-in.
  Data on their devices stays.
- **AI cost:** `AI_GLOBAL_DAILY_LIMIT` caps calls per day; a provider-side spending limit is
  the final backstop.

## For developers

- **Network seam:** every Friends request goes through `src/features/social/api.ts`.
  - Unit tests: `setSocialApi(createMemorySocialWorld().as(userId))` (`memoryApi.ts`).
  - Browser tests: build with `EXPO_PUBLIC_SOCIAL_STUB=1`. The app then uses
    `globalThis.__FORGE_SOCIAL_API__` if a test page defines it, else a seeded in-memory demo
    world (friend "Sam" and invite code `SQUA-T234-5678`).
  - Production builds never set that variable.
- **Database tests:** `npm run test:db` starts a throwaway PostgreSQL (15+ server binaries
  needed: `apt install postgresql`, or set `PG_BIN`), applies the Supabase stand-ins and every
  migration, and runs `supabase/tests/*.test.sql` as different users. Add a new
  `NN_name.test.sql` for new tables. Never edit a migration that has been applied; add a new
  one.
- **Edge function tests:** `tests/edgeFunctions.test.ts` (vitest) runs both functions with
  Deno and supabase-js stubbed.
