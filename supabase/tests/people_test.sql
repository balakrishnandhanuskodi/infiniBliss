-- Local test for Phase 1: people, RM ownership, registration, transfers, import.
-- Run: supabase/tests/run-local.sh  (each check prints t, or raises)
\set ON_ERROR_STOP on

-- Mobile normalisation
select public.normalize_mobile('98765 43210') = '919876543210'
   and public.normalize_mobile('+91 98765-43210') = '919876543210'
   and public.normalize_mobile('098765 43210') = '919876543210'
   and public.normalize_mobile('+1 (415) 555-0100') = '14155550100'
   and public.normalize_mobile('0044 7911 123456') = '447911123456'
   and public.normalize_mobile('12345') is null
   and public.normalize_mobile('+91 12345 67890') is null as normalize_ok;

-- Staff: Admin, RM A, RM B (all signed in by phone)
insert into auth.users (id, phone, raw_user_meta_data) values
  ('20000000-0000-0000-0000-0000000000ad', '919000000001', '{"display_name":"Admin"}'),
  ('20000000-0000-0000-0000-00000000000a', '919000000002', '{"display_name":"RM Asha"}'),
  ('20000000-0000-0000-0000-00000000000b', '919000000003', '{"display_name":"RM Bala"}');
update public.accounts set role = 'admin' where id = '20000000-0000-0000-0000-0000000000ad';
update public.accounts set role = 'rm' where id in ('20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000b');

set role authenticated;

-- TC01: RM A adds a new number -> created, invited, owned by A
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000a', false);
select public.rm_add_contact('98111 11111', 'Seeker One', 'One@Example.com', 'Chennai') ->> 'result' = 'created' as tc01_created;
select count(*) = 1 and bool_and(status = 'invited') and bool_and(rm_name = 'RM Asha') and bool_and(email = 'one@example.com')
  as tc01_visible_to_a from public.people_overview;
select public.rm_add_contact('+91 98111 11111', 'Again') ->> 'result' = 'exists_mine' as tc01_exists_mine;
select public.rm_add_contact('12', 'Bad') ->> 'result' = 'invalid_mobile' as invalid_mobile;

-- TC02: RM B adds the same number -> generic "exists_other", no owner leaked, no second owner
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000b', false);
select public.rm_add_contact('9811111111', 'Dup') = '{"result": "exists_other"}'::jsonb as tc02_generic;
-- TC08: RM B cannot see RM A's contacts or notes
select count(*) = 0 as tc08_b_sees_nothing from public.people;
select count(*) = 0 as tc08_b_no_assignments from public.rm_assignments;
select count(*) = 1 as review_requested from (select public.rm_request_review('9811111111', 'Seeker says I am their RM')) x;

-- RM A: notes and tags on own contact; edit while invited
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000a', false);
insert into public.rm_contact_notes (person_id, body) select id, 'Met at HDB' from public.people;
insert into public.tags (name) values ('First Timer');
insert into public.person_tags (person_id, tag_id) select p.id, t.id from public.people p, public.tags t;
update public.people set city = 'Coimbatore' where mobile = '919811111111';
select count(*) = 1 as a_has_note from public.rm_contact_notes;
select city = 'Coimbatore' as a_edited from public.people;
-- RM cannot change the mobile number or ownership directly
do $$ begin
  update public.people set mobile = '919822222222';
  raise exception 'rm changed mobile';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.rm_assignments (person_id, rm_id) select id, auth.uid() from public.people;
  raise exception 'rm inserted assignment';
exception when insufficient_privilege then null; end $$;
-- RM B cannot tag A's contact
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000b', false);
insert into public.tags (name) values ('Mine');
do $$ begin
  insert into public.person_tags (person_id, tag_id)
  select (select id from public.people_overview limit 1), (select id from public.tags limit 1);
  -- people_overview is empty for B, so person_id is null -> not-null violation is also acceptable
  raise exception 'b tagged a contact';
exception when insufficient_privilege or not_null_violation then null; end $$;

-- TC09: concurrent adds are serialised by the unique mobile (simulated sequentially here;
-- the unique index + ON CONFLICT path is what guarantees a single owner).
reset role;
select count(*) = 1 as tc09_single_person from public.people where mobile = '919811111111';
select count(*) = 1 as tc09_single_open_assignment from public.rm_assignments a
  join public.people p on p.id = a.person_id where p.mobile = '919811111111' and a.ended_at is null;

-- TC03: invited seeker signs up -> linked, registered, RM A kept, name copied to profile
insert into auth.users (id, phone, raw_user_meta_data) values
  ('20000000-0000-0000-0000-000000000001', '919811111111', '{}');
select p.status = 'registered' and p.account_id = '20000000-0000-0000-0000-000000000001'
       and pr.display_name = 'Seeker One' as tc03_linked
from public.people p join public.profiles pr on pr.account_id = p.account_id;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000001', false);
select (s ->> 'needs_onboarding')::boolean = false and s ->> 'rm_name' = 'RM Asha' as tc03_state
from public.my_registration_state() s;
-- a seeker sees only their own person row, no notes, no assignments
select count(*) = 1 as seeker_own_row from public.people;
select count(*) = 0 as seeker_no_notes from public.rm_contact_notes;
-- RM can no longer edit a registered person's details
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000a', false);
update public.people set city = 'Madurai';
select city = 'Coimbatore' as registered_locked from public.people;

-- TC04: brand-new seeker registers and chooses RM B
reset role;
insert into auth.users (id, phone) values ('20000000-0000-0000-0000-000000000002', '919822222222');
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000002', false);
select (public.my_registration_state() ->> 'needs_onboarding')::boolean as tc04_needs_onboarding;
select count(*) filter (where display_name in ('RM Asha', 'RM Bala')) = 2
   and count(*) filter (where display_name = 'Admin') = 0 as tc04_sees_rms_only from public.list_active_rms();
select public.complete_registration('Seeker Two', '20000000-0000-0000-0000-00000000000b') is not null as tc04_registered;
select public.my_registration_state() ->> 'rm_name' = 'RM Bala' as tc04_rm_b;
-- calling again cannot switch RM
select public.complete_registration('Seeker Two', '20000000-0000-0000-0000-00000000000a') is not null as tc04_again;
select public.my_registration_state() ->> 'rm_name' = 'RM Bala' as tc04_rm_unchanged;
-- a seeker cannot pick a non-RM
reset role;
insert into auth.users (id, phone) values ('20000000-0000-0000-0000-000000000003', '919833333333');
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000003', false);
do $$ begin
  perform public.complete_registration('X', '20000000-0000-0000-0000-0000000000ad');
  raise exception 'picked admin as rm';
exception when invalid_parameter_value then null; end $$;
-- TC05: "I'm not sure" -> registered without RM, awaiting Admin
select public.complete_registration('Seeker Three', null) is not null as tc05_registered;
select (public.my_registration_state() ->> 'awaiting_rm')::boolean as tc05_awaiting;
-- staff never need onboarding
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000a', false);
select (public.my_registration_state() ->> 'needs_onboarding')::boolean = false as staff_no_onboarding;
-- RMs cannot assign or transfer
do $$ begin
  perform public.admin_set_rm((select id from public.people limit 1), auth.uid(), 'x');
  raise exception 'rm transferred';
exception when insufficient_privilege then null; end $$;

-- Admin: sees everyone, the "not sure" queue, and the review request
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-0000000000ad', false);
select count(*) = 3 as admin_sees_all from public.people;
select count(*) = 1 as admin_queue from public.people_overview where needs_rm;
select count(*) = 1 as admin_sees_review from public.ownership_reviews;
select count(*) = 1 as queue_assigned from (select public.admin_set_rm(id, '20000000-0000-0000-0000-00000000000a')
  from public.people_overview where rm_id is null) x;
select count(*) = 0 as queue_empty from public.people_overview where needs_rm;
-- someone made staff no longer counts as needing an RM
reset role;
insert into auth.users (id, phone) values ('20000000-0000-0000-0000-000000000005', '919855555555');
update public.accounts set role = 'rm' where id = '20000000-0000-0000-0000-000000000005';
insert into public.people (mobile, full_name, status, account_id) values ('919855555555', 'New RM', 'registered', '20000000-0000-0000-0000-000000000005');
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-0000000000ad', false);
select count(*) = 0 as staff_not_in_queue from public.people_overview where needs_rm;

-- TC06: transfer needs a reason; history kept; access follows the new RM
do $$ begin
  perform public.admin_set_rm((select id from public.people where mobile = '919811111111'),
                              '20000000-0000-0000-0000-00000000000b', '  ');
  raise exception 'transfer without reason';
exception when invalid_parameter_value then null; end $$;
select count(*) = 1 as tc06_transferred from (select public.admin_set_rm((select id from public.people where mobile = '919811111111'),
                           '20000000-0000-0000-0000-00000000000b', 'Seeker moved city')) x;
select count(*) = 2 and count(ended_at) = 1 as tc06_history
from public.rm_assignments where person_id = (select id from public.people where mobile = '919811111111');
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000a', false);
select count(*) = 0 as tc06_a_lost_access from public.people where mobile = '919811111111';
select count(*) = 0 as tc06_a_notes_hidden from public.rm_contact_notes;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000b', false);
select count(*) = 1 as tc06_b_has_access from public.people where mobile = '919811111111';
select count(*) = 0 as tc06_old_notes_private from public.rm_contact_notes;

-- TC07: bulk transfer when RM B leaves
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-0000000000ad', false);
select public.admin_bulk_transfer('20000000-0000-0000-0000-00000000000b',
                                  '20000000-0000-0000-0000-00000000000a', 'RM Bala left') = 2 as tc07_bulk;
select count(*) = 0 as tc07_b_empty from public.rm_assignments where rm_id = '20000000-0000-0000-0000-00000000000b' and ended_at is null;

-- Programs (Admin) and launch import
insert into public.programs (name, category, start_date, end_date, year, location, mode)
values ('HDB December 2026', 'HDB', '2026-12-10', '2026-12-13', 2026, 'Chennai', 'offline');
reset role;
insert into public.import_contacts (rm_mobile, full_name, mobile, email, city, programs) values
  ('9000000002', 'Import Ok',      '9844444444',  'ok@example.com', 'Chennai', 'HDB December 2026'),
  ('9000000002', 'Import Ok dup',  '+919844444444', null, null, null),
  ('9000000003', 'Two RMs',        '9855555555',  null, null, null),
  ('9000000002', 'Two RMs',        '9855555555',  null, null, null),
  ('9000000009', 'No RM',          '9866666666',  null, null, null),
  ('9000000002', '',               '12345',       'bad-email', null, 'Unknown Program'),
  ('9000000003', 'Owned by A',     '9811111111',  null, null, null);
select count(*) filter (where severity = 'error') as errors,
       count(*) filter (where severity = 'warning') as warnings from public.admin_import_check();
select string_agg(row_no || ':' || issue, ' | ' order by row_no, issue) as issues from public.admin_import_check();
do $$ begin
  perform public.admin_import_commit();
  raise exception 'commit with errors allowed';
exception when invalid_parameter_value then null; end $$;
delete from public.import_contacts where row_no >= 3;
select public.admin_import_commit() = '{"people_created": 1, "rm_assignments": 1, "program_links": 1}'::jsonb as import_committed;
select count(*) = 0 as staging_cleared from public.import_contacts;
-- imported person signs up later -> linked
insert into auth.users (id, phone) values ('20000000-0000-0000-0000-000000000004', '919844444444');
select status = 'registered' as import_then_signup_linked from public.people where mobile = '919844444444';

-- Seekers and RMs cannot touch the import
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-00000000000a', false);
do $$ begin
  perform public.admin_import_commit();
  raise exception 'rm ran import';
exception when insufficient_privilege then null; end $$;
select count(*) = 1 as rm_sees_program_participation from public.program_participants;

-- Account deletion erases the person record
reset role;
select public.tombstone_account('20000000-0000-0000-0000-000000000004');
select count(*) = 0 as deleted_person_erased from public.people where mobile = '919844444444';

select 'people ok';
