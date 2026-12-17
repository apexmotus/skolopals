-- Email notifications, phase A plus the first three emails
-- (docs/SPEC-2026-12-email-notifications.md).
--
-- A database outbox: the transaction that does the business change also queues
-- the email, so a rolled-back action never emails and a committed one is never
-- lost. The API's dispatcher (/api/v1/internal/jobs/email-dispatch) renders and
-- sends (or, with EMAIL_MODE=log, only records) the queued rows.
--
-- Emails in this migration:
--   enrolment_accepted           parents     an application is accepted (P2)
--   invoice_issued               parents     every other issued invoice (P6)
--   admin_new_tutor_application  admins      a tutor application is submitted (A1)
--   learner_password_help        parents     a learner asked for a new password on apps/learner
--
-- They are queued by triggers, not by editing the stored procedures, so every
-- path that accepts an application, issues an invoice or submits a tutor
-- application is covered. The enrolment and invoice triggers are deferred
-- constraint triggers: they run at commit, once the invoice lines and the
-- offer-invoice link exist.
--
-- Not yet: invoice PDFs, the Resend webhook and suppressions, the admin email
-- log page (spec phases C and E).

-- Outbox ---------------------------------------------------------------------
create table public.email_outbox (
  id                  uuid primary key default gen_random_uuid(),
  template            text not null,
  recipient_id        uuid references public.profiles (id) on delete set null,
  to_email            text,                -- resolved at send time; the address actually used
  payload             jsonb not null default '{}',   -- structured data for the template
  invoice_id          uuid references public.invoices (id) on delete set null,
  idempotency_key     text not null unique,
  priority            smallint not null default 5,   -- lower sends first
  status              text not null default 'queued' check (status in
                        ('queued', 'sending', 'sent', 'logged', 'delivered', 'bounced',
                         'complained', 'failed', 'skipped', 'suppressed')),
  attempts            smallint not null default 0,
  next_attempt_at     timestamptz not null default now(),
  locked_until        timestamptz,
  last_error          text,
  provider_message_id text unique,
  subject             text,
  html                text,
  created_at          timestamptz not null default now(),
  sent_at             timestamptz,
  status_changed_at   timestamptz not null default now()
);

create index on public.email_outbox (next_attempt_at, priority) where status in ('queued', 'sending');
create index on public.email_outbox (recipient_id, created_at desc);
create index on public.email_outbox (created_at desc);

comment on table public.email_outbox is
  'Emails queued by private.enqueue_email and sent by the API dispatcher. '
  'Read only by the API as service_role; no policies for anon or authenticated.';

alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
grant select, insert, update on public.email_outbox to service_role;
-- service_role bypasses RLS on Supabase; the policy says so explicitly where it doesn't.
create policy email_outbox_service on public.email_outbox for all to service_role using (true) with check (true);

-- One dispatcher at a time (Resend's rate limit; spec §7.1).
create table public.email_dispatch_lease (
  id           smallint primary key default 1 check (id = 1),
  locked_until timestamptz
);
insert into public.email_dispatch_lease (id) values (1);
alter table public.email_dispatch_lease enable row level security;
revoke all on public.email_dispatch_lease from anon, authenticated;
grant select, update on public.email_dispatch_lease to service_role;
create policy email_dispatch_lease_service on public.email_dispatch_lease for all to service_role using (true) with check (true);

-- Recipients -------------------------------------------------------------------
-- Admin emails go to active users with the `admin` role only (spec §1). The
-- existing private.admin_ids(), which includes superadmins, stays for in-app.
create or replace function private.admin_role_ids()
returns uuid[] language sql stable security definer set search_path = ''
as $fn$
  select coalesce(array_agg(distinct r.user_id), '{}')
    from public.user_roles r
    join auth.users u on u.id = r.user_id
   where r.role::text = 'admin'
     and (u.banned_until is null or u.banned_until <= now())
$fn$;

-- Dispatch ping ------------------------------------------------------------------
-- Calls the API dispatcher through pg_net. pg_net queues the request inside the
-- transaction and sends it only after COMMIT, so a rollback cancels it too. The
-- URL and secret live in this database's Vault (docs/DEPLOY.md), never in a
-- migration. Without pg_net or the secrets (a local database) it does nothing,
-- and the rows wait for the sweep or a manual run.
create or replace function private.ping_email_dispatch()
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
  v_url    text;
  v_secret text;
begin
  if to_regprocedure('net.http_get(text,jsonb,jsonb,integer)') is null
     or to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;
  execute $q$select
      (select decrypted_secret from vault.decrypted_secrets where name = 'email_dispatch_url'),
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')$q$
    into v_url, v_secret;
  if v_url is null or v_secret is null then
    return;
  end if;
  execute 'select net.http_get(url => $1, headers => $2, timeout_milliseconds => 10000)'
    using v_url, jsonb_build_object('Authorization', 'Bearer ' || v_secret);
end;
$fn$;

-- For the 2-minute sweep: pings only when something is due, so an idle system
-- makes no HTTP calls. Also picks up rows a crashed run left in 'sending'.
create or replace function private.ping_email_dispatch_if_due()
returns void language plpgsql security definer set search_path = ''
as $fn$
begin
  if exists (select 1 from public.email_outbox
              where (status = 'queued' and next_attempt_at <= now())
                 or (status = 'sending' and locked_until < now())) then
    perform private.ping_email_dispatch();
  end if;
end;
$fn$;

-- Enqueue ------------------------------------------------------------------------
-- One row per distinct recipient; the recipient id is appended to p_key, and a
-- repeated call never queues twice. One dispatch ping per transaction however
-- many emails it queues (a monthly invoice run is one ping).
create or replace function private.enqueue_email(
  p_recipients uuid[],
  p_template   text,
  p_payload    jsonb,
  p_key        text,
  p_invoice_id uuid default null,
  p_priority   smallint default 5
)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare v_count integer;
begin
  if coalesce(array_length(p_recipients, 1), 0) = 0 then return; end if;

  insert into public.email_outbox (template, recipient_id, payload, idempotency_key, invoice_id, priority)
  select p_template, r, coalesce(p_payload, '{}'), p_key || ':' || r, p_invoice_id, p_priority
    from (select distinct unnest(p_recipients) as r) x
   where r is not null
  on conflict (idempotency_key) do nothing;
  get diagnostics v_count = row_count;

  if v_count > 0 and coalesce(current_setting('skolopals.email_ping', true), '') <> 'on' then
    perform set_config('skolopals.email_ping', 'on', true);
    perform private.ping_email_dispatch();
  end if;
end;
$fn$;

-- What a parent needs to pay: the PayShap details in effect on a date.
create or replace function private.payshap_details(p_on date)
returns jsonb language sql stable security definer set search_path = ''
as $fn$
  select jsonb_build_object('payshapId', s.payshap_id, 'accountName', s.account_name,
                            'bankName', s.bank_name, 'instructions', s.instructions)
    from public.payment_settings s
   where s.effective_from <= p_on and (s.effective_to is null or s.effective_to >= p_on)
   order by s.effective_from desc
   limit 1
$fn$;

-- P2: application accepted -----------------------------------------------------
-- Also fires when a lapsed offer is accepted again: accepted_at changes, so the
-- key does too. The offer invoice is not emailed separately (see below).
create or replace function private.email_enrolment_accepted()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_enrolment public.enrolments;
  v_invoice   public.v_invoice_status;
  v_learner   text;
  v_on        date;
begin
  -- At commit; act on the row as it ended up, not as it was at the update.
  select * into v_enrolment from public.enrolments where id = new.id;
  if v_enrolment.status is distinct from 'accepted' or v_enrolment.offer_invoice_id is null then
    return null;
  end if;

  select * into v_invoice from public.v_invoice_status where id = v_enrolment.offer_invoice_id;
  select full_name into v_learner from public.learners where id = v_enrolment.learner_id;
  v_on := (v_enrolment.accepted_at at time zone 'Africa/Johannesburg')::date;

  perform private.enqueue_email(
    private.guardian_ids(v_enrolment.learner_id),
    'enrolment_accepted',
    jsonb_build_object(
      'learnerFirstName', split_part(v_learner, ' ', 1),
      'invoiceNumber', v_invoice.invoice_number,
      'amountDueCents', v_invoice.balance_cents,
      'payBy', v_on + 7,
      'payshap', private.payshap_details(v_on)),
    format('enrolment_accepted:%s:%s', v_enrolment.id, extract(epoch from v_enrolment.accepted_at)::bigint),
    v_enrolment.offer_invoice_id,
    1::smallint);
  return null;
end;
$fn$;

create constraint trigger enrolments_email_accepted
  after update of status on public.enrolments
  deferrable initially deferred
  for each row
  when (new.status = 'accepted' and old.status is distinct from 'accepted')
  execute function private.email_enrolment_accepted();

-- P6: invoice issued -----------------------------------------------------------
-- Every issued invoice except an offer invoice (the acceptance email carries it)
-- and a zero one. Covers the monthly run, the next-month invoice after
-- activation, a stand-alone late-fee invoice and any future path. A line added
-- to an existing invoice does not re-send it.
create or replace function private.email_invoice_issued()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_invoice  public.v_invoice_status;
  v_inv      public.invoices;
  v_guardian uuid;
  v_learners text;
begin
  select * into v_inv from public.invoices where id = new.id;
  if v_inv.status is distinct from 'issued'
     or exists (select 1 from public.enrolments where offer_invoice_id = new.id) then
    return null;
  end if;
  select * into v_invoice from public.v_invoice_status where id = new.id;
  if coalesce(v_invoice.total_cents, 0) <= 0 then
    return null;
  end if;

  select guardian_id into v_guardian from public.billing_accounts where id = v_inv.billing_account_id;
  select string_agg(distinct split_part(l.full_name, ' ', 1), ', ')
    into v_learners
    from public.invoice_lines il join public.learners l on l.id = il.learner_id
   where il.invoice_id = new.id and il.voided_at is null;

  perform private.enqueue_email(
    array[v_guardian],
    'invoice_issued',
    jsonb_build_object(
      'invoiceNumber', v_inv.invoice_number,
      'issuedOn', v_inv.issued_on,
      'dueOn', v_inv.due_on,
      'periodStart', v_inv.period_start,
      'periodEnd', v_inv.period_end,
      'totalCents', v_invoice.total_cents,
      'balanceCents', v_invoice.balance_cents,
      'learners', coalesce(v_learners, ''),
      'payshap', private.payshap_details(v_inv.issued_on)),
    format('invoice_issued:%s', new.id),
    new.id,
    5::smallint);
  return null;
end;
$fn$;

create constraint trigger invoices_email_issued
  after insert or update of status on public.invoices
  deferrable initially deferred
  for each row
  when (new.status = 'issued')
  execute function private.email_invoice_issued();

-- A1: new tutor application ----------------------------------------------------
create or replace function private.email_new_tutor_application()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  perform private.enqueue_email(
    private.admin_role_ids(),
    'admin_new_tutor_application',
    jsonb_build_object(
      'applicationId', new.id,
      'applicantName', trim(new.first_name || ' ' || new.last_name),
      'city', new.city,
      'province', new.province),
    format('admin_new_tutor_application:%s', new.id),
    null,
    7::smallint);
  return null;
end;
$fn$;

create trigger tutor_applications_email_admins
  after insert on public.tutor_applications
  for each row
  when (new.status = 'submitted')
  execute function private.email_new_tutor_application();

-- Learner forgot password ------------------------------------------------------
-- A learner's login address is synthetic and never mailed, so apps/learner's
-- "Forgot password?" tells the learner's parents instead: in-app and by email,
-- with a link to the page where they set a new password. Called by the API as
-- anon. It says nothing about whether the Student ID exists, and sends at most
-- once per learner per day.
create or replace function private.request_learner_password_help(p_student_number text)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
  v_learner public.learners;
  v_first   text;
  v_key     text;
begin
  select * into v_learner from public.learners
   where student_number = upper(trim(p_student_number)) and profile_id is not null;
  if not found then
    return;
  end if;

  v_key := format('learner_password_help:%s:%s', v_learner.id, current_date);
  if exists (select 1 from public.email_outbox where idempotency_key like v_key || ':%') then
    return;
  end if;

  v_first := split_part(v_learner.full_name, ' ', 1);
  perform private.notify(
    private.guardian_ids(v_learner.id),
    format('%s needs a new password', v_first),
    format('%s asked for a new password on the learner site. Open %s''s page under Learners to set one.',
           v_first, v_first));
  perform private.enqueue_email(
    private.guardian_ids(v_learner.id),
    'learner_password_help',
    jsonb_build_object('learnerId', v_learner.id, 'learnerFirstName', v_first,
                       'studentNumber', v_learner.student_number),
    v_key,
    null,
    1::smallint);
end;
$fn$;

-- Dispatcher claim -----------------------------------------------------------------
-- Up to p_limit due rows, most urgent first, marked 'sending' for 2 minutes, with
-- the recipient's current address and name. A 'sending' row whose lock ran out
-- (a crashed run) is due again; Resend's idempotency key stops a double send.
-- The API calls it as service_role; the only path to recipients' addresses.
create or replace function private.claim_emails(p_limit integer)
returns table (
  id           uuid,
  template     text,
  payload      jsonb,
  invoice_id   uuid,
  attempts     smallint,
  recipient_id uuid,
  to_email     text,
  full_name    text
)
language sql security definer set search_path = ''
as $fn$
  with due as (
    select o.id
      from public.email_outbox o
     where (o.status = 'queued' and o.next_attempt_at <= now())
        or (o.status = 'sending' and o.locked_until < now())
     order by o.priority, o.created_at
     limit greatest(p_limit, 0)
       for update skip locked
  ), claimed as (
    update public.email_outbox o
       set status = 'sending', locked_until = now() + interval '2 minutes'
      from due
     where o.id = due.id
    returning o.id, o.template, o.payload, o.invoice_id, o.attempts, o.recipient_id, o.priority, o.created_at
  )
  select c.id, c.template, c.payload, c.invoice_id, c.attempts, c.recipient_id,
         lower(u.email::text), p.full_name
    from claimed c
    left join auth.users u on u.id = c.recipient_id
    left join public.profiles p on p.id = c.recipient_id
   order by c.priority, c.created_at
$fn$;

-- Grants -------------------------------------------------------------------------
revoke all on function
  private.claim_emails(integer),
  private.admin_role_ids(),
  private.ping_email_dispatch(),
  private.ping_email_dispatch_if_due(),
  private.enqueue_email(uuid[], text, jsonb, text, uuid, smallint),
  private.payshap_details(date),
  private.email_enrolment_accepted(),
  private.email_invoice_issued(),
  private.email_new_tutor_application(),
  private.request_learner_password_help(text)
from public, anon, authenticated;

grant execute on function private.request_learner_password_help(text) to anon;
grant execute on function private.claim_emails(integer) to service_role;

-- Sweep ----------------------------------------------------------------------------
-- Every 2 minutes: retries, held-back rows and missed pings. Same guard as
-- 20261125000011_late_pickup_schedule.sql; pg_net is created where available.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  else
    raise notice 'pg_net is not available here; run the email dispatcher by hand.';
  end if;

  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here; no email sweep.';
    return;
  end if;
  -- Only when missing: on Supabase, CREATE EXTENSION fires its pg_cron setup hook
  -- even for an installed extension, and that fails on the grants
  -- 20261125000011 made ("dependent privileges exist").
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    create extension pg_cron with schema pg_catalog;
  end if;
  perform cron.schedule(
    'skolopals-email-sweep',
    '*/2 * * * *',
    'select private.ping_email_dispatch_if_due()'
  );
end
$$;
