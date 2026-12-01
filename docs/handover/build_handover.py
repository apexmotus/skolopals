"""Builds the Skolopals technical handover: docs/handover/Skolopals-Technical-Handover.pdf.

Uses the same kit and branding as the user manuals (docs/manual/manual_kit.py).
Run: python3 docs/handover/build_handover.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).parent
sys.path.insert(0, str(ROOT.parent / "manual"))
from manual_kit import Manual  # noqa: E402

m = Manual(
    brand={
        "product": "Skolopals",
        "org": "Skolopals Tutoring Centre",
        "address": "10 Plumbago Street, Damonsville, Brits",
        "version": "Version 1.0, November 2026",
        "cover_title": "Technical handover",
        "cover_subtitle": "How Skolopals is built, deployed and run",
        "cover_blurb": "For the developer taking over the system, with a plain-English overview for the owner.",
        "doc_title": "Skolopals Technical Handover",
        "logo": str((ROOT / "../../apps/client/public/images/logo.png").resolve()),
    },
    images=ROOT.parent / "manual" / "images",
)

# Code blocks and the architecture diagram, which the manual kit doesn't style.
m.raw("""<style>
pre { background: #1a0a28; color: #f3e9fb; font: 8.5pt/1.45 Menlo, Consolas, monospace; padding: 3mm 4mm;
      border-radius: 2mm; white-space: pre-wrap; break-inside: avoid; margin: 2mm 0 4mm; }
code { font: 8.8pt Menlo, Consolas, monospace; background: #f3ecf8; padding: 0 1mm; border-radius: 1mm; }
pre code { background: none; padding: 0; color: inherit; }
.arch { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3mm; margin: 4mm 0 6mm; font-size: 9pt; break-inside: avoid; }
.arch div { border: 0.4mm solid #e6dcef; border-radius: 2mm; padding: 2.5mm 3mm; background: #f7f1fb; }
.arch div b { display: block; color: #6a1b9a; margin-bottom: 1mm; }
.arch .wide { grid-column: 1 / 4; }
.arch .people { background: #fff; text-align: center; }
.arch .arrow { border: none; background: none; text-align: center; color: #6b5d78; padding: 0; grid-column: 1 / 4; }
.arch code, td code { overflow-wrap: anywhere; }
</style>""")


def code(text: str):
    from html import escape
    m.raw(f"<pre><code>{escape(text.strip())}</code></pre>")


# ---------------------------------------------------------------------------------------------
# Introduction
# ---------------------------------------------------------------------------------------------

m.h2("About this document")
m.p("This document hands the Skolopals system over to a new developer. Part 1 is written for the owner of the "
    "business: what the system does and what it costs to run. Parts 2 to 4 are for the developer: how it is "
    "built, how changes reach the live site, and how to look after it day to day.")
m.table(
    ["Part", "For", "What it covers"],
    [
        ["1. The system in plain words", "Owner and developer", "What Skolopals does, who uses it, the services it runs on and their costs"],
        ["2. Architecture", "Developer", "The code, how a request flows, and the patterns every feature follows"],
        ["3. Environments and deployment", "Developer", "Dev, UAT and production; the release pipeline; database migrations"],
        ["4. Operations", "Developer", "Scheduled jobs, monthly routines, privacy deletions and common fixes"],
    ],
)
m.p("Facts in this document were checked against the code and the live accounts in November 2026. The "
    "repository's <code>docs/</code> folder holds the detailed specifications it refers to.")

# ---------------------------------------------------------------------------------------------
# Part 1: Owner
# ---------------------------------------------------------------------------------------------

m.part("Part 1", "The system in plain words", "For the owner",
       "What Skolopals does for the centre, the people who use it, and the online services it depends on.")

m.h2("1.1 What Skolopals does")
m.p("Skolopals runs the business side of the tutoring centre. Families apply and pay online, the centre reviews "
    "and places learners in classes, tutors keep registers, and everyone can see attendance, reports and fees. "
    "It replaces paper forms, spreadsheets and most of the WhatsApp admin.")
m.table(
    ["Part of the system", "Who uses it", "What they do there"],
    [
        ["<b>Public website</b>", "Anyone", "Subjects, tutors, timetable, fees, holiday programmes, contact, and the buttons to enrol or apply to teach"],
        ["<b>Parent portal</b>", "Parents and guardians", "Enrol a child, pay fees with PayShap, see attendance, reports, timetable and messages, join online classes"],
        ["<b>Learner portal</b>", "Learners with their own login", "Timetable, progress, resources, messages, join online classes"],
        ["<b>Tutor workspace</b>", "Tutors", "Schedule, attendance register, signing learners in and out at the door, assessments, progress reports"],
        ["<b>Admin workspace</b>", "Centre staff", "Applications, payments, learners, tutors and tutor recruitment, timetable, billing, expenses, enquiries, announcements, reports"],
    ],
)

m.h2("1.2 The main journeys")
m.h3("A family joins")
m.journey(
    [
        ("Apply", "A parent creates an account and fills in a 6-step application with the child's report card", "p"),
        ("Assess", "The child takes a 20-minute aptitude test", "p"),
        ("Review", "Staff read the report card and test, then accept, ask for more, or decline", "a"),
        ("Pay", "The parent pays the registration fee and first month with PayShap and uploads proof", "p"),
        ("Place", "Staff confirm payment and place the child in classes", "a"),
        ("Attend", "Signed in and out at the door, or joins online; the tutor keeps the register", "t"),
    ],
    {"p": "Parent", "a": "Staff", "t": "Tutor"},
)
m.h3("A tutor joins")
m.journey(
    [
        ("Recruit", "Staff open tutor applications; Apply to teach appears on the website", "a"),
        ("Apply", "The applicant sends their details, subjects, CV, qualifications, ID, selfie and references", "p"),
        ("Vet", "Staff check the ID against the selfie and the references; police clearance if needed", "a"),
        ("Start", "Staff approve, set pay and activate; the tutor is given classes", "t"),
    ],
    {"p": "Applicant", "a": "Staff", "t": "Tutor"},
)
m.p("Each month the centre runs invoices on the 15th for the next month, due on the 1st. A late fee applies once an "
    "invoice is three days overdue. The <i>User manual</i> and the <i>Tutor guide</i> show every screen.")

m.h2("1.3 Services and running costs")
m.p("Skolopals is not on a server of its own: it runs on a handful of online services, each billed separately. "
    "Vercel and Supabase show the plans the centre pays for. Other prices are the providers' published list "
    "prices in US dollars as at November 2026, and change from time to "
    "time. Lines marked <b>confirm</b> could not be read from the accounts and should be checked on the bill.")
m.table(
    ["Service", "What it does for Skolopals", "Plan today", "Cost"],
    [
        ["<b>Vercel</b>", "Hosts the website, the portals and the API, and runs the daily scheduled jobs", "Pro",
         "US$20 a month"],
        ["<b>Supabase</b> (dev and production)", "The database, logins, file storage (report cards, proofs of payment, tutor documents) and the 10-minute late-pickup check",
         "Pro", "US$20 a month"],
        ["<b>Supabase</b> (UAT, separate account)", "The test copy used for user acceptance testing and the manuals' screenshots", "<b>Confirm</b>",
         "US$0 on Free (a Free project pauses after a week without use); about US$10 a month if it sits in a Pro organisation"],
        ["<b>Upstash Redis</b> (through Vercel)", "Short-term cache and rate limiting, which keep pages fast and the database quiet", "<b>Confirm</b> in Vercel → Storage",
         "Free up to 500,000 commands a month; then pay as you go, about US$0.20 per 100,000 commands"],
        ["<b>GitHub</b>", "The code, and the release pipeline (GitHub Actions)", "Public repository",
         "US$0: Actions minutes are free for public repositories. The code is publicly visible"],
        ["<b>Email</b>", "Sign-up confirmations, password resets and staff invitations, sent by Supabase", "<b>Confirm</b> whether a custom email sender (SMTP) is set",
         "US$0 with Supabase's built-in sender, which only allows a few emails an hour and is meant for testing. A custom sender (e.g. Resend, SendGrid) has a free tier, then from about US$20 a month"],
        ["<b>Domain name</b>", "The website address", "None: the sites use <code>*.vercel.app</code> addresses", "About R100–R200 a year for a <code>.co.za</code> address, when one is wanted"],
    ],
)
m.h3("What grows with use")
m.bullets(
    "<b>Database size and compute</b> (Supabase): grows slowly with learners, attendance and invoices. The included "
    "compute is plenty for one centre; a second centre or heavy reporting may need the next size up.",
    "<b>File storage</b> (Supabase): every report card, proof of payment and tutor document. Pro includes 100 GB.",
    "<b>Web traffic and function time</b> (Vercel): grows with families using the portals. Pro's included allowance "
    "covers a centre of this size comfortably.",
    "<b>Emails</b>: one per sign-up, password reset and invitation. A custom sender becomes necessary well before "
    "the free tiers run out, because of Supabase's built-in limit.",
)

# ---------------------------------------------------------------------------------------------
# Part 2: Architecture
# ---------------------------------------------------------------------------------------------

m.part("Part 2", "Architecture", "For the developer",
       "How the code is organised, how a request travels through the system, and the patterns every feature "
       "follows. Read this before changing anything.")

m.h2("2.1 The big picture")
m.raw("""<div class="arch">
  <div class="people wide"><b>Browsers</b>Parents, learners and tutors on phones; staff on computers</div>
  <div class="arrow">▼ HTTPS</div>
  <div><b>apps/client</b>Next.js 16: public website, parent, learner and tutor portals<br><code>skolopals-web</code></div>
  <div><b>apps/admin</b>Next.js 16: admin workspace<br><code>skolopals-admin</code></div>
  <div><b>Supabase Auth</b>Sign-up, sign-in, password reset, invitations. The apps talk to it directly</div>
  <div class="arrow">▼ server to server, with the user's access token</div>
  <div class="wide"><b>api/ — NestJS 12 on Fastify</b>Every read and write goes through it (<code>/api/v1/…</code>). Verifies the token, checks the role, runs the database call as that user. Project <code>skolopals</code></div>
  <div class="arrow">▼</div>
  <div><b>PostgreSQL 17</b>Supabase, London. Schema, business rules, row-level security. <code>db/</code> is the source of truth</div>
  <div><b>Supabase Storage</b>Private buckets: <code>learner-documents</code>, <code>payment-proofs</code>, <code>tutor-documents</code></div>
  <div><b>Upstash Redis</b>Cache and rate limits</div>
</div>""")
m.p("All three Vercel projects run in London (<code>lhr1</code>), next to the database in <code>eu-west-2</code>. "
    "Keep them together: a database round trip across the Atlantic made every page slow before they were pinned.")

m.h2("2.2 The repository")
m.p("A pnpm and Turborepo monorepo: Node 24, pnpm 10.")
m.table(
    ["Folder", "Package", "What it is"],
    [
        ["<code>apps/client</code>", "<code>@skolopals/client</code>", "Next.js app: public site, <code>/parent</code>, <code>/learner</code>, <code>/tutor</code>, <code>/teach</code>, <code>/join</code>. Port 3001"],
        ["<code>apps/admin</code>", "<code>@skolopals/admin</code>", "Next.js app: <code>/admin/*</code>. Port 3002"],
        ["<code>api</code>", "<code>skolopals-api</code>", "NestJS API, one module per area (<code>api/src/modules/*</code>: enrolment, billing, payments, timetable, attendance, tutor-applications…). Port 3000. Tests with Vitest"],
        ["<code>packages/ui</code>", "<code>@skolopals/ui</code>", "Design system: form controls, cards, tables, dialogs, the app shell and its menus (<code>app-shell.tsx</code>), Tailwind v4 tokens"],
        ["<code>packages/shared</code>", "<code>@skolopals/shared</code>", "API client, Supabase SSR clients, session and roles, formatters, generated database types"],
        ["<code>db</code>", "—", "Plain SQL migrations, seeds, test suites and scripts. The schema's single source of truth"],
        ["<code>docs</code>", "—", "Business requirements (BRS), feature specs (<code>SPEC-*.md</code>), deployment, POPIA policy, manuals"],
    ],
)

m.h2("2.3 How a request flows")
m.steps(
    "The browser calls a Next.js page or server action in <code>apps/client</code> or <code>apps/admin</code>.",
    "The server reads the Supabase session from cookies and calls the API with <code>api.get/post/…</code> from "
    "<code>@skolopals/shared/api</code>, forwarding the user's access token. Public pages use "
    "<code>api.public.get(path, freshness)</code>, cached for a set time (<code>live</code> is 60 seconds).",
    "The API's <code>JwtAuthGuard</code> verifies the token against the project's JWKS; <code>RolesGuard</code> "
    "checks <code>@Roles(…)</code>; <code>@Public()</code> opens a route to anyone.",
    "A controller calls a <b>manager</b> (business logic), which calls a <b>repository</b> (SQL).",
    "The repository runs a database function through <code>StoredProcRunner</code>, which, in a transaction, sets "
    "<code>request.jwt.claims</code> and <code>role</code> (<code>api/src/database/rls-context.ts</code>). Postgres "
    "then applies row-level security exactly as if the user had called it, so <code>auth.uid()</code> works inside functions.",
    "Database errors are translated into API error codes by <code>SqlErrorMapper</code>; the apps show the message.",
)

m.h2("2.4 Patterns every feature follows")
m.h3("Rules live in the database")
m.bullets(
    "Business rules are SQL functions and triggers, tested by the suites in <code>db/scripts/test-*.sh</code>. "
    "The API and apps never re-implement a rule; they call the function.",
    "Every table has row-level security. Clients can read what policies allow; writes go through functions.",
    "Functions an administrator calls are <code>public</code> and start with <code>private.is_admin()</code>.",
    "Functions that take storage paths are in the <code>private</code> schema, callable by the API only, and "
    "start with <code>private.assert_not_rest()</code>, so nobody can call them through Supabase's REST interface.",
    "Notifications are written with <code>private.notify(recipients, title, body)</code>; "
    "<code>private.admin_ids()</code> returns every active administrator.",
)
m.h3("Uploads in two steps")
m.p("The browser asks the API to sign an upload (<code>POST /uploads/sign</code>), uploads the file straight to "
    "Storage under <code>staging/&lt;user&gt;/&lt;uuid&gt;</code>, then confirms it (<code>/uploads/confirm</code>). "
    "When the form is sent, the database records the file and returns its final path, and the API moves it there in "
    "the same unit of work (<code>UnitOfWork.run</code>): if the move fails, the database change is rolled back. "
    "Each kind of upload is a <b>purpose</b> in <code>api/src/modules/uploads/upload-purposes.ts</code> (bucket, "
    "roles allowed, file types). Files never sent are deleted by the daily staging clean-up.")
m.h3("Caching")
m.p("The API caches reference data (subjects, grades, consent types…) in Redis under keys starting "
    "<code>skolopals:</code>; the Next.js apps cache public API calls for the freshness given. After changing "
    "reference data directly in the database, clear the matching key (see 4.4).")
m.h3("Roles")
m.p("<code>superadmin</code>, <code>admin</code>, <code>tutor</code>, <code>parent</code>, <code>learner</code>, "
    "held in <code>user_roles</code>. Anyone who signs up is a <code>parent</code>. Staff accounts are created "
    "by invitation (Admin → Users) or, for tutors, by approving an application. Only a superadmin can create an admin.")

m.h2("2.5 Running it locally")
m.p("You need Homebrew PostgreSQL 18 running on <code>localhost:5432</code>, Node 24 and pnpm 10. No Docker: "
    "<code>db/local/01_supabase_shim.sql</code> gives a plain Postgres the parts of Supabase the schema needs.")
code("""
cd db && make reset        # create skolopals_dev, migrate, seed, run every test suite
cd .. && pnpm install
cp api/.env.example api/.env                      # then fill in (see the comments in the file)
cp apps/client/.env.example apps/client/.env.local
cp apps/admin/.env.example apps/admin/.env.local
pnpm dev                   # api :3000, client :3001, admin :3002
""")
m.table(
    ["Command", "What it does"],
    [
        ["<code>pnpm typecheck</code> · <code>pnpm lint</code> · <code>pnpm test</code>", "Across all workspaces (CI runs these plus <code>build</code> on every push)"],
        ["<code>cd db &amp;&amp; make test</code>", "Every database suite against <code>skolopals_dev</code>"],
        ["<code>make test DB_NAME=…</code>", "The same against a throwaway database, e.g. to rehearse a migration"],
        ["<code>cd db &amp;&amp; make types</code>", "Regenerate <code>packages/shared/src/database.types.ts</code>. Check the hand-written <code>Functions</code> block survives"],
        ["<code>npx next typegen</code> (in an app)", "Regenerate Next.js route types after adding a page"],
    ],
)

# ---------------------------------------------------------------------------------------------
# Part 3: Environments and deployment
# ---------------------------------------------------------------------------------------------

m.part("Part 3", "Environments and deployment", "For the developer",
       "The three environments, how a change travels from a commit to production, and how the database schema "
       "is changed safely.")

m.h2("3.1 The three environments")
m.table(
    ["", "Dev", "UAT", "Production"],
    [
        ["Website and portals", "<code>skolopals-web-dev</code>", "<code>skolopals-web-uat</code>", "<code>skolopals-web</code>"],
        ["Admin workspace", "<code>skolopals-admin-dev</code>", "<code>skolopals-admin-uat</code>", "<code>skolopals-admin</code>"],
        ["API", "<code>skolopals-api-dev</code>", "<code>skolopals-api-uat</code>", "<code>skolopals-api</code>"],
        ["Database", "Supabase <code>clnlvmnfhzyumykbzrjz</code>", "Supabase <code>dhmjzshlznhqohvkdcpz</code> (another account)", "<b>Same as dev</b>"],
        ["Deployed", "Automatically on every push to <code>main</code>", "After approval", "After approval"],
    ],
)
m.p("Every address ends in <code>.vercel.app</code>, e.g. <code>https://skolopals-web-uat.vercel.app</code>. The API "
    "is served under <code>/api/v1</code>.")
m.note("Dev and production share one database. Anything done on the dev site changes production data, and a "
       "migration applied for dev is live in production at once. UAT is the only fully separate copy.", "important")
m.p("UAT holds a seeded centre (<code>db/uat/01_seed_uat.sql</code>): staff, tutors, eleven families, a timetable, "
    "invoices and payments. <code>docs/UAT-TEST-DATA.md</code> lists the accounts and explains resetting it.")

m.h2("3.2 The release pipeline")
m.p("GitHub Actions owns every deployment through the Vercel CLI. Vercel's own Git integration is switched off, "
    "so pushing never deploys straight to production.")
code("""
push to main
  → CI: lint, typecheck, test, build                     (.github/workflows/ci.yml)
  → Deploy (dev): build all three apps, alias to *-dev   (.github/workflows/deploy.yml)
  → Smoke test (dev): Playwright
  → Deploy (uat)        ← waits for approval; rebuilds against the UAT database
  → Smoke test (uat)
  → Deploy (production) ← waits for approval
""")
m.steps(
    "To approve: GitHub → Actions → the <b>Deploy</b> run → <b>Review deployments</b> → tick <code>uat</code> or "
    "<code>production</code> → <b>Approve and deploy</b>.",
    "The UAT job refuses to run unless its database and Supabase URLs contain the UAT project ref, and checks "
    "<code>/api/health/ready</code> (database and Redis reachable) after deploying.",
    "Production is not smoke-tested automatically. Run <code>pnpm --filter @skolopals/client run smoke &lt;url&gt;</code> "
    "(and the admin equivalent) by hand after a release.",
)
m.h3("Configuration")
m.p("Values that differ per stage (<code>API_URL</code>, the UAT database and keys) are GitHub environment "
    "variables and secrets, injected at deploy time. The dev/production database, Supabase keys and Redis URL are "
    "set on the <code>skolopals</code> Vercel project itself, because dev and production share them. "
    "<code>docs/DEPLOY.md</code> has the full table.")
m.h3("Rolling back")
m.bullets(
    "<b>Fast:</b> Vercel → the project → Deployments → a previous <i>Ready</i> production deployment → "
    "<b>Promote to Production</b>. Do it for all three projects if the fault could be in any of them.",
    "<b>Reproducible:</b> revert the commit on <code>main</code> and let the pipeline run, or re-run an earlier "
    "successful Deploy run.",
    "Rolling back the apps does not roll back the database. Write a new migration that undoes the change.",
)

m.h2("3.3 Changing the database")
m.p("Migrations are plain SQL files in <code>db/migrations/</code>, named <code>YYYYMMDDNNNNNN_description.sql</code> "
    "and applied in name order by <code>db/scripts/migrate.sh</code>. Each runs in its own transaction and is "
    "recorded in <code>public.schema_migrations</code> (the file name without <code>.sql</code>), so it never runs twice.")
m.note("Never use <code>supabase db push</code> or paste a migration into the Supabase SQL editor. Anything "
       "applied without <code>migrate.sh</code> isn't recorded, and the next <code>make migrate</code> tries to "
       "apply it again and fails.", "important")
m.steps(
    "Write the migration. Make it safe to read top to bottom: create tables before functions that use them; "
    "<code>create or replace</code> for functions; explicit <code>grant</code> and <code>revoke</code> at the end.",
    "Add or extend a test suite in <code>db/scripts/</code> and wire it into the <code>db/Makefile</code> "
    "<code>test</code> target.",
    "Rehearse on a throwaway database: <code>createdb skolopals_try</code>, <code>make bootstrap DB_NAME=skolopals_try</code>, "
    "<code>DATABASE_URL=… ./scripts/migrate.sh</code>, <code>./scripts/seed.sh</code>, <code>make test DB_NAME=skolopals_try</code>, then drop it.",
    "Regenerate types (<code>make types</code>) if tables or views changed, and update the API and apps.",
    "Apply to each database before (or with) the code that needs it:",
)
code("""
cd db
make migrate DATABASE_URL="postgresql://…clnlvmnfhzyumykbzrjz…:5432/postgres"   # dev + production
make migrate DATABASE_URL="postgresql://…dhmjzshlznhqohvkdcpz…:5432/postgres"   # UAT
""")
m.p("Use the session connection on port 5432 for migrations and seeds; the deployed API uses the transaction "
    "pooler on 6543. If a deployed page fails just after a release, check first that the environment's database "
    "has every migration: code ahead of its schema is the usual cause.")
m.h3("If the ledger has drifted")
m.p("In November 2026 both dev and UAT had migrations applied by hand and not recorded. "
    "<code>db/scripts/repair-uat-ledger.sh</code> shows the safe way out: check each migration's objects really "
    "exist, record only those that do, and let <code>make migrate</code> apply the rest. To see where a database stands:")
code("select version from public.schema_migrations order by version desc limit 10;")

m.h2("3.4 Seed data")
m.table(
    ["Files", "Loaded by", "Contains"],
    [
        ["<code>db/seed/01–06_*.sql</code>", "<code>db/scripts/seed.sh</code> (every environment, including production)", "Reference data: CAPS subjects and grades, packages and fees, consent types and retention periods, assessment and aptitude question banks, expense categories"],
        ["<code>db/uat/01_seed_uat.sql</code>", "<code>db/scripts/seed-uat.sh &lt;url&gt;</code> (UAT only; refuses any other database)", "A whole sample centre for testing. <code>--reset</code> wipes and reloads it"],
    ],
)
m.p("Production must have the reference seeds, the aptitude bank in particular: without it every new application "
    "stops at \"No aptitude test is available\".")

# ---------------------------------------------------------------------------------------------
# Part 4: Operations
# ---------------------------------------------------------------------------------------------

m.part("Part 4", "Operations", "For the developer",
       "What runs by itself, what someone has to do each month, and how to deal with the problems most likely "
       "to come up.")

m.h2("4.1 What runs by itself")
m.table(
    ["Job", "When", "Where it runs", "What it does"],
    [
        ["Enrolment offers", "Daily 06:00 UTC", "Vercel Cron → <code>GET /api/v1/internal/jobs/enrolment-offers</code>",
         "Reminds families with an accepted application to pay, and lapses offers left unpaid"],
        ["Staging clean-up", "Daily 01:30 UTC", "Vercel Cron → <code>/internal/jobs/staging-cleanup</code>",
         "Deletes uploads never sent (abandoned forms) after 24 hours, in every bucket"],
        ["Late pickups", "Every 10 minutes, 13:00–20:59 SAST, Mon–Sat", "Supabase Cron (<code>pg_cron</code>) → <code>private.alert_late_pickups()</code>",
         "Alerts guardians and staff when a learner is still at the centre after their class. The door screens run the same check"],
    ],
)
m.p("Vercel Cron calls carry <code>Authorization: Bearer $CRON_SECRET</code>; without the secret the job endpoints "
    "refuse every call. The late-pickup check runs in the database, so it keeps running whatever happens to the API. "
    "Check job results in Vercel → <code>skolopals</code> → Logs, and in Supabase → Integrations → Cron.")

m.h2("4.2 Monthly routines (done by staff in the admin workspace)")
m.table(
    ["When", "What", "Where"],
    [
        ["On the 15th", "Raise next month's invoices", "Admin → Billing → <b>Run invoices</b> (choose the month)"],
        ["After the 3-day grace period", "Add the late fee to invoices still unpaid", "Admin → Billing → <b>Apply late fees</b>"],
        ["As proofs arrive", "Check PayShap proofs of payment", "Admin → Payments"],
        ["When recruiting", "Open and close tutor applications", "Admin → Tutor applications"],
    ],
)

m.h2("4.3 Deleting personal data (POPIA)")
m.p("Nothing is deleted silently. The database lists what has passed its retention period, an administrator "
    "confirms each deletion, and every deletion is written to <code>data_retention_log</code>. Retention periods "
    "are rows in <code>data_retention_policies</code>, which the privacy page reads.")
m.table(
    ["Records", "Kept for", "How they are deleted"],
    [
        ["Unsuccessful or withdrawn tutor applications (with ID, selfie and documents)", "12 months after the decision",
         "Admin → Tutor applications → <b>Due for deletion</b> → <b>Delete</b>. Removes the files too; if the files "
         "can't be removed, nothing is deleted"],
        ["Learner records", "Per <code>data_retention_policies</code> (<code>learner_records</code>), counted from the day the learner left",
         "Listed by <code>GET /api/v1/admin/retention/due</code> (view <code>v_retention_due</code>). There is no admin screen yet: "
         "the deletion is done by hand and confirmed with <code>POST /api/v1/admin/retention/:learnerId/action</code>, which logs it"],
    ],
)

m.h2("4.4 Common problems and fixes")
m.faq([
    ("A page shows \"Something went wrong on our side\" with a reference number.",
     "The reference is the error digest. Search for it in Vercel → the app's project (<code>skolopals-web</code> or "
     "<code>skolopals-admin</code>) → Logs. The app log usually shows an <code>ApiError</code>; search the "
     "<code>skolopals</code> (API) logs at the same moment for the SQL error behind it. A message like "
     "<i>relation … does not exist</i> means the database is missing a migration (3.3)."),
    ("Something changed in the database but the site still shows the old value.",
     "It is cached. Reference data stays in Redis for up to an hour: delete the key (for example "
     "<code>skolopals:reference:consentTypes</code>) in the Upstash console. Public pages cache API calls for their "
     "freshness period: up to an hour for reference data, a minute for switches such as tutor applications."),
    ("Nobody receives confirmation or password-reset emails.",
     "Supabase's built-in sender allows only a few emails an hour. Check Supabase → Authentication → Logs, and set up "
     "a custom SMTP sender (1.3). Also check the redirect allow-list (Authentication → URL Configuration) contains "
     "the site's <code>/auth/confirm</code> address."),
    ("The deploy to UAT or production is waiting.",
     "It needs approval: Actions → the Deploy run → Review deployments (3.2)."),
    ("A UAT page fails after a release that works on dev.",
     "UAT has its own database: run <code>make migrate</code> against UAT. If the UAT Supabase project is on the Free "
     "plan, it may also have paused; restore it in the Supabase dashboard."),
    ("Parents can't join an online class.",
     "The Join link opens 15 minutes before the start and closes at the end. The class needs a meeting link "
     "(Admin → Timetable) and the learner must be placed in it."),
    ("A new application says no aptitude test is available.",
     "The aptitude seed (<code>db/seed/06_aptitude.sql</code>) isn't loaded on that database. Run <code>seed.sh</code>."),
    ("Someone needs staff access.",
     "Admin → Users → invite them with the right role. Tutors can also come through Tutor applications. Only a "
     "superadmin can make someone an administrator; <code>db/scripts/create-superadmin.sh</code> creates the first one."),
])

m.h2("4.5 Where to find more")
m.table(
    ["Document", "What it holds"],
    [
        ["<code>README.md</code>", "Repository layout and getting started"],
        ["<code>docs/DEPLOY.md</code>", "The pipeline, aliases, every environment value and where it is set"],
        ["<code>docs/BRS-skolopals-2026.md</code>", "Business requirements (BR numbers referenced in code and specs)"],
        ["<code>docs/SPEC-*.md</code>", "One specification per feature: decisions, data model, API, edge cases"],
        ["<code>db/README.md</code>, <code>db/docs/</code>", "The database: running it, the ERD, why tables are shaped as they are"],
        ["<code>docs/UAT-TEST-DATA.md</code>", "The UAT sample centre, its accounts and how to reset it"],
        ["<code>docs/POPIA-policy.md</code>", "The privacy policy the system implements"],
        ["<code>docs/manual/</code>", "The User manual and Tutor guide, their build scripts and the screenshot tooling"],
    ],
)

m.build(ROOT / "Skolopals-Technical-Handover.pdf")
