#!/usr/bin/env bash
# Email outbox (SPEC-2026-12-email-notifications.md, 20261214000001_email_outbox.sql):
# acceptance, invoice and new-tutor-application emails are queued once, to the
# right people, at commit; the offer invoice is not emailed twice; admin emails
# skip superadmins and banned admins; learner password help is quiet about
# unknown IDs and sends once a day. Rolls back.
#
# Constraints stay DEFERRED here (unlike the other tests): the enrolment and
# invoice triggers run at commit, and `set constraints all immediate` is what
# fires them mid-test.
set -euo pipefail
DB="${DATABASE_URL:?DATABASE_URL not set}"

psql "$DB" -v ON_ERROR_STOP=1 -q <<'SQL'
begin;

\set admin '''{"sub":"dddddddd-0000-0000-0000-000000000004","role":"authenticated"}'''

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001','mum@test','{"full_name":"Thandi Mokoena"}'),
  ('bbbbbbbb-0000-0000-0000-000000000002','dad@test','{"full_name":"Sizwe Mokoena"}'),
  ('cccccccc-0000-0000-0000-000000000003','applicant@test','{"full_name":"Zanele Mthembu"}'),
  ('dddddddd-0000-0000-0000-000000000004','admin@test','{"full_name":"Winnie Thobela"}'),
  ('eeeeeeee-0000-0000-0000-000000000005','super@test','{"full_name":"Super Admin"}'),
  ('ffffffff-0000-0000-0000-000000000006','banned@test','{"full_name":"Former Admin"}');
update auth.users set banned_until = now() + interval '100 years' where id = 'ffffffff-0000-0000-0000-000000000006';
insert into public.user_roles values
  ('dddddddd-0000-0000-0000-000000000004','admin'),
  ('eeeeeeee-0000-0000-0000-000000000005','superadmin'),
  ('ffffffff-0000-0000-0000-000000000006','admin');

insert into public.learners (id, full_name, date_of_birth, grade_code)
values ('11111111-0000-0000-0000-000000000001', 'Thabo Mokoena', '2013-04-02', 'grade_7');
insert into public.learner_guardians (learner_id, guardian_id, relationship, is_billing_contact) values
  ('11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','mother', true),
  ('11111111-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','father', false);
-- The aptitude test and report card are test-applications.sh's business, not this file's.
alter table public.enrolments disable trigger enrolments_require_aptitude;
insert into public.enrolments (id, learner_id, package_code)
values ('22222222-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','group_1');

select set_config('request.jwt.claims', :admin, true) \g /dev/null
select public.set_payment_settings('0821234567', 'Skolopals Tutoring Centre', 'FNB') \g /dev/null

\echo ''
\echo '=== application accepted (P2) ==='
select private.accept_enrolment_on('22222222-0000-0000-0000-000000000001', current_date) \g /dev/null
do $$ begin
  perform dev.assert((select count(*) from public.email_outbox) = 0, 'nothing is queued before commit');
end $$;
set constraints all immediate;
set constraints all deferred;
do $$
declare v_row public.email_outbox;
begin
  perform dev.assert((select count(*) from public.email_outbox where template = 'enrolment_accepted') = 2,
    'both guardians get the acceptance email');
  select * into v_row from public.email_outbox
   where template = 'enrolment_accepted' and recipient_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  perform dev.assert(v_row.payload ->> 'learnerFirstName' = 'Thabo', 'it names the learner by first name');
  perform dev.assert((v_row.payload ->> 'amountDueCents')::int > 0, 'it carries the amount due');
  perform dev.assert((v_row.payload ->> 'payBy')::date = current_date + 7, 'pay by: 7 days after acceptance');
  perform dev.assert(v_row.payload -> 'payshap' ->> 'payshapId' = '0821234567', 'it carries the PayShap details');
  perform dev.assert(v_row.invoice_id = (select offer_invoice_id from public.enrolments where id = '22222222-0000-0000-0000-000000000001'),
    'it is linked to the offer invoice');
  perform dev.assert(v_row.priority = 1 and v_row.status = 'queued', 'queued at priority 1');
  perform dev.assert((select count(*) from public.email_outbox where template = 'invoice_issued') = 0,
    'the offer invoice is not emailed a second time');
end $$;

\echo ''
\echo '=== invoice issued (P6) ==='
do $$
declare v_account uuid; v_invoice uuid;
begin
  select id into v_account from public.billing_accounts where guardian_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  insert into public.invoices (billing_account_id, invoice_number, issued_on, due_on, status)
  values (v_account, 'TEST-0001', current_date, current_date + 7, 'issued') returning id into v_invoice;
  insert into public.invoice_lines (invoice_id, line_type, description, learner_id, unit_amount_cents)
  values (v_invoice, 'adjustment', 'Tuition', '11111111-0000-0000-0000-000000000001', 45000);
  -- A zero invoice is not emailed.
  insert into public.invoices (billing_account_id, invoice_number, issued_on, due_on, status)
  values (v_account, 'TEST-0002', current_date, current_date + 7, 'issued');
  -- Nor a draft.
  insert into public.invoices (billing_account_id, invoice_number, issued_on, due_on, status)
  values (v_account, 'TEST-0003', current_date, current_date + 7, 'draft');
end $$;
set constraints all immediate;
set constraints all deferred;
do $$
declare v_row public.email_outbox;
begin
  perform dev.assert((select count(*) from public.email_outbox where template = 'invoice_issued') = 1,
    'one invoice email: not for the zero invoice or the draft');
  select * into v_row from public.email_outbox where template = 'invoice_issued';
  perform dev.assert(v_row.recipient_id = 'aaaaaaaa-0000-0000-0000-000000000001', 'to the billing contact only');
  perform dev.assert(v_row.payload ->> 'invoiceNumber' = 'TEST-0001' and (v_row.payload ->> 'totalCents')::int = 45000,
    'with the number and the total of every line (rendered at commit)');
  perform dev.assert(v_row.payload ->> 'learners' = 'Thabo', 'and the learner');
end $$;
-- Issuing the draft emails it; a line added later does not re-send.
update public.invoices set status = 'issued' where invoice_number = 'TEST-0003';
insert into public.invoice_lines (invoice_id, line_type, description, learner_id, unit_amount_cents)
select id, 'adjustment', 'Tuition', '11111111-0000-0000-0000-000000000001', 10000 from public.invoices where invoice_number = 'TEST-0003';
insert into public.invoice_lines (invoice_id, line_type, description, learner_id, unit_amount_cents)
select id, 'adjustment', 'Correction', '11111111-0000-0000-0000-000000000001', 5000 from public.invoices where invoice_number = 'TEST-0001';
set constraints all immediate;
set constraints all deferred;
do $$ begin
  perform dev.assert((select count(*) from public.email_outbox where template = 'invoice_issued') = 2,
    'a draft emailed once issued; a line added to an issued invoice does not re-send');
end $$;

\echo ''
\echo '=== new tutor application (A1) ==='
insert into public.tutor_recruitment_rounds (id, opened_by) values
  ('33333333-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000004');
insert into public.tutor_applications
  (id, round_id, applicant_id, first_name, last_name, phone, whatsapp_number, address_line_1, city, province,
   police_clearance_required, popia_consent_at)
values ('44444444-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001',
        'cccccccc-0000-0000-0000-000000000003', 'Zanele', 'Mthembu', '+27721234567', '+27721234567', '12 Mampe St',
        'Brits', 'North West', true, now());
do $$ begin
  perform dev.assert((select array_agg(recipient_id) from public.email_outbox where template = 'admin_new_tutor_application')
                     = array['dddddddd-0000-0000-0000-000000000004'::uuid],
    'only the active admin: not the superadmin, not the banned admin');
  perform dev.assert((select payload ->> 'applicantName' from public.email_outbox where template = 'admin_new_tutor_application')
                     = 'Zanele Mthembu', 'it names the applicant');
end $$;

\echo ''
\echo '=== learner password help ==='
update public.learners set student_number = 'SK26-0042', profile_id = 'cccccccc-0000-0000-0000-000000000003'
 where id = '11111111-0000-0000-0000-000000000001';
set local role anon;
select private.request_learner_password_help('SK99-9999') \g /dev/null
select private.request_learner_password_help('sk26-0042') \g /dev/null
select private.request_learner_password_help('SK26-0042') \g /dev/null
reset role;
do $$ begin
  perform dev.assert((select count(*) from public.email_outbox where template = 'learner_password_help') = 2,
    'both guardians are emailed once, however often the learner asks; an unknown ID sends nothing');
  perform dev.assert((select count(*) from public.notifications where title = 'Thabo needs a new password') = 1,
    'and told in-app once');
end $$;

\echo ''
\echo '=== access ==='
set local role authenticated;
select set_config('request.jwt.claims', :admin, true) \g /dev/null
do $$ begin
  begin
    perform count(*) from public.email_outbox;
    raise exception 'FAILED: authenticated read the outbox';
  exception when insufficient_privilege then
    raise notice '  PASS  rejected: reading the outbox as a signed-in user, even an admin';
  end;
  begin
    perform private.enqueue_email(array['dddddddd-0000-0000-0000-000000000004'::uuid], 'x', '{}', 'x');
    raise exception 'FAILED: authenticated queued an email';
  exception when insufficient_privilege then
    raise notice '  PASS  rejected: queueing an email directly';
  end;
end $$;
reset role;

\echo ''
\echo '=== idempotency ==='
do $$ begin
  perform private.enqueue_email(array['aaaaaaaa-0000-0000-0000-000000000001'::uuid], 'invoice_issued', '{}',
    format('invoice_issued:%s', (select id from public.invoices where invoice_number = 'TEST-0001')));
  perform dev.assert((select count(*) from public.email_outbox where template = 'invoice_issued') = 2,
    'the same key never queues twice');
end $$;

rollback;
SQL
