# Email notifications — Spec

**Status:** Partly built · **Date:** 2026-12-03

> **Built 2026-12-14** (migration `20261214000001_email_outbox`, `api/src/modules/email/`): phase A plumbing (outbox, enqueue, pg_net ping, pg_cron sweep, dispatcher with log/send modes, caps, retries, Resend client), and the emails **P2** `enrolment_accepted`, **P6** `invoice_issued`, **A1** `admin_new_tutor_application`, plus `learner_password_help` (apps/learner "Forgot password?", not in the original catalogue). **Built 2026-12-18** (migration `20261218000001_enrolment_emails`): **P1** `enrolment_received` and **A2** `admin_learner_application_ready` (with its in-app notification), queued by deferred triggers on `enrolments`, `aptitude_attempts` and `learner_documents` rather than inside the three functions in section 4.7. P1 has no new in-app notification: the portal already derives one from the application's stage. P1 does not quote a review turnaround (O4 is open). A2 is sent once per aptitude attempt, so admins hear again after a retake. Also `aptitude_retake` (parents, when an admin uses "Let them take the test again"; not in the original catalogue), and that button's fix: a set-aside finished attempt keeps its result. Queued by triggers, not call sites. **Not yet:** invoice PDFs (P2/P6 link to `/parent/account/{invoice}` instead), the other templates, `email_suppressions` and the Resend webhook, the admin email log page, information requests. Buttons link to `/parent/account`, not `/parent/billing` (no such route).

The system emails parents, tutors and administrators when something important happens: a step in a child's enrolment, a decision or request on a tutor's application, a new application for the admins to review, and every invoice issued. Email is a second channel next to the existing in-app notifications (`private.notify` → portal "Updates" card), not a replacement.

---

## 1. Decisions (brainstorm 2026-12-03)

| Topic | Decision |
| :--- | :--- |
| Provider | **Resend.** Domain **`skolopalsedu.co.za`** verified on 2026-12-03 (DNS at GoDaddy, Resend region eu-west-1 Ireland) |
| Sender | `Skolopals <notifications@skolopalsedu.co.za>`, **reply-to `info@skolopalsedu.co.za`** |
| Channels | **Email + in-app.** Every emailed event also writes the in-app notification. Events not listed in section 3 stay in-app only |
| Opt-out | **None.** All emails are transactional service messages (POPIA s69 does not apply: no direct marketing). The footer says why the person is receiving it |
| Dispatch | **Database outbox + instant ping.** The stored procedure writes an `email_outbox` row in its own transaction; the transaction pings the API through `pg_net` once it commits; `pg_cron` sweeps every 2 minutes for retries. Nothing is emailed if the action rolls back |
| Format | **Branded HTML + plain-text alternative**, English only. Logo, short message, one call-to-action button deep-linking into the right portal page, footer with centre contact details |
| Parent events | Application received · accepted (with offer invoice) · declined · paid and enrolled · placed in a class · every invoice issued |
| Parent events **not** emailed | Day-3 offer reminder, offer lapsed, payment proof rejected, partial payment received, sign-out and late-pickup alerts. These stay in-app only |
| Tutor events | Application approved · application rejected · police clearance requested · **information requested (new feature, section 6)** |
| Tutor events **not** emailed | Shortlisted (stays in-app) |
| Admin recipients | **Users with the `admin` role only**, active (not banned). Superadmins who do not also hold `admin` are not emailed |
| Admin events | New tutor application · learner application **ready for review** (report card and aptitude test done) · police clearance received · proof of payment to check |
| Invoices | **Every issued invoice, with a PDF attached.** The same PDF can be downloaded from the parent portal and the admin app |
| VAT | **Not VAT-registered.** The PDF is titled "Invoice", with no VAT lines |
| PDF header/footer | Centre name, address and contacts · PayShap payment details from `payment_settings` · logo |
| Volume | **Resend free plan** (100/day, 3,000/month) for under ~60 families. A configurable daily/monthly cap holds overflow in the queue for the next day instead of failing |
| Dev / UAT | **Log only, never send.** Emails are rendered and stored in the outbox and visible in the admin email log, but Resend is never called |
| Visibility | **Admin email log page** with delivery status (from Resend webhooks), the rendered email, and a **Resend** button |
| Rejection email | Does **not** include the admin's `decision_note`, which is written as an internal note |
| Late fees | An invoice is emailed **once, when issued**. A late-fee line added to an existing invoice does not re-send it; a stand-alone late-fee invoice is emailed like any other |
| Offer invoice | Not emailed twice: the "accepted" email **is** the invoice email for the offer invoice (PDF attached) |

---

## 2. Architecture

```
 stored procedure (one transaction)
   ├─ business change (accept enrolment, raise invoice, …)
   ├─ private.notify(...)                → in-app (unchanged)
   └─ private.enqueue_email(...)         → email_outbox rows (status 'queued')
         └─ first enqueue in the txn: net.http_post(dispatch URL)   ← pg_net only sends after COMMIT
                                                     │
 pg_cron every 2 min ── net.http_post ───────────────┤   (sweep: retries, cap overflow, missed pings)
 Vercel Cron daily ──────────────────────────────────┤   (backstop)
                                                     ▼
 API  GET /api/v1/internal/jobs/email-dispatch  (CronSecretGuard)
   1. take the dispatch lease (one dispatcher at a time → respects Resend's rate limit)
   2. claim due rows: status='queued' and next_attempt_at <= now()  (for update skip locked)
   3. resolve the recipient's address, render template, build PDF if needed
   4. EMAIL_MODE=send → Resend (Idempotency-Key = outbox id) · EMAIL_MODE=log → store only
   5. mark sent / logged / failed (with backoff) / skipped / suppressed
                                                     ▼
 Resend ── webhook ──► POST /api/v1/webhooks/resend  → delivered / bounced / complained
```

Why this shape:

- **Most events start in the database**, some with no API request at all (the daily offer job, triggers). An API-side "send after the call returns" would miss those or duplicate their logic.
- **The outbox commits with the business change.** A rolled-back accept never emails, and a committed one is never lost even if the API is down.
- **Rendering happens after commit**, so invoice emails see every line. Every invoice function inserts the `invoices` row first and its `invoice_lines` after.
- `pg_net` queues the HTTP request in `net.http_request_queue` inside the same transaction, so a rollback also cancels the ping.

### 2.1 Environments

| | `EMAIL_MODE` | Resend called | Webhook | Notes |
| :--- | :--- | :--- | :--- | :--- |
| local dev | `log` | never | — | `pg_net`/`pg_cron` may be absent: enqueue still works; run the dispatcher by hand (`curl` with `CRON_SECRET`) |
| UAT | `log` | never | — | Testers read the rendered emails in the admin email log |
| production | `send` | yes | yes | |

Each environment's database pings **its own** API: the dispatch URL and secret live in that database's Supabase Vault (section 4.4), never in a migration. `EMAIL_MODE` defaults to `log` when unset, so a misconfigured environment fails safe.

---

## 3. Event catalogue

`Template` is the key in `email_outbox.template` and the file name of the template in the API. "New in-app" marks events that also need a new `private.notify` call, since today they notify no one.

### 3.1 Parents

Recipients are the learner's guardians (`private.guardian_ids(learner_id)`), except invoices, which go to the **billing account's guardian** (`billing_accounts.guardian_id`).

| # | Template | Fires in | Subject | Content | Button → | Attachment | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| P1 | `enrolment_received` | `private.submit_enrolment` | We've received {First}'s application | What happens next: the aptitude test if `private.enrolment_requires_aptitude()`, then review by the centre; how long review usually takes | Continue application → `/parent` | — | **New in-app** |
| P2 | `enrolment_accepted` | `private.accept_enrolment_on` | {First}'s application has been accepted | Amount due, pay-by date (`offer_expires_on`), how to pay with PayShap | View invoice & pay → `/parent/billing` | Offer invoice PDF | Replaces the `invoice_issued` email for this invoice (section 5.1). Also fires when a lapsed offer is accepted again |
| P3 | `enrolment_declined` | `public.decline_enrolment` | Update on {First}'s application | Reason and the admin's optional message, as in-app | Contact us → `/contact` | — | **Not** sent for "Offer lapsed" (that path is in `process_enrolment_offers`, which stays in-app only) |
| P4 | `enrolment_activated` | `private.verify_payment_submission`, activation branch | Payment confirmed: {First} is enrolled | Payment confirmed; the timetable is in the portal, or "we're finalising {subject} and will let you know" for unplaced subjects | View timetable → `/parent` | — | The next-month invoice raised by `bill_after_activation` arrives as its own P6 email |
| P5 | `learner_placed` | New trigger on `class_enrolments` (section 4.6) | {First} has a place in {Class} | Class name, subject, day(s) and time, tutor's first name, start date | View timetable → `/parent` | — | **New in-app.** Admin placements only (`placement_method = 'admin'`) for an `active` enrolment. Automatic placement at activation is already covered by P4 |
| P6 | `invoice_issued` | Deferred trigger on `invoices` (section 5.1) | Invoice {number} from Skolopals: R{total} due {due_on} | Invoice number, period, learner(s), total, due date, PayShap details, reference to use | View & pay → `/parent/billing` | Invoice PDF | Monthly run, next-month invoice on activation, stand-alone late-fee invoice, any future path |

### 3.2 Tutors and applicants

| # | Template | Fires in | Subject | Content | Button → | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| T1 | `tutor_application_approved` | `public.approve_tutor_application` | Welcome to Skolopals | Approved; **sign out and sign in again** to open the tutor portal; vetting to finish before the first class | Open the tutor portal → `/tutor` | |
| T2 | `tutor_application_rejected` | `public.set_tutor_application_status` (`rejected`) | Your application to teach at Skolopals | Same wording as in-app. No decision note | — | |
| T3 | `police_clearance_requested` | `public.request_police_clearance` | Please upload your police clearance certificate | The admin's note, or the default sentence | Upload it → `/teach` (applicant) or `/tutor` (tutor) | Applicants and existing tutors |
| T4 | `information_requested` | `public.request_information` (new, section 6) | Skolopals needs some information from you | The admin's message verbatim; "Reply to this email to send it to us." | — | Reply-to `info@`. Subject carries a reference, e.g. `[TA-3F2A]`, so replies are easy to match |

### 3.3 Admins

Recipients: `private.admin_role_ids()` (new, section 4.5). Every admin email links to the record in the admin app (`ADMIN_SITE_URL`).

| # | Template | Fires in | Subject | Button → | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| A1 | `admin_new_tutor_application` | `private.submit_tutor_application` | New tutor application: {Name} | Review → `/tutor-applications/{id}` | In-app already exists (to all admins incl. superadmin, unchanged) |
| A2 | `admin_learner_application_ready` | When an enrolment's stage becomes `review` (section 4.7) | Application ready for review: {Learner}, Grade {n} | Review → `/enrolments/{id}` | **New in-app.** Once per enrolment |
| A3 | `admin_police_clearance_received` | `private.add_police_clearance` | Police clearance received: {Name} | Open → application or tutor page | |
| A4 | `admin_payment_proof_submitted` | PayShap proof submission (`payshap_payments.sql`, "Proof of payment to check") | Proof of payment to check: {Invoice number} | Check it → `/payments` | |

### 3.4 Shared template rules

- **Greeting** uses the recipient's first name from `profiles.full_name`.
- **Learner names**: first name only in subjects, as in-app does (`split_part(full_name, ' ', 1)`).
- **Money**: `R1 234.00` (same `FM999G990D00` format the in-app messages use, done in TS with `Intl.NumberFormat('en-ZA')`).
- **Dates**: `Fri 12 Dec 2026`, Africa/Johannesburg.
- **Footer**: "You're receiving this because you have an account with Skolopals Tutoring Centre." + centre name, address, phone, `info@skolopalsedu.co.za`. No unsubscribe link (transactional).
- **Buttons** are absolute URLs built from `CLIENT_SITE_URL` / `ADMIN_SITE_URL`. Deep links require sign-in; the login page already honours `next`.
- **No personal data beyond what the recipient already sees in the portal.** No ID numbers, medical info or report-card marks in any email.

---

## 4. Database changes

One migration: `db/migrations/2026120300000X_email_notifications.sql`.

### 4.1 `email_outbox`

```sql
create table public.email_outbox (
  id                  uuid primary key default gen_random_uuid(),
  template            text not null,
  recipient_id        uuid references public.profiles (id) on delete set null,
  to_email            text,                -- resolved at send time; kept as the address actually used
  payload             jsonb not null default '{}',   -- structured data for the template, not rendered text
  invoice_id          uuid references public.invoices (id) on delete set null,  -- attach this invoice's PDF
  notification_id     uuid references public.notifications (id) on delete set null,  -- the in-app twin
  idempotency_key     text not null unique,  -- e.g. 'enrolment_accepted:<enrolment>:<accepted_at>:<recipient>'
  priority            smallint not null default 5,  -- lower sends first: decisions 1, invoices 5, admin 7
  status              text not null default 'queued' check (status in
                        ('queued', 'sending', 'sent', 'logged', 'delivered', 'bounced',
                         'complained', 'failed', 'skipped', 'suppressed')),
  attempts            smallint not null default 0,
  next_attempt_at     timestamptz not null default now(),
  locked_until        timestamptz,
  last_error          text,
  provider_message_id text unique,
  subject             text,                -- stored after rendering, for the log page
  html                text,                -- stored after rendering (kept 90 days, section 4.8)
  resent_from         uuid references public.email_outbox (id) on delete set null,
  created_at          timestamptz not null default now(),
  sent_at             timestamptz,
  status_changed_at   timestamptz not null default now()
);

create index on public.email_outbox (next_attempt_at, priority) where status = 'queued';
create index on public.email_outbox (recipient_id, created_at desc);
create index on public.email_outbox (created_at desc);
```

Status meanings: `logged` = rendered in log mode, not sent · `sent` = accepted by Resend · `delivered`/`bounced`/`complained` = from the webhook · `failed` = gave up after retries · `skipped` = no usable address (none, or a synthetic learner address on `id.skolopalsedu.co.za`) · `suppressed` = the address is on the suppression list.

RLS: enabled, **no policies for `authenticated`**. Admin reads go through the API (section 7), like `list_tutor_applications`.

### 4.2 `email_suppressions`

```sql
create table public.email_suppressions (
  email        text primary key,            -- lower-cased
  reason       text not null check (reason in ('hard_bounce', 'complaint', 'manual')),
  source_id    uuid references public.email_outbox (id) on delete set null,
  created_at   timestamptz not null default now(),
  cleared_by   uuid references public.profiles (id),
  cleared_at   timestamptz
);
```

A hard bounce or complaint adds the address. While a row is uncleared, sends to that address become `suppressed`. An admin can clear it from the log page after the parent fixes their address.

### 4.3 `private.enqueue_email`

```sql
private.enqueue_email(
  p_recipients  uuid[],
  p_template    text,
  p_payload     jsonb,
  p_key         text,          -- idempotency stem; the recipient id is appended
  p_invoice_id  uuid default null,
  p_priority    smallint default 5
) returns void
```

- One row per distinct non-null recipient, `on conflict (idempotency_key) do nothing`, so a repeated call or job run never double-sends.
- After inserting, if `current_setting('skolopals.email_ping', true)` is not `'on'`, it calls `private.ping_email_dispatch()` and sets the flag with `set_config(..., true)` (transaction-local). **One ping per transaction**, however many emails it queued. The monthly invoice run is one transaction and so one ping.
- `security definer`, `search_path = ''`, `revoke ... from public, anon, authenticated` like `private.notify`.

Call sites put it directly after the matching `private.notify(...)`. Email is **not** folded into `private.notify` because only some notify calls are emailed, and because there are already two `notify` overloads with different argument orders (`(uuid[], text, text)` and `(text, text, uuid[])`). Templates need structured data, not the in-app sentence.

### 4.4 `private.ping_email_dispatch()`

Reads `email_dispatch_url` and `cron_secret` from `vault.decrypted_secrets` and calls `net.http_get(url, headers => {"Authorization": "Bearer <secret>"})`. If `pg_net` is missing or the secrets are not set (local DB), it returns silently and the sweep or a manual run picks the rows up. The migration follows the `late_pickup_schedule` pattern: `create extension if not exists pg_net` only where available.

Schedule (same guard as `20261125000011_late_pickup_schedule.sql`):

```sql
select cron.schedule('skolopals-email-sweep', '*/2 * * * *',
  $$select private.ping_email_dispatch_if_due()$$);
```

`ping_email_dispatch_if_due()` pings only when a `queued` row is due, so an idle system makes no HTTP calls.

Per-environment setup (once, by hand, documented in `docs/DEPLOY.md`):

```sql
select vault.create_secret('https://<api-host>/api/v1/internal/jobs/email-dispatch', 'email_dispatch_url');
select vault.create_secret('<same value as the API CRON_SECRET>', 'cron_secret');
```

### 4.5 `private.admin_role_ids()`

Active users holding the `admin` role. Superadmin is not included unless the user also has `admin`. "Active" means the same test `alert_late_pickups` uses: `banned_until is null or banned_until <= now()`. The existing `private.admin_ids()` stays as it is for in-app notifications.

### 4.6 Placement trigger (P5)

`after insert on public.class_enrolments for each row` when `new.placement_method = 'admin'` and the enrolment is `active`: notify (in-app) and enqueue `learner_placed` to the guardians with class, subject, schedule, tutor first name and `joined_on`. Key: `learner_placed:<class_enrolment id>`. A trigger rather than a call site, because manual placement is a plain `insert` from `TimetableRepository.placeLearner`.

### 4.7 "Ready for review" (A2)

New helper `private.maybe_announce_ready_for_review(p_enrolment_id)`: if `v_enrolment_progress.stage = 'review'`, notify admins in-app and enqueue `admin_learner_application_ready` with key `learner_ready:<enrolment id>`. It is called at the end of the three functions that can move an application into review:

- `private.submit_enrolment` (when no aptitude test is required and a report card was given)
- `private.aptitude_complete`
- `private.replace_report_card`

The idempotency key makes it fire once per enrolment, even if a report card is replaced later.

### 4.8 Retention

A daily `pg_cron` job, `skolopals-email-retention`:

- Clears `html` and `payload` on rows older than **90 days**. The row stays as a delivery record.
- Deletes rows older than **24 months**.

Add both to the POPIA retention schedule (`docs/POPIA-policy.md`) and the `retention_policies` table.

### 4.9 Centre details

The PDF and email footer need data the schema does not have. Add a single-row `public.centre_details` table: `trading_name`, `address_lines text[]`, `phone`, `email`, `website`, `updated_at`, `updated_by`. It is editable by superadmin under Settings. Payment details keep coming from the `payment_settings` row in effect on the invoice's `issued_on`.

---

## 5. Invoices

### 5.1 Which invoices are emailed

A **deferred constraint trigger** (`after insert or update of status on public.invoices deferrable initially deferred`) runs at commit, when the lines and any `enrolments.offer_invoice_id` link exist:

- `status = 'issued'` (inserted as issued, or `draft` → `issued`);
- **not** an offer invoice (`exists (select 1 from enrolments where offer_invoice_id = new.id)` → skip; P2 carries it);
- total > 0.

It enqueues `invoice_issued` to `billing_accounts.guardian_id` with `p_invoice_id = new.id`, key `invoice_issued:<invoice id>`, priority 5. It also writes the in-app notification "Invoice {number}: R{total} due {date}" **only for invoices that do not already have one**: the monthly run and late-fee invoices. The activation and offer paths already mention the invoice in their own message.

Covered automatically: `run_monthly_invoices`, `bill_after_activation`, the stand-alone invoice in `apply_late_fees`, and any future invoice path.

### 5.2 PDF

- **Library:** `pdfkit` in the API. Pure JS, no headless browser, fits a Vercel function.
- **Service:** `api/src/modules/billing/invoice-pdf.service.ts` → `render(invoiceId): Promise<Buffer>`.
- **Data:** `v_invoice_status` (number, issued/due dates, total, paid, balance, status) + live `invoice_lines` (`voided_at is null`) + the billing account guardian + learners on the lines + `payment_settings` in effect on `issued_on` + `centre_details`.
- **Layout (A4):** logo and centre details top left; "INVOICE", number, issue date, due date top right; "Bill to" guardian name and email; lines table (description, learner, amount); total, paid, **balance due**; payment box: "Pay with PayShap to {payshap_id} ({account_name}, {bank_name}). Use **{invoice number}** as the reference." + `instructions`; footer with contact details. Cancelled invoices get a "CANCELLED" watermark; fully paid ones get "PAID".
- **Generated on demand, not stored.** The email attachment and the portal download come from the same function, so they always match the current data. File name: `Skolopals-{invoice_number}.pdf`.
- **Download endpoints:**
  - `GET /api/v1/billing/invoices/:id/pdf`: the parent (guardian on the billing account, checked through the existing RLS read of the invoice) or an admin.
  - Parent portal `/parent/billing`: "Download PDF" on each invoice. Admin billing page: the same.

---

## 6. Information requests (new feature)

Lets an admin ask an applicant or tutor for anything, not just police clearance. Replies come by email to `info@`; there is no reply UI in the app.

### 6.1 Schema

```sql
create table public.information_requests (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid references public.tutor_applications (id) on delete cascade,
  tutor_id       uuid references public.tutors (id) on delete cascade,
  reference      text not null unique,        -- 'TA-3F2A' / 'TU-91C0', shown in the subject
  message        text not null check (length(trim(message)) between 1 and 2000),
  requested_by   uuid not null references public.profiles (id),
  requested_at   timestamptz not null default now(),
  resolved_at    timestamptz,
  resolved_by    uuid references public.profiles (id),
  resolution_note text not null default '',
  check ((application_id is null) <> (tutor_id is null))
);
```

RLS: admins read all; the applicant or tutor reads their own (so `/teach` and the tutor portal can show open requests).

### 6.2 Functions

| Function | Caller | Does |
| :--- | :--- | :--- |
| `public.request_information(p_application_id, p_tutor_id, p_message)` | admin | Exactly one id. The application must be `submitted` or `shortlisted`. Inserts the request, notifies (in-app) and enqueues `information_requested` (priority 1) |
| `public.resolve_information_request(p_id, p_note)` | admin | Marks it resolved ("Received by email on 4 Dec") |

### 6.3 UI

- **Admin**, on `/tutor-applications/[id]` and `/tutors/[id]`: a **Request information** button next to *Request police clearance* that opens a dialog with a message field. Below it, a list of requests showing reference, message, who and when, open/resolved, and a **Mark resolved** button with an optional note.
- **Applicant `/teach` and tutor portal home:** a card per open request with the message and "Please reply to the email we sent, or email info@skolopalsedu.co.za quoting {reference}."

---

## 7. API changes

New module `api/src/modules/email/`, following the module/manager/repository pattern:

| File | Purpose |
| :--- | :--- |
| `email.module.ts` | Wires the module; imports `BillingModule` for the PDF service |
| `email-dispatch.service.ts` | Takes the lease, claims rows, renders, sends or logs, updates status |
| `resend.client.ts` | Thin wrapper over the `resend` SDK; sets `Idempotency-Key: <outbox id>` |
| `templates/*.ts` | One file per template key: `(payload, ctx) => { subject, html, text }` |
| `templates/layout.ts` | Shared table-based HTML layout with inline CSS (logo, body, button, footer) plus an HTML-escape helper. Plain TS template literals, no React in the API |
| `email.repository.ts` | Outbox claim/update SQL, recipient resolution (`auth.users.email` + `profiles.full_name`), suppressions |
| `email-log.controller.ts` | Admin endpoints (below) |
| `resend-webhook.controller.ts` | `POST /api/v1/webhooks/resend`, `@Public()`, verifies the Svix signature with `RESEND_WEBHOOK_SECRET` |

### 7.1 Dispatcher

`GET /api/v1/internal/jobs/email-dispatch`, added to the existing `JobsController` (`CronSecretGuard`, `@Public()`). Also add it to `api/vercel.json` as a daily backstop (`0 5 * * *`).

1. **Lease:** `update email_dispatch_lease set locked_until = now() + interval '90 seconds' where id = 1 and (locked_until is null or locked_until < now()) returning ...`. No row back means another dispatcher is running, so return `{ busy: true }`.
2. **Caps:** count rows that reached Resend (`sent`, `delivered`, `bounced`, `complained`) since UTC midnight and since the 1st of the month. If `EMAIL_DAILY_CAP` / `EMAIL_MONTHLY_CAP` would be exceeded, leave the remainder `queued` with `next_attempt_at` = next UTC midnight (or next month). An admin warning shows on the log page. Caps only apply in `send` mode.
3. **Claim** up to 25 rows: `status='queued' and next_attempt_at <= now()`, ordered by `priority, created_at`, `for update skip locked`, then set `status='sending', locked_until = now() + 2 min`.
4. **Per row:** resolve the address → `skipped` if empty or synthetic; `suppressed` if on the list. Render; attach the PDF if `invoice_id`. Store `subject`, `html`, `to_email`.
5. **Send** (`send` mode): Resend `emails.send` with from, reply-to, to, subject, html, text, attachments, and tags `template=<key>`. On success: `sent`, `provider_message_id`, `sent_at`. Then wait `EMAIL_SEND_INTERVAL_MS` (default 600 ms) to stay under Resend's rate limit.
   **Log** mode: `logged`.
6. **Failure:** `attempts += 1`. Resend 4xx validation error → `failed` at once. 429/5xx/network → `queued` with backoff 1 min, 5 min, 30 min, 2 h, 6 h; after 6 attempts → `failed`.
7. Stop claiming after ~45 s of work. If rows are still due, the 2-minute sweep continues.
8. Release the lease. Return `{ sent, logged, failed, skipped, deferred }`. Log a summary line like the other jobs.

A `sending` row whose `locked_until` has passed (a crashed run) is reclaimed by the next run. Resend's idempotency key stops a double send.

### 7.2 Webhook

Handles `email.delivered`, `email.bounced`, `email.complained` and `email.delivery_delayed` (logged only). It matches on `provider_message_id`, updates `status` and `status_changed_at`, and adds a suppression for hard bounces and complaints. Unknown ids get `200` and are ignored. Configure it in Resend → Webhooks for production only.

### 7.3 Admin email log endpoints (admin + superadmin)

| Endpoint | Does |
| :--- | :--- |
| `GET /api/v1/email/outbox?status=&template=&q=&from=&to=&page=` | Paged list: created, recipient name and email, template, subject, status, attempts, last error |
| `GET /api/v1/email/outbox/:id` | Detail including the rendered `html` (shown in a sandboxed iframe) |
| `POST /api/v1/email/outbox/:id/resend` | Inserts a copy (`resent_from`, key `<old key>:resend:<n>`, status `queued`) and pings the dispatcher. Re-resolves the address, so a corrected email gets used |
| `GET /api/v1/email/suppressions` / `DELETE /api/v1/email/suppressions/:email` | List and clear suppressions |

### 7.4 Environment variables (api)

| Name | Kind | Value |
| :--- | :--- | :--- |
| `EMAIL_MODE` | variable | `send` in production, `log` elsewhere; **defaults to `log`** |
| `RESEND_API_KEY` | secret | Production only. A sending-only key restricted to `skolopalsedu.co.za` |
| `RESEND_WEBHOOK_SECRET` | secret | Production only |
| `EMAIL_FROM` | variable | `Skolopals <notifications@skolopalsedu.co.za>` |
| `EMAIL_REPLY_TO` | variable | `info@skolopalsedu.co.za` |
| `EMAIL_DAILY_CAP` / `EMAIL_MONTHLY_CAP` | variable | `95` / `2900` on the free plan; raise or unset after an upgrade |
| `EMAIL_SEND_INTERVAL_MS` | variable | `600` |
| `CRON_SECRET`, `CLIENT_SITE_URL`, `ADMIN_SITE_URL` | existing | Reused |

Validate them in the existing config schema (zod). If `EMAIL_MODE=send` and `RESEND_API_KEY` is missing, the API fails to boot.

---

## 8. Admin app

- **New page `/email-log`** in the admin nav, next to *Notifications*:
  - **Filters:** status, template, date range, recipient search.
  - **Table:** when, to, template, subject, status badge (queued / sent / delivered / bounced / failed / logged / skipped / suppressed), attempts.
  - **Row drawer:** rendered email preview, timeline, last error, **Resend** button, and **Clear suppression** when the address is suppressed.
  - **Banners:** a cap warning when emails are being held back for tomorrow; in UAT, "Emails are not sent in this environment: previews only."
- **Settings → Centre details** (superadmin): edit `centre_details`.
- Tutor application and tutor pages get the information-request UI (section 6.3).
- The billing page gets **Download PDF** per invoice.

## 9. Client app

- `/parent/billing`: **Download PDF** per invoice.
- `/teach` and the tutor portal home: open information-request cards.
- Public: `logo-email.png` (≈ 360×120, PNG, not JPEG) in `apps/client/public/email/`, referenced by absolute URL in the email layout.

---

## 10. Deliverability and DNS

- `skolopalsedu.co.za` is verified in Resend (SPF and DKIM). **Add a DMARC record** at GoDaddy if there isn't one: `_dmarc TXT "v=DMARC1; p=none; rua=mailto:info@skolopalsedu.co.za"`. Move to `p=quarantine` after a month of clean reports.
- **Open and click tracking off.** It isn't needed for transactional mail, rewritten links hurt deliverability, and it avoids tracking parents without a stated purpose under POPIA.
- TLS: leave it **Opportunistic**. Enforced TLS can bounce mail to small South African mail hosts.
- `info@skolopalsedu.co.za` must be a real, monitored mailbox before go-live, because it receives every reply, including information-request replies.

## 11. POPIA

- Update `docs/POPIA-policy.md`:
  - Name Resend as an operator (s20/s21).
  - Record the cross-border transfer to the EU/US (s72). Resend is US-based and processes in eu-west-1.
  - Add the email retention periods from section 4.8.
- Email content stays minimal (section 3.4). Invoice PDFs contain names and amounts only.
- Sign a data processing agreement with Resend (accept their DPA in the dashboard).

---

## 12. Build phases

| Phase | Scope | Depends on |
| :--- | :--- | :--- |
| **A. Plumbing** | Migration: `email_outbox`, `email_suppressions`, `email_dispatch_lease`, `enqueue_email`, `ping_email_dispatch*`, `admin_role_ids`, cron jobs, retention. API email module, dispatcher, log mode, Resend client, layout, config. One template (`enrolment_accepted`) end to end | — |
| **B. Templates and call sites** | All templates in section 3 except P6. `enqueue_email` calls in the functions listed. New in-app notifications for P1, A2. Placement trigger (P5). Ready-for-review helper (A2) | A |
| **C. Invoices** | `centre_details`, `invoice-pdf.service.ts`, deferred invoice trigger, P6, PDF attached to P2, download endpoints and buttons | A |
| **D. Information requests** | Section 6 schema, functions, API, admin and client UI, T4 | A |
| **E. Admin email log** | Section 7.3 endpoints, `/email-log` page, Resend webhook, suppressions | A |
| **F. Go-live** | DMARC, `info@` mailbox, Resend DPA, Vault secrets per environment, production env vars, webhook endpoint, POPIA update, smoke test with staff addresses | A–E |

`verify:email` smoke script (`api/scripts/email-smoke.ts`, like `verify:applications`): accepts a seeded application, issues a monthly invoice, requests information, then asserts the right outbox rows exist with the right recipients, keys and rendered subjects, and that a second dispatcher run sends nothing.

---

## 13. Acceptance checklist

- [ ] Submitting an enrolment emails every guardian "We've received…" and shows it in-app.
- [ ] Accepting an application emails the guardians with the offer invoice PDF attached. **No separate invoice email** is sent for that invoice.
- [ ] Declining emails the reason. A lapsed offer sends **no** email (in-app only).
- [ ] Verifying the payment that settles an offer emails "is enrolled", and the next-month invoice arrives as its own email with its PDF.
- [ ] Placing a waiting learner in a class from the admin app emails the guardians the class details.
- [ ] The monthly invoice run emails one invoice per billing account, each with the correct PDF, and pings the dispatcher once.
- [ ] Day-3 reminders, proof rejections, partial-payment messages and sign-out/late-pickup alerts stay **in-app only**.
- [ ] Approving and rejecting a tutor application email the applicant. Shortlisting does not. The rejection email has no decision note.
- [ ] Requesting police clearance emails applicants and existing tutors.
- [ ] Requesting information emails the message with a reference in the subject and reply-to `info@`. The request shows on `/teach` or the tutor portal until resolved.
- [ ] Only active `admin`-role users get admin emails: new tutor application, learner application ready for review (once per enrolment), police clearance received, proof of payment to check.
- [ ] A rolled-back action queues no email. Re-running any job or function sends no duplicate.
- [ ] In UAT, nothing reaches Resend. Every email appears as `logged` with a readable preview.
- [ ] A hard bounce marks the row `bounced` and suppresses the address. Clearing the suppression and pressing **Resend** delivers.
- [ ] With the daily cap reached, extra emails wait until after UTC midnight and then send. The log page shows the warning.
- [ ] Parents can download the same invoice PDF from `/parent/billing`; admins from the billing page.
- [ ] Synthetic learner addresses (`*@id.skolopalsedu.co.za`) are never emailed (`skipped`).

---

## 14. Open items for the business

| # | Item | Needed by |
| :--- | :--- | :--- |
| O1 | Centre address, phone and trading name for `centre_details` | Phase C |
| O2 | Confirm `info@skolopalsedu.co.za` exists and who monitors it | Phase F |
| O3 | Upgrade to Resend Pro once the family count approaches ~60, or sooner if the cap warning appears | Ongoing |
| O4 | Typical review turnaround to quote in the "application received" email (e.g. "within 3 working days") | Phase B |
| ~~O5~~ | ~~Synthetic learner domain~~: resolved 2026-12-03, learner logins use `id.skolopalsedu.co.za` (null MX); the learner app is `learners.skolopalsedu.co.za` | — |
