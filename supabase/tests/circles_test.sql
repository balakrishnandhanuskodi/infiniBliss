-- Local test for circles + chat (runs after identity_test.sql's setup is NOT
-- assumed: creates its own users). Run: supabase/tests/run-local.sh
\set ON_ERROR_STOP on

insert into auth.users (id, raw_user_meta_data) values
  ('10000000-0000-0000-0000-000000000001', '{"display_name":"RM Ravi"}'),
  ('10000000-0000-0000-0000-000000000002', '{"display_name":"Seeker Sita"}'),
  ('10000000-0000-0000-0000-000000000003', '{"display_name":"Seeker Outsider"}'),
  ('10000000-0000-0000-0000-000000000004', '{"display_name":"Mod Meera"}');
update public.accounts set role = 'rm'        where id = '10000000-0000-0000-0000-000000000001';
update public.accounts set role = 'moderator' where id = '10000000-0000-0000-0000-000000000004';

create temp table t (k text primary key, v text);
grant all on t to authenticated;

set role authenticated;

-- A seeker cannot create circles
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', false);
do $$ begin
  perform public.create_circle('Nope');
  raise exception 'seeker created a circle';
exception when insufficient_privilege then null; end $$;

-- A moderator cannot create an RM Connect circle
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000004', false);
do $$ begin
  perform public.create_circle('Nope', '', 'rm_connect');
  raise exception 'moderator created rm_connect';
exception when insufficient_privilege then null; end $$;

-- RM creates an RM Connect circle and becomes host
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
insert into t select 'circle', public.create_circle('  Morning Satsang ', 'Daily 6am', 'rm_connect')::text;
select name = 'Morning Satsang' as trimmed, kind = 'rm_connect' as rm_kind,
       join_code ~ '^[A-HJ-NP-Z2-9]{8}$' as code_ok
from public.circles;
insert into t select 'code', join_code from public.circles;
select role = 'host' as rm_is_host from public.circle_members;

-- Direct writes are blocked
do $$ begin
  insert into public.circles (name, join_code, created_by)
  values ('x', 'ABCDEFGH', auth.uid());
  raise exception 'direct circle insert allowed';
exception when insufficient_privilege then null; end $$;

-- Outsider: sees nothing, cannot post
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', false);
select count(*) = 0 as outsider_sees_no_circles from public.circles;
do $$ begin
  insert into public.messages (circle_id, body) select v::uuid, 'hi' from t where k = 'circle';
  raise exception 'outsider posted';
exception when insufficient_privilege then null; end $$;

-- Seeker joins with the code, typed in lower case with a space
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', false);
select public.join_circle(lower(substr(v,1,4)) || ' ' || substr(v,5)) = (select v::uuid from t where k='circle') as joined
from t where k = 'code';
select public.join_circle(v) is not null as rejoin_is_noop from t where k = 'code';
do $$ begin
  perform public.join_circle('ZZZZZZZZ');
  raise exception 'bad code joined';
exception when no_data_found then null; end $$;

-- Seeker posts; cannot spoof sender; cannot post blank
insert into public.messages (circle_id, body) select v::uuid, 'Namaste everyone' from t where k = 'circle';
do $$ begin
  insert into public.messages (circle_id, sender_id, body)
  select v::uuid, '10000000-0000-0000-0000-000000000001', 'spoof' from t where k = 'circle';
  raise exception 'spoofed sender';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.messages (circle_id, body) select v::uuid, '   ' from t where k = 'circle';
  raise exception 'blank message accepted';
exception when check_violation then null; end $$;
-- Seeker cannot edit messages directly
do $$ begin
  update public.messages set body = 'edited';
  raise exception 'direct update allowed';
exception when insufficient_privilege then null; end $$;

-- RM sees 1 unread from the seeker; after mark read, 0
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
select unread = 1 as rm_one_unread, last_body = 'Namaste everyone' as last_ok,
       last_sender_name = 'Seeker Sita' as sender_ok, member_count = 2 as two_members
from public.my_circles();
select public.mark_circle_read(v::uuid) from t where k = 'circle';
select unread = 0 as rm_read from public.my_circles();
insert into public.messages (circle_id, body) select v::uuid, 'Welcome Sita' from t where k = 'circle';

-- Seeker: the RM's message counts as unread; seeker sees no Account Numbers
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', false);
select unread = 1 as seeker_one_unread from public.my_circles();
select bool_and(account_number is null) as seeker_no_acct_numbers
from public.circle_member_list((select v::uuid from t where k = 'circle'));

-- Seeker cannot delete the RM's message, can delete own
do $$ begin
  perform public.delete_message((select id from public.messages where body = 'Welcome Sita'));
  raise exception 'seeker deleted others message';
exception when insufficient_privilege then null; end $$;
select public.delete_message((select id from public.messages where body = 'Namaste everyone'));
select count(*) = 1 as own_removed from public.messages where deleted_at is not null and body = '';
-- Seeker cannot add members
do $$ begin
  perform public.add_circle_member((select v::uuid from t where k = 'circle'),
    (select account_number from public.accounts where id = auth.uid()));
  raise exception 'seeker added member';
exception when insufficient_privilege then null; end $$;

-- Host adds the outsider by formatted Account Number
reset role;
insert into t select 'outsider_acct', account_number from public.accounts where id = '10000000-0000-0000-0000-000000000003';
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
select public.add_circle_member((select v::uuid from t where k = 'circle'),
  (select substr(v,1,2) || ' ' || substr(v,3,4) || ' ' || substr(v,7) from t where k = 'outsider_acct'))
  = '10000000-0000-0000-0000-000000000003' as host_added;
select count(*) = 3 and count(account_number) = 3 as host_sees_numbers
from public.circle_member_list((select v::uuid from t where k = 'circle'));

-- Moderator (not a member) can read but not post
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000004', false);
select count(*) = 2 as moderator_reads from public.messages;
do $$ begin
  insert into public.messages (circle_id, body) select v::uuid, 'mod' from t where k = 'circle';
  raise exception 'non-member moderator posted';
exception when insufficient_privilege then null; end $$;

-- Outsider leaves; can no longer read
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', false);
select count(*) = 2 as member_reads from public.messages;
select public.remove_circle_member((select v::uuid from t where k = 'circle'), auth.uid());
select count(*) = 0 as left_reads_nothing from public.messages;

-- Deleted account: memberships gone, messages stay as "Former member"
reset role;
select public.tombstone_account('10000000-0000-0000-0000-000000000001');
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', false);
select last_sender_name = 'Former member' as former_member, member_count = 1 as rm_gone
from public.my_circles();

reset role;
select 'circles ok';
