#!/usr/bin/env bash
# Student IDs and learner logins (20261203000001_student_ids.sql): a number on
# registration, the login columns guarded from guardians, and a learner auth
# user linked by handle_new_user. Rolls back.
set -euo pipefail
DB="${DATABASE_URL:?DATABASE_URL not set}"

psql "$DB" -v ON_ERROR_STOP=1 -q <<'SQL'
begin;
set constraints all immediate;

-- Two families. The year is whatever today's is, as on the live system.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001','parent@test','{"full_name":"Thandi Mokoena"}'),
  ('aaaaaaaa-0000-0000-0000-000000000002','other@test','{"full_name":"Sipho Ndlovu"}'),
  ('dddddddd-0000-0000-0000-000000000004','admin@test','{"full_name":"Winnie Thobela"}');
insert into public.user_roles values ('dddddddd-0000-0000-0000-000000000004','admin');

insert into public.learners (id, full_name, date_of_birth, grade_code) values
  ('11111111-0000-0000-0000-000000000001','Thabo Mokoena','2013-04-02','grade_7'),
  ('11111111-0000-0000-0000-000000000002','Lindi Mokoena','2019-06-10','grade_1'),
  ('11111111-0000-0000-0000-000000000003','Ayanda Ndlovu','2014-01-15','grade_6');
insert into public.learner_guardians (learner_id, guardian_id, relationship, is_billing_contact) values
  ('11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','mother',true),
  ('11111111-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','mother',true),
  ('11111111-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-000000000002','father',true);

select format('SK%s-', to_char(current_date, 'YY')) as prefix \gset

\echo ''
\echo '=== Issue on registration ==='
do $$ begin
  perform dev.assert((select student_number from public.learners where id='11111111-0000-0000-0000-000000000001') is null,
    'a prospective learner has no Student ID');
end $$;

-- What activate_enrolment_core does (as the function owner).
update public.learners set status = 'active' where id = '11111111-0000-0000-0000-000000000001';
update public.learners set status = 'active' where id = '11111111-0000-0000-0000-000000000003';

do $$
declare v_a text; v_b text;
begin
  select student_number into v_a from public.learners where id='11111111-0000-0000-0000-000000000001';
  select student_number into v_b from public.learners where id='11111111-0000-0000-0000-000000000003';
  perform dev.assert(v_a ~ '^SK[0-9]{2}-[0-9]{4}$', format('activation issues a Student ID (%s)', v_a));
  perform dev.assert(left(v_a, 5) = format('SK%s-', to_char(current_date, 'YY')), 'numbered in this year');
  perform dev.assert(right(v_b, 4)::int = right(v_a, 4)::int + 1, 'the next learner gets the next number');
end $$;

update public.learners set status = 'paused' where id = '11111111-0000-0000-0000-000000000001';
update public.learners set status = 'active' where id = '11111111-0000-0000-0000-000000000001';
do $$ begin
  perform dev.assert((select count(distinct student_number) from public.learners where student_number is not null) = 2,
    'pausing and reactivating keeps the same number');
end $$;

\echo ''
\echo '=== Guardians cannot mint or change login columns ==='
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}',true);

-- The guardian write policy lets a parent set status; that must not issue a number.
update public.learners set status = 'active' where id = '11111111-0000-0000-0000-000000000002';
do $$ begin
  perform dev.assert((select student_number from public.learners where id='11111111-0000-0000-0000-000000000002') is null,
    'a guardian setting status does not issue a Student ID');
end $$;

do $$ begin
  begin
    update public.learners set student_number = 'SK26-9999' where id = '11111111-0000-0000-0000-000000000001';
    perform dev.assert(false, 'a guardian cannot change a Student ID');
  exception when insufficient_privilege then
    perform dev.assert(true, 'rejected: a guardian changing a Student ID');
  end;
  begin
    update public.learners set profile_id = 'aaaaaaaa-0000-0000-0000-000000000002' where id = '11111111-0000-0000-0000-000000000001';
    perform dev.assert(false, 'a guardian cannot point a learner at an account');
  exception when insufficient_privilege then
    perform dev.assert(true, 'rejected: a guardian setting profile_id');
  end;
  -- Ordinary edits still work.
  update public.learners set school_name = 'Damonsville Primary' where id = '11111111-0000-0000-0000-000000000001';
  perform dev.assert(found, 'a guardian can still edit other details');
end $$;

\echo ''
\echo '=== Login details ==='
do $$
declare v jsonb;
begin
  v := private.learner_login('11111111-0000-0000-0000-000000000001');
  perform dev.assert(v ->> 'status' = 'none', 'no login yet');
  perform dev.assert((v ->> 'loginEnabledByDefault')::boolean, 'Grade 7: login on by default');
  v := private.learner_login('11111111-0000-0000-0000-000000000002');
  perform dev.assert(not (v ->> 'loginEnabledByDefault')::boolean, 'Grade 1: login off by default');
  begin
    perform private.learner_login('11111111-0000-0000-0000-000000000003');
    perform dev.assert(false, 'another family''s learner is hidden');
  exception when sqlstate 'P0002' then
    perform dev.assert(true, 'rejected: another family''s learner (not found)');
  end;
end $$;
reset role;

\echo ''
\echo '=== The learner auth user ==='
insert into auth.users (id, email, raw_app_meta_data) values
  ('bbbbbbbb-0000-0000-0000-000000000001',
   (select lower(student_number) from public.learners where id='11111111-0000-0000-0000-000000000001') || '@id.skolopalsedu.co.za',
   '{"learner_id":"11111111-0000-0000-0000-000000000001"}');

do $$ begin
  perform dev.assert((select profile_id from public.learners where id='11111111-0000-0000-0000-000000000001')
                     = 'bbbbbbbb-0000-0000-0000-000000000001', 'the account is linked to the learner');
  perform dev.assert(exists (select 1 from public.user_roles
                     where user_id='bbbbbbbb-0000-0000-0000-000000000001' and role='learner'), 'role learner');
  perform dev.assert(not exists (select 1 from public.user_roles
                     where user_id='bbbbbbbb-0000-0000-0000-000000000001' and role='parent'), 'not a parent');
  perform dev.assert(not exists (select 1 from public.guardians
                     where profile_id='bbbbbbbb-0000-0000-0000-000000000001'), 'no guardian record');
  perform dev.assert((select full_name from public.profiles where id='bbbbbbbb-0000-0000-0000-000000000001')
                     = 'Thabo Mokoena', 'profile named after the learner');
  perform dev.assert((select first_name from public.profiles where id='bbbbbbbb-0000-0000-0000-000000000001')
                     = 'Thabo', 'first name split');
end $$;

do $$ begin
  begin
    insert into auth.users (id, email, raw_app_meta_data) values
      ('bbbbbbbb-0000-0000-0000-000000000002','second@id.skolopalsedu.co.za',
       '{"learner_id":"11111111-0000-0000-0000-000000000001"}');
    perform dev.assert(false, 'a learner gets one login');
  exception when sqlstate 'P0001' then
    perform dev.assert(true, 'rejected: a second login for the same learner');
  end;
  begin
    insert into auth.users (id, email, raw_app_meta_data) values
      ('bbbbbbbb-0000-0000-0000-000000000003','nonumber@id.skolopalsedu.co.za',
       '{"learner_id":"11111111-0000-0000-0000-000000000002"}');
    perform dev.assert(false, 'no login before a Student ID');
  exception when sqlstate 'P0001' then
    perform dev.assert(true, 'rejected: a login for a learner with no Student ID');
  end;
end $$;

-- A sign-up that puts learner_id in user metadata (which anyone can set) is an ordinary parent.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000009','sneaky@test','{"full_name":"Sneaky","learner_id":"11111111-0000-0000-0000-000000000003"}');
do $$ begin
  perform dev.assert(exists (select 1 from public.user_roles
                     where user_id='aaaaaaaa-0000-0000-0000-000000000009' and role='parent'), 'user metadata is ignored: parent');
  perform dev.assert((select profile_id from public.learners where id='11111111-0000-0000-0000-000000000003') is null,
                     'user metadata does not link a learner');
end $$;

\echo ''
\echo '=== The learner sees themself ==='
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"bbbbbbbb-0000-0000-0000-000000000001","role":"authenticated"}',true);
do $$ begin
  perform dev.assert((select count(*) from public.learners) = 1, 'a learner reads only their own learner row');
  perform dev.assert((select full_name from public.learners) = 'Thabo Mokoena', 'and it is them');
end $$;
reset role;

select set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  perform dev.assert(private.learner_login('11111111-0000-0000-0000-000000000001') ->> 'status' = 'active',
    'the parent now sees an active login');
end $$;
reset role;

update auth.users set banned_until = now() + interval '100 years' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  perform dev.assert(private.learner_login('11111111-0000-0000-0000-000000000001') ->> 'status' = 'disabled',
    'a banned login shows as disabled');
end $$;
reset role;

\echo ''
\echo 'All Student ID checks passed'
rollback;
SQL
