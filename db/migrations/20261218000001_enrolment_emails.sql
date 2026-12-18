-- Emails for a new learner application (docs/SPEC-2026-12-email-notifications.md):
--   enrolment_received               parents  an application is submitted (P1)
--   admin_learner_application_ready  admins   an application is ready for review (A2)
--   aptitude_retake                  parents  an admin asked for the aptitude test again
--
-- Also fixes "Let them take the test again" on a finished test: the attempt
-- kept its completed_at and final_band when set aside, which the original
-- checks only allowed on a completed attempt.
--
-- Queued by deferred constraint triggers, like 20261214000001_email_outbox: they
-- run at commit, once submit_enrolment has linked the guardian and recorded the
-- report card. The parent's in-app update for P1 already exists (the portal
-- derives it from the application's stage); A2 adds an in-app notification.

-- P1: application received -------------------------------------------------------
create or replace function private.email_enrolment_received()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_progress public.v_enrolment_progress;
  v_learner  text;
begin
  select * into v_progress from public.v_enrolment_progress where enrolment_id = new.id;
  if v_progress.status is distinct from 'pending' then
    return null;
  end if;
  select full_name into v_learner from public.learners where id = new.learner_id;

  perform private.enqueue_email(
    private.guardian_ids(new.learner_id),
    'enrolment_received',
    jsonb_build_object(
      'enrolmentId', new.id,
      'learnerFirstName', split_part(v_learner, ' ', 1),
      -- details | assessment | review: what the parent still has to do.
      'stage', v_progress.stage),
    format('enrolment_received:%s', new.id),
    null,
    3::smallint);
  return null;
end;
$fn$;

create constraint trigger enrolments_email_received
  after insert on public.enrolments
  deferrable initially deferred
  for each row
  when (new.status = 'pending')
  execute function private.email_enrolment_received();

-- A2: application ready for review -----------------------------------------------
-- An application is ready once it has a current report card and a completed
-- aptitude test (v_enrolment_progress.stage = 'review'). Announced once per test
-- attempt: again after a retake, but not when the report card is replaced.
create or replace function private.maybe_announce_ready_for_review(p_enrolment_id uuid)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
  v_enrolment public.enrolments;
  v_learner   text;
  v_grade     text;
  v_package   text;
  v_attempt   uuid;
begin
  select id into v_attempt from public.aptitude_attempts
   where enrolment_id = p_enrolment_id and status = 'completed';
  if not exists (select 1 from public.v_enrolment_progress
                  where enrolment_id = p_enrolment_id and stage = 'review')
     or exists (select 1 from public.email_outbox
                 where template = 'admin_learner_application_ready'
                   and payload ->> 'attemptId' = v_attempt::text) then
    return;
  end if;

  select * into v_enrolment from public.enrolments where id = p_enrolment_id;
  select l.full_name, g.name into v_learner, v_grade
    from public.learners l left join public.grades g on g.code = l.grade_code
   where l.id = v_enrolment.learner_id;
  select name into v_package from public.packages where code = v_enrolment.package_code;

  perform private.notify(private.admin_ids(), 'Application ready for review',
    format('%s''s report card and aptitude test are in. Open Enrolments to review the application.', v_learner));

  perform private.enqueue_email(
    private.admin_role_ids(),
    'admin_learner_application_ready',
    jsonb_build_object(
      'enrolmentId', p_enrolment_id,
      'attemptId', v_attempt,
      'learnerName', v_learner,
      'grade', coalesce(v_grade, ''),
      'package', coalesce(v_package, '')),
    format('learner_ready:%s', v_attempt),
    null,
    7::smallint);
end;
$fn$;

-- The aptitude test is finished (private.aptitude_complete).
create or replace function private.email_ready_after_aptitude()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  if new.enrolment_id is not null then
    perform private.maybe_announce_ready_for_review(new.enrolment_id);
  end if;
  return null;
end;
$fn$;

create constraint trigger aptitude_attempts_email_ready
  after insert or update of status on public.aptitude_attempts
  deferrable initially deferred
  for each row
  when (new.status = 'completed')
  execute function private.email_ready_after_aptitude();

-- A report card arrives after the test (private.replace_report_card on an
-- application that had none).
create or replace function private.email_ready_after_report_card()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare v_id uuid;
begin
  for v_id in select id from public.enrolments where learner_id = new.learner_id and status = 'pending' loop
    perform private.maybe_announce_ready_for_review(v_id);
  end loop;
  return null;
end;
$fn$;

create constraint trigger learner_documents_email_ready
  after insert on public.learner_documents
  deferrable initially deferred
  for each row
  when (new.doc_type = 'report_card')
  execute function private.email_ready_after_report_card();

-- Retake ---------------------------------------------------------------------------
-- private.aptitude_retake sets the attempt aside; a finished one keeps its result
-- for the record. Only the live attempt is constrained now.
alter table public.aptitude_attempts
  drop constraint aptitude_attempts_check,
  drop constraint aptitude_attempts_check1,
  add constraint aptitude_attempts_completed_at_check
    check (case status when 'completed' then completed_at is not null
                       when 'in_progress' then completed_at is null else true end),
  add constraint aptitude_attempts_final_band_set_check
    check (case status when 'completed' then final_band is not null
                       when 'in_progress' then final_band is null else true end);

-- The parents are asked to have the learner take the test again. Their portal
-- update already follows from the stage (back to 'assessment').
create or replace function private.email_aptitude_retake()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare v_learner text;
begin
  if (select status from public.enrolments where id = new.enrolment_id) is distinct from 'pending' then
    return null;
  end if;
  select full_name into v_learner from public.learners where id = new.learner_id;
  perform private.enqueue_email(
    private.guardian_ids(new.learner_id),
    'aptitude_retake',
    jsonb_build_object(
      'enrolmentId', new.enrolment_id,
      'learnerFirstName', split_part(v_learner, ' ', 1)),
    format('aptitude_retake:%s', new.id),
    null,
    3::smallint);
  return null;
end;
$fn$;

create constraint trigger aptitude_attempts_email_retake
  after update of status on public.aptitude_attempts
  deferrable initially deferred
  for each row
  when (new.status = 'abandoned' and old.status <> 'abandoned' and new.enrolment_id is not null)
  execute function private.email_aptitude_retake();

-- Grants -------------------------------------------------------------------------
revoke all on function
  private.email_enrolment_received(),
  private.maybe_announce_ready_for_review(uuid),
  private.email_ready_after_aptitude(),
  private.email_ready_after_report_card(),
  private.email_aptitude_retake()
from public, anon, authenticated;
