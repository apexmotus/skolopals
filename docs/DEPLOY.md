# Deploy pipeline

```
push to main ──▶ DEV (auto, aliased preview) ──▶ smoke test ──▶ UAT (approval, own build on UAT Supabase) ──▶ smoke test ──▶ PROD (approval, prod build)
```

GitHub Actions (`.github/workflows/deploy.yml`) owns every deploy via the Vercel CLI. The Vercel
Git integration is deliberately disconnected on all projects — it used to deploy straight to
production on every push, bypassing every gate below.

Three Vercel projects, deployed together at each stage (`apps/client` and `apps/admin` servers call
`api/`'s server for everything except Supabase Auth — see `docs/web-cutover-plan/` and
`docs/client-admin-split-plan/`):

| Workspace | Vercel project | Secret ID | Framework | Root directory |
|---|---|---|---|---|
| `api/` | `skolopals` (`prj_d7V9POqjquXw80EpgQ0TQmM49hjZ`) | `VERCEL_PROJECT_ID_API` | NestJS | `api` |
| `apps/client` | `skolopals-web` (`prj_CmFk21z8Al7H2KMmdz55BDdQBixz`) | `VERCEL_PROJECT_ID_WEB` | Next.js | `apps/client` |
| `apps/admin` | `skolopals-admin` | `VERCEL_PROJECT_ID_ADMIN` | Next.js | `apps/admin` |
| `apps/learner` | `skolopals-learner` (**to create**) | `VERCEL_PROJECT_ID_LEARNER` | Next.js | `apps/learner` |
| `apps/tutor` | `skolopals-tutor` (**to create**) | `VERCEL_PROJECT_ID_TUTOR` | Next.js | `apps/tutor` |

> **Monorepo Vercel CLI rule:** For `apps/client`, `apps/admin`, `apps/learner` and `apps/tutor` (which import `@skolopals/ui` and
> `@skolopals/shared` from `../../packages/*`), `vercel pull`, `vercel build`, and `vercel deploy --prebuilt`
> are executed from the **repository root** with `VERCEL_PROJECT_ID` set in the environment (do not
> pass `--cwd apps/client` or `--cwd apps/admin`, as the project's Root Directory is already configured
> in Vercel).

> **Function region:** `api/`, `apps/client` and `apps/admin` each carry a `vercel.json` pinning
> `"regions": ["lhr1"]` (London), next to the Supabase database (`eu-west-2`). Vercel's default is
> `iad1` (Washington DC), which put every database round trip across the Atlantic. Keep the three
> in the same region as the database if either ever moves.

## Aliases

| Stage | api | client (`apps/client`) | admin (`apps/admin`) | learner (`apps/learner`) | tutor (`apps/tutor`) |
|---|---|---|---|---|---|
| dev | `skolopals-api-dev.vercel.app` | `skolopals-web-dev.vercel.app` | `skolopals-admin-dev.vercel.app` | `skolopals-learner-dev.vercel.app` | `skolopals-tutor-dev.vercel.app` |
| uat | `api-uat.skolopalsedu.co.za` (+ `skolopals-api-uat.vercel.app`) | `uat.skolopalsedu.co.za` (+ `skolopals-web-uat.vercel.app`) | `admin-uat.skolopalsedu.co.za` (+ `skolopals-admin-uat.vercel.app`) | `learners-uat.skolopalsedu.co.za` (+ `skolopals-learner-uat.vercel.app`) | `tutors-uat.skolopalsedu.co.za` (+ `skolopals-tutor-uat.vercel.app`) |
| production | `skolopals-api.vercel.app` (+ existing `skolopals-omega.vercel.app`) | `skolopals-web.vercel.app` | `skolopals-admin.vercel.app` | `learners.skolopalsedu.co.za` (+ `skolopals-learner.vercel.app`) | `tutors.skolopalsedu.co.za` (+ `skolopals-tutor.vercel.app`) |

### UAT addresses on skolopalsedu.co.za (once)

`deploy-uat` aliases each UAT deployment to its `*-uat.skolopalsedu.co.za` name as well as its
`vercel.app` one, and the apps, their emails and their links use the custom names. Apps still call
the API on `skolopals-api-uat.vercel.app`, so a DNS problem can't break UAT's back end, and the
smoke tests keep using the `vercel.app` names.

1. **Vercel:** `skolopalsedu.co.za` must belong to the ApexDev team, or `vercel alias set` refuses
   the custom names. (It was left in ApexMotus when the projects moved on 7 Dec: Domains →
   `skolopalsedu.co.za` → Move → ApexDev.)
2. **GoDaddy DNS**, one `CNAME` each, pointing at `cname.vercel-dns.com`: `uat`, `admin-uat`,
   `learners-uat`, `tutors-uat`, `api-uat`.
3. **UAT Supabase → Authentication → URL Configuration:** set Site URL to
   `https://uat.skolopalsedu.co.za` and add `https://uat.skolopalsedu.co.za/**` (and the other UAT
   names that send people through `/auth/confirm`) to the redirect URLs, or confirmation, invite and
   reset links are refused.
4. **CORS:** add the five names to `CORS_ORIGINS`.

### Setting up the learner app (`apps/learner`, once)

The learner portal is its own app, like admin. Every `deploy.yml` step for it is skipped until
`VERCEL_PROJECT_ID_LEARNER` is set, so it can be merged before the project exists.

1. **Vercel:** create project `skolopals-learner` in team ApexDev (`apex-dev-3eb17e33`), framework Next.js, root
   directory `apps/learner`, region `lhr1` (from its `vercel.json`). Add the GitHub repo secret
   `VERCEL_PROJECT_ID_LEARNER`.
2. **Vercel env on `skolopals-learner`** (preview and production): `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (same as `skolopals-web`), `NEXT_PUBLIC_SITE_URL`
   (`https://learners.skolopalsedu.co.za` in production, the `-dev` alias in preview) and
   `NEXT_PUBLIC_CLIENT_SITE_URL` (the client app's URL for that stage). UAT values come from the
   workflow, like the other apps.
3. **Vercel env on `skolopals-web`:** `NEXT_PUBLIC_LEARNER_SITE_URL` (production
   `https://learners.skolopalsedu.co.za`, preview `https://skolopals-learner-dev.vercel.app`).
   It drives the `/learner/*` redirect, the "learners sign in at…" message and the parents' login cards.
4. **Domain:** add `learners.skolopalsedu.co.za` to the `skolopals-learner` project, then at GoDaddy
   a `CNAME learners → cname.vercel-dns.com` (Vercel shows the exact record).
5. **Login addresses (GoDaddy DNS):** learner accounts use never-mailed addresses on
   `id.skolopalsedu.co.za`. Publish a **null MX** so mail servers refuse them outright:
   `MX id.skolopalsedu.co.za → "." priority 0`, and `TXT id.skolopalsedu.co.za "v=spf1 -all"`.
   Nothing else lives on that name.
6. **CORS:** add the learner origins to the `CORS_ORIGINS` repo variable (defensive only, as below).

### Setting up the tutor app (`apps/tutor`, once)

The tutor portal is its own app, like the learner portal. Every `deploy.yml` step for it is skipped
until `VERCEL_PROJECT_ID_TUTOR` is set, so it can be merged before the project exists. Tutors sign in
there with their email. Password resets start and finish on the tutor app itself (`/forgot-password`
→ emailed link → `/auth/confirm` → `/reset-password`), so each Supabase project's redirect URLs must
include the tutor app's origin (`https://tutors.skolopalsedu.co.za/**`, `https://tutors-uat…/**`).
Invitations are still emailed from, and finished on, the main site, which then sends tutors on
(sessions don't cross sites, so they sign in once more).

1. **Vercel:** create project `skolopals-tutor` in team ApexDev (`apex-dev-3eb17e33`), framework Next.js, root
   directory `apps/tutor`, region `lhr1` (from its `vercel.json`). In **Settings → Git**, leave it
   disconnected (or keep `git.deploymentEnabled: false` from `vercel.json`): it ships only through
   this workflow, so it can never run ahead of the API. Add the GitHub repo secret
   `VERCEL_PROJECT_ID_TUTOR`.
2. **Vercel env on `skolopals-tutor`** (preview and production): `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (same as `skolopals-web`), `NEXT_PUBLIC_SITE_URL`
   (`https://tutors.skolopalsedu.co.za` in production, the `-dev` alias in preview) and
   `NEXT_PUBLIC_CLIENT_SITE_URL` (the client app's URL for that stage). UAT values come from the
   workflow.
3. **Vercel env on `skolopals-web`:** `NEXT_PUBLIC_TUTOR_SITE_URL` (production
   `https://tutors.skolopalsedu.co.za`, preview `https://skolopals-tutor-dev.vercel.app`). It drives
   the `/tutor/*` redirect and the "tutors sign in at…" message. Until it is set, `/tutor` on the
   main site is a 404, so set it before the first deploy of this change.
4. **Domain:** add `tutors.skolopalsedu.co.za` to the `skolopals-tutor` project, then at GoDaddy a
   `CNAME tutors → cname.vercel-dns.com` (Vercel shows the exact record).
5. **CORS:** add the tutor origins to the `CORS_ORIGINS` repo variable (defensive only, as below).

**UAT is its own build on its own database.** UAT uses a separate Supabase project,
`dhmjzshlznhqohvkdcpz`, so `deploy-uat` rebuilds every app from the same commit as dev. It
overrides the Vercel preview env with the values on the `uat` GitHub Environment (below), and then
aliases the result to the uat hostnames. Before deploying, the job refuses unless `DATABASE_URL`,
`SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL` all contain the UAT project ref. After deploying, it
checks `/api/health/ready` (which proves the database and Redis are reachable), and the
`smoke-uat` job runs the Playwright smoke tests. Production rebuilds too, because its build-time
env differs.

### UAT configuration — `uat` GitHub Environment

| Name | Kind | Value |
|---|---|---|
| `DATABASE_URL` | secret | UAT Postgres via the **transaction pooler**: `postgresql://postgres.dhmjzshlznhqohvkdcpz:<pw>@aws-0-eu-west-2.pooler.supabase.com:6543/postgres`. Not the direct `db.…` host (IPv6-only, unreachable from Vercel) and not session mode on 5432 (capped at 15 clients, which serverless instances exhaust). `db/scripts/seed-uat.sh` is the opposite: it needs 5432 |
| `SUPABASE_URL` | secret | `https://dhmjzshlznhqohvkdcpz.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | secret | UAT project service-role / secret key |
| `SUPABASE_JWT_SECRET` | secret, optional | Only if the UAT project still signs with the legacy HS256 secret |
| `REDIS_URL` | secret | A Redis that is **not** the dev/prod one (or a separate database index), so cached rows from one database are never served by another |
| `NEXT_PUBLIC_SUPABASE_URL` | variable | `https://dhmjzshlznhqohvkdcpz.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | variable | UAT project publishable (anon) key |

These are applied with `vercel deploy --env` (runtime) and, for the web apps' build-time
`NEXT_PUBLIC_*`, written into the pulled `.vercel/.env.preview.local` before `vercel build`. The
job also sets `API_URL` (uat api), `NEXT_PUBLIC_SITE_URL`, and the api's `ADMIN_SITE_URL` and
`CLIENT_SITE_URL` to the uat hostnames, so auth emails and invite links land on UAT. Nothing about
UAT is stored on the Vercel projects.

## Email (once per environment)

Two separate things send email. Both use Resend on the verified domain `skolopalsedu.co.za`.

**1. Supabase Auth emails** (sign-up confirmation, password reset, invitations). Supabase's built-in
mailer only delivers to members of the Supabase organisation and allows a few emails an hour, so
real users get nothing until custom SMTP is on. In **each** Supabase project (prod/dev and UAT):
Authentication → Emails → SMTP Settings → *Enable custom SMTP*:

| Field | Value |
| --- | --- |
| Host / port | `smtp.resend.com` / `465` |
| Username | `resend` |
| Password | a Resend API key (sending access, domain `skolopalsedu.co.za`) |
| Sender | `notifications@skolopalsedu.co.za`, name `Skolopals` |

Then Authentication → Rate Limits → raise *emails sent per hour* (30 by default with custom SMTP).
UAT needs this too: its testers need real invitation and reset emails.

**2. Notification emails** (application accepted, invoice issued, new tutor application, learner
password help; `docs/SPEC-2026-12-email-notifications.md`). The database queues them in
`public.email_outbox`; the API's `/api/v1/internal/jobs/email-dispatch` renders and sends them.

- API env vars (production Vercel project `skolopals-api`): `EMAIL_MODE=send`, `RESEND_API_KEY`
  (a sending-only key restricted to `skolopalsedu.co.za`). Optional: `EMAIL_FROM`, `EMAIL_REPLY_TO`,
  `EMAIL_DAILY_CAP` (95), `EMAIL_MONTHLY_CAP` (2900), `EMAIL_SEND_INTERVAL_MS` (600). Unset
  `EMAIL_MODE` means `log`: emails are rendered into the outbox but never sent. UAT and dev stay on
  `log`. With `EMAIL_MODE=send` and no key, the API refuses to boot.
- `CRON_SECRET` must be set on the API (the dispatcher refuses calls without it), and
  `CLIENT_SITE_URL` / `ADMIN_SITE_URL` must be the real origins: they build every email button.
- The instant ping and the 2-minute retry sweep run inside the database (`pg_net`, `pg_cron`, both
  set up by migration `20261214000001_email_outbox`). Give each database its own API URL and secret
  in Vault (SQL editor, once; never in a migration):

  ```sql
  select vault.create_secret('https://<api-host>/api/v1/internal/jobs/email-dispatch', 'email_dispatch_url');
  select vault.create_secret('<the same value as the API''s CRON_SECRET>', 'cron_secret');
  ```

  Without them, emails still queue and go out on the daily Vercel Cron backstop (05:00 UTC), not
  within seconds.
- Check: `select status, count(*) from public.email_outbox group by 1;` and, to run the dispatcher by
  hand, `curl -H "Authorization: Bearer $CRON_SECRET" https://<api-host>/api/v1/internal/jobs/email-dispatch`.

Before going live: a DMARC record at GoDaddy (`_dmarc TXT "v=DMARC1; p=none; rua=mailto:info@skolopalsedu.co.za"`),
a monitored `info@skolopalsedu.co.za` mailbox (every reply goes there), and Resend's DPA accepted.

## Environment values — where they live

Per the pipeline's own design principle, GitHub is meant to be the single source of env truth
(GitHub Environments = approval gates; GitHub environment variables/secrets = config), not Vercel.
**This project deviates from that for one category, on purpose**: `DATABASE_URL`,
`SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, and `REDIS_URL` stay configured
directly on the `skolopals` (api) Vercel project (already set there, correctly, as of 2026-11-08)
rather than being duplicated into GitHub secrets, because:
- They're identical across dev and production right now (one shared Supabase project/Postgres —
  see "Deferred decisions" below), so there's no per-stage value to gate. UAT is the exception: it
  has its own project and takes its values from the `uat` GitHub Environment (see above).
- Some are Vercel "sensitive" env vars, which **cannot be read back** via the API/dashboard once
  set — re-extracting them into GitHub would need the user to re-paste every value by hand.

Every deploy (`vercel build`/`vercel deploy`) automatically picks up whatever's configured on the
target Vercel project for that environment (production/preview) — no `--env` flag needed for
these. GitHub owns everything that *does* vary per stage:

| Variable | Scope | dev | production | Used by |
|---|---|---|---|---|
| `API_URL` | GitHub environment variable (`dev`, `production`) | `https://skolopals-api-dev.vercel.app/api/v1` | `https://skolopals-api.vercel.app/api/v1` | `apps/client` and `apps/admin` servers, injected via `vercel deploy --env` |
| `CORS_ORIGINS` | GitHub repo variable (shared) | `https://skolopals-web.vercel.app,https://skolopals-web-dev.vercel.app,https://skolopals-web-uat.vercel.app,https://skolopals-admin.vercel.app,https://skolopals-admin-dev.vercel.app,https://skolopals-admin-uat.vercel.app` | same | `api/`'s server, injected via `vercel deploy --env` — defensive only; web→api traffic is server-to-server, not browser-enforced CORS |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | GitHub repo variables | — | — | CI build only (`ci.yml`); the real deployed values live on the `skolopals-web` and `skolopals-admin` Vercel projects |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID_API`, `VERCEL_PROJECT_ID_WEB`, `VERCEL_PROJECT_ID_ADMIN`, `VERCEL_PROJECT_ID_LEARNER` | GitHub repo secrets | — | — | every job in `deploy.yml`, to drive the Vercel CLI non-interactively (`VERCEL_PROJECT_ID_ADMIN` and `VERCEL_PROJECT_ID_LEARNER` steps are guarded if the secret is not yet set) |

## Approving a deploy

Actions → the `Deploy` run → **Review deployments** → tick `uat` (or `production`) → Approve.
`uat` and `production` are GitHub Environments with you as a required reviewer, restricted to the
`main` branch.

## Rollback

- **Fast**: Vercel dashboard → the project → Deployments → pick a previous `READY` production
  deployment → **Promote to Production**. Instant, no rebuild. Do this for `skolopals`,
  `skolopals-web`, and `skolopals-admin` if the regression could be in any of them.
- **Reproducible**: re-run a previous successful `Deploy` workflow run (Actions → that run → *Re-run
  all jobs*), or revert the offending commit on `main` and let the pipeline run fresh.

## Deferred decisions (not solved here, flagged on purpose)

- **One shared Supabase project/Postgres across dev and production** (UAT has its own since
  2026-11-20). Normally each stage would get its own database. Revisit once this matters (e.g. before real user data exists in
  production) — splitting later means adding per-stage `DATABASE_URL`/`SUPABASE_*` GitHub secrets
  and removing the Vercel-level ones this doc describes above.
- **`skolopals-omega.vercel.app`** (the api project's original auto-assigned domain) still exists
  alongside the new `skolopals-api.vercel.app` alias. Harmless — both point at the same production
  deployment — but worth removing once nothing references the old one.
- **Smoke coverage is dev and uat only in CI** (`smoke-dev`, `smoke-uat`). Nothing re-runs it against
  production automatically after its deploy; `pnpm --filter @skolopals/client run smoke <url>`
  and `pnpm --filter @skolopals/admin run smoke <url>` can be run by hand against any stage.
