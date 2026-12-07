-- Student IDs and learner logins (SPEC-2026-11-enrolment-payments-ux §6, Phase F).
--
-- Every registered learner gets a Student ID (SK26-0042). A learner signs in
-- on the learner app with it. Supabase Auth needs an email, so the API creates
-- the learner's auth user with a synthetic, never-mailed address
-- (sk26-0042@id.skolopalsedu.co.za) and tells this database which learner it
-- belongs to through app_metadata, which only the service role can set.
-- handle_new_user then makes that account a learner, not a parent, and links
-- it to the learner in the same transaction: there is no unlinked state to
-- retry.

-- 1. The number ---------------------------------------------------------------
alter table public.learners
  add column student_number text unique
    check (student_number ~ '^SK[0-9]{2}-[0-9]{4}$');

comment on column public.learners.student_number is
  'SK + 2-digit year of registration + 4-digit sequence, e.g. SK26-0042. Issued when the learner '
  'first becomes active, never changed, reused or reissued.';

create table public.student_number_sequences (
  year        smallint primary key check (year between 2020 and 2100),
  last_number integer not null default 0 check (last_number >= 0 and last_number < 10000)
);

alter table public.student_number_sequences enable row level security;

-- Allocates the next number under a row lock, like next_invoice_number.
create or replace function private.next_student_number(p_on date)
returns text language plpgsql security definer set search_path = ''
as $fn$
declare
  v_year smallint := extract(year from p_on)::smallint;
  v_next integer;
begin
  insert into public.student_number_sequences (year, last_number)
  values (v_year, 1)
  on conflict (year) do update
    set last_number = public.student_number_sequences.last_number + 1
  returning last_number into v_next;

  return format('SK%s-%s', lpad((v_year % 100)::text, 2, '0'), lpad(v_next::text, 4, '0'));
end;
$fn$;

revoke execute on function private.next_student_number(date) from public, anon, authenticated;

-- 2. Issue on registration ------------------------------------------------------
-- "Successfully registered" = the enrolment activated, which only happens once
-- the registration invoice is paid and verified (activate_enrolment_core sets
-- learners.status = 'active'). A trigger rather than a line in
-- verify_payment_submission, so the admin's activation retry is covered too.
-- Only inside the database's own functions: a guardian can write their
-- child's status over REST, and that must not mint a Student ID. Security
-- invoker on purpose, so current_user is the caller's role.
create or replace function private.issue_student_number()
returns trigger language plpgsql set search_path = ''
as $fn$
begin
  if new.student_number is null and new.status in ('active', 'paused')
     and current_user not in ('authenticated', 'anon') then
    new.student_number := private.next_student_number(current_date);
  end if;
  return new;
end;
$fn$;

create trigger learners_issue_student_number
  before insert or update of status on public.learners
  for each row execute function private.issue_student_number();

-- 3. Guard the login columns -------------------------------------------------------
-- Guardians may update their child's row through the REST API ("learners:
-- guardian or admin write"), which used to include profile_id. profile_id now
-- decides who can sign in as the learner, so both columns change only inside
-- this database's own functions (security definer: current_user is the owner),
-- never directly as a signed-in user.
create or replace function private.guard_learner_login_columns()
returns trigger language plpgsql set search_path = ''
as $fn$
begin
  if current_user in ('authenticated', 'anon')
     and (new.profile_id is distinct from old.profile_id
          or new.student_number is distinct from old.student_number) then
    raise exception 'A learner''s Student ID and login cannot be changed here' using errcode = '42501';
  end if;
  if old.student_number is not null and new.student_number is distinct from old.student_number then
    raise exception 'A Student ID is never changed' using errcode = 'P0001';
  end if;
  return new;
end;
$fn$;

create trigger learners_guard_login_columns
  before update of profile_id, student_number on public.learners
  for each row execute function private.guard_learner_login_columns();

-- 4. Backfill: learners already registered ---------------------------------------
-- In the order they joined, numbered in the year they joined.
do $$
declare r record;
begin
  for r in
    select id, joined_on from public.learners
     where student_number is null and status in ('active', 'paused')
     order by joined_on, created_at, id
  loop
    update public.learners set student_number = private.next_student_number(r.joined_on) where id = r.id;
  end loop;
end
$$;

-- 5. New auth users: learner or parent -------------------------------------------
-- Same as 20261113000002 for everyone else. A user created by the API with
-- app_metadata.learner_id becomes that learner's login instead: role learner,
-- no guardian record, learners.profile_id set. Refused (and so the auth user
-- is not created) unless the learner has a Student ID and no login yet.
create or replace function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_first_name text;
  v_last_name  text;
  v_full_name  text;
  v_learner_id uuid := nullif(new.raw_app_meta_data ->> 'learner_id', '')::uuid;
  v_learner    public.learners;
begin
  if v_learner_id is not null then
    select * into v_learner from public.learners where id = v_learner_id for update;
    if v_learner.id is null or v_learner.student_number is null then
      raise exception 'This learner has no Student ID yet' using errcode = 'P0001';
    end if;
    if v_learner.profile_id is not null then
      raise exception 'This learner already has a login' using errcode = 'P0001';
    end if;

    v_full_name := v_learner.full_name;
    v_first_name := split_part(v_full_name, ' ', 1);
    v_last_name := ltrim(substring(v_full_name from length(v_first_name) + 1));

    insert into public.profiles (id, first_name, last_name, full_name, phone)
    values (new.id, v_first_name, v_last_name, v_full_name, null);
    insert into public.user_roles (user_id, role) values (new.id, 'learner');
    update public.learners set profile_id = new.id where id = v_learner_id;
    return new;
  end if;

  v_first_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''), '');
  v_last_name  := coalesce(nullif(trim(new.raw_user_meta_data ->> 'last_name'), ''), '');
  v_full_name  := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(v_first_name || ' ' || v_last_name), ''),
    split_part(new.email, '@', 1)
  );

  if v_first_name = '' and v_last_name = '' and v_full_name <> '' then
    if position(' ' in v_full_name) > 0 then
      v_first_name := split_part(v_full_name, ' ', 1);
      v_last_name  := ltrim(substring(v_full_name from position(' ' in v_full_name) + 1));
    else
      v_first_name := v_full_name;
    end if;
  end if;

  insert into public.profiles (id, first_name, last_name, full_name, phone)
  values (
    new.id,
    v_first_name,
    v_last_name,
    v_full_name,
    new.raw_user_meta_data ->> 'phone'
  );
  insert into public.user_roles (user_id, role) values (new.id, 'parent');
  insert into public.guardians (profile_id) values (new.id);
  return new;
end;
$fn$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

-- 6. Login details for the parent portal and the API --------------------------------
-- The learner's guardians and admins only; anyone else gets "not found", so
-- ids can't be probed. Reads auth.users, which no client can, hence private
-- and refused over REST. loginEnabledByDefault is D10: Grade 4 and up.
create or replace function private.learner_login(p_learner_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
declare
  v_learner public.learners;
  v_user    auth.users;
  v_sort    smallint;
begin
  perform private.assert_not_rest();
  select * into v_learner from public.learners where id = p_learner_id;
  if v_learner.id is null
     or not (private.is_guardian_of(p_learner_id) or private.is_admin()) then
    raise exception 'Learner not found' using errcode = 'P0002';
  end if;

  select sort_order into v_sort from public.grades where code = v_learner.grade_code;
  if v_learner.profile_id is not null then
    select * into v_user from auth.users where id = v_learner.profile_id;
  end if;

  return jsonb_build_object(
    'learnerId', v_learner.id,
    'fullName', v_learner.full_name,
    'studentNumber', v_learner.student_number,
    'profileId', v_learner.profile_id,
    'loginEnabledByDefault', coalesce(v_sort, 0) >= 4,
    'status', case
                when v_learner.profile_id is null then 'none'
                when v_user.banned_until is not null and v_user.banned_until > now() then 'disabled'
                else 'active' end,
    'lastSignInAt', v_user.last_sign_in_at
  );
end;
$fn$;

revoke execute on function private.learner_login(uuid) from public, anon;
grant execute on function private.learner_login(uuid) to authenticated;
