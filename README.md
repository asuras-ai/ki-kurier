# carexpert KI-Kurier

A German-language driving game simulating the e-Gutachten / Qapter Claims workflow.
The standalone `ki-kurier.html` works offline. The hosted entry point adds Supabase
accounts and a private leaderboard without changing the driving mechanics.

See [project documentation](docs/README.md) for approved designs, implementation
plans and performance decisions. Planned work is labelled separately from shipped
features.

## Development

Use Node.js 22 or newer and npm.

```powershell
npm ci
npm test
npm run build
npm run test:browser
```

Browser tests use installed Microsoft Edge. To use bundled Chromium instead,
remove `channel: 'msedge'` from `playwright.config.js` and run
`npx playwright install chromium`. The browser tests start and stop their own
loopback-only static preview server. Run `npm run build` again after changes.

```powershell
# One behavior or suite
node --test --test-name-pattern="domain" tests\policy.test.js
npm run test:db
npm run test:browser -- --grep "full workflow"

# Static preview only (Auth API requires Vercel)
node scripts\preview.mjs

# Full local Vercel API (after installing the Vercel CLI and configuring environment)
npm run dev
```

Database tests execute the real migration and authorization functions in PGlite
(embedded PostgreSQL). They supply a minimal `auth.users`/`auth.uid()` fixture, not
a running Supabase Auth service. Browser tests use simulated Auth/network responses;
the full game workflow test repositions the car at destinations while executing the
real game state transitions. These checks do not prove live email delivery,
production Auth configuration, or concurrency across database connections.

## Supabase setup

1. Create a Supabase project, preferably in an appropriate EU region for your
   organization's data requirements.
2. Run `supabase\migrations\202612180001_accounts_scores.sql` in the SQL editor
   **once**, on a fresh project. Keep this migration as the deployment source.
3. Under Authentication, enable **Email / Password**, enable **Confirm email**,
   and disable anonymous sign-in and unused providers. Set the minimum password
   length to **12**. Do not disable confirmation to work around email issues.
4. Under **Auth Hooks**, enable **Before User Created** using the Postgres
   function `public.before_user_created`. This rejects non-carexpert addresses
   before account creation. A database trigger also enforces the restriction
   on inserts and email changes.
5. Set **Site URL** to the final Vercel URL and allow that exact root URL in
   **Redirect URLs**, for example `https://your-game.vercel.app/`.
   Add `http://localhost:3000/` only if using local Vercel development.
   Add individual preview URLs only when intentionally testing them; avoid a
   broad production wildcard.
6. Keep the standard confirmation and password-recovery templates using
   `{{ .ConfirmationURL }}`. The browser handles Supabase's implicit callback
   and recovery flow, including links opened on another device.
7. Obtain the project URL, **publishable** key (or legacy `anon` key), and
   **server-only service_role** key. Never use the service_role key in the
   publishable-key setting.

Usernames are case-insensitive and canonicalized to lowercase, with 3-24 ASCII
letters, digits, or underscores. They are reserved transactionally at signup and
cannot be changed in the UI. A failed signup can be investigated in Supabase Auth
logs; the UI deliberately does not expose private database errors. There is no
public username-to-email directory.

The current migration is intended for a fresh project: existing accounts need
an explicit username backfill before they can use the leaderboard.

### Confirmation email delivery

Use normal Supabase Auth confirmation emails. Test receipt and confirmation with
a real `@carexpert.de` mailbox before inviting players.

Supabase's [currently documented default sender](https://supabase.com/docs/guides/auth/auth-smtp)
only sends to project-team addresses and is limited to two messages per hour.
Depending on the project's existing mail configuration, custom SMTP may be needed
to send to all players. Configure that in Supabase; no separate verification
system is implemented here. Never invite players as project administrators merely
to bypass mail restrictions.

## Vercel deployment

Import this repository as a Vercel project using **Other** as the framework.
`vercel.json` sets the build command and `dist` output; the root `api` directory
provides the two Node functions.

Configure these variables in Vercel (use `.env.example` for local names):

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Project API URL |
| `SUPABASE_PUBLISHABLE_KEY` | Browser-safe publishable or legacy anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only private username lookup and throttling |
| `LOGIN_RATE_LIMIT_SECRET` | Server-only random secret used to hash throttle identifiers |

Generate the throttle secret locally, for example:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Do not commit `.env` files or paste private keys into issues or chat. Public config
is returned by `/api/config`; private variables are only consumed by `/api/login`.
Deploy, then update the Supabase Site URL and redirects to match.

Vercel Hobby is restricted to [personal or noncommercial use](https://vercel.com/legal/terms).
The owner must confirm eligibility for this project. Supabase Free projects have
resource limits and may pause when inactive. Neither free-tier availability nor
mail delivery is a zero-cost production guarantee.

## Architecture and score rules

- `index.html` / `src\online.js`: registration, username login, confirmation,
  recovery, leaderboard, and same-origin game iframe. Supabase manages browser
  session persistence and token refresh.
- `api\login.js`: resolves the username privately and verifies the password with
  Supabase. Authenticated requests never use the service-role key for player
  score writes.
- The migration denies direct player access to profile and score tables.
  `get_leaderboard()` and `submit_score()` check the current confirmed carexpert
  account in Postgres. Only usernames and scores are returned.
- The game reports round start and completion to its parent. Completion occurs
  after importing the estimate, not on reaching the return destination.
- Score = driving milliseconds + 3000 per hard collision. Time choosing photos,
  scanning, and reviewing the estimate does not count. Only an improvement
  replaces the stored best; ties retain the original timestamp and share a rank.
- Local offline bests are not uploaded. Logging out destroys the iframe; failed
  saves can only be retried by the same account and before starting another round.

This is a friendly competition: server-side authorization and validation do not
make browser-reported times cheat-proof. Username login allows ten attempts per
username and 100 per client IP within 15 minutes, in addition to Supabase's limits.
Do not place the Vercel login function behind an untrusted IP-forwarding proxy.

## Before inviting players

Verify a real deployment with ordinary player accounts:

1. Other domains fail even through a direct Supabase signup request.
2. A carexpert signup receives the email, confirms in a different browser, and
   signs in using its username.
3. Anonymous and unconfirmed accounts cannot read the leaderboard or submit.
4. Two completed runs retain only the faster score; simultaneous updates also
   retain the minimum. Logout/account switching never assigns a run to another player.
5. Password recovery works and local offline play remains available.

Hosting accounts, production secrets, migrations, and real email verification are
owner setup steps; adding this code alone does not deploy or configure them.
