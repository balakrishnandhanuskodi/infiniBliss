-- infiniBliss Phase 1: central people records, RM ownership, notes, tags,
-- programs, self-registration with RM choice, Admin transfers and launch import.
-- Spec: docs/rm-community-spec.md (v0.2). Depends on identity + circles migrations.
--
-- Key rules (enforced here, not just in the app):
--   * One person per mobile number (digits incl. country code, no '+').
--   * At most one open RM assignment per person; history is kept.
--   * RMs see only the people they currently own; Admin sees everyone.
--   * Ownership changes only through Admin (transfer with reason).

create type public.person_status as enum ('invited', 'registered', 'inactive');
create type public.program_mode as enum ('online', 'offline', 'hybrid');
create type public.participation_status as enum ('registered', 'attended');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Normalise a typed mobile number to digits with country code.
-- 10-digit numbers starting 6-9 (and 0 + 10 digits) are taken as India (+91).
-- Returns null when the result is not a plausible international number.
create function public.normalize_mobile(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  raw text := btrim(coalesce(p, ''));
  d text := regexp_replace(raw, '[^0-9]', '', 'g');
begin
  if d = '' then return null; end if;
  if left(raw, 1) <> '+' then
    if left(d, 2) = '00' then
      d := substr(d, 3);
    elsif length(d) = 11 and left(d, 1) = '0' and substr(d, 2, 1) ~ '[6-9]' then
      d := '91' || substr(d, 2);
    elsif length(d) = 10 and left(d, 1) ~ '[6-9]' then
      d := '91' || d;
    end if;
  end if;
  if d !~ '^[1-9][0-9]{7,14}$' then return null; end if;
  if left(d, 2) = '91' and d !~ '^91[6-9][0-9]{9}$' then return null; end if;
  return d;
end;
$$;

-- SQL Editor / service access (no signed-in user, not via the public API).
create function public.is_console()
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is null and session_user not in ('authenticator', 'anon', 'authenticated');
$$;

create function public.is_admin_or_console()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() or public.is_console();
$$;

create function public.is_active_rm(a uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.accounts where id = a and role = 'rm' and status = 'active');
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.people (
  id         uuid primary key default gen_random_uuid(),
  mobile     text not null unique check (mobile ~ '^[1-9][0-9]{7,14}$'),
  full_name  text not null check (char_length(btrim(full_name)) between 1 and 120),
  email      text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  city       text check (city is null or char_length(city) <= 80),
  status     public.person_status not null default 'invited',
  account_id uuid unique references public.accounts (id),
  source     text not null default 'rm' check (source in ('rm', 'admin', 'self', 'import')),
  created_by uuid references public.accounts (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.rm_assignments (
  id          bigint generated always as identity primary key,
  person_id   uuid not null references public.people (id) on delete cascade,
  rm_id       uuid not null references public.accounts (id),
  assigned_at timestamptz not null default now(),
  assigned_by uuid references public.accounts (id),
  reason      text,
  ended_at    timestamptz,
  ended_by    uuid references public.accounts (id)
);
create unique index rm_assignments_one_open on public.rm_assignments (person_id) where ended_at is null;
create index rm_assignments_rm_open on public.rm_assignments (rm_id) where ended_at is null;

create table public.rm_contact_notes (
  id         bigint generated always as identity primary key,
  person_id  uuid not null references public.people (id) on delete cascade,
  rm_id      uuid not null default auth.uid() references public.accounts (id),
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  rm_id      uuid not null default auth.uid() references public.accounts (id),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (rm_id, name)
);

create table public.person_tags (
  person_id uuid not null references public.people (id) on delete cascade,
  tag_id    uuid not null references public.tags (id) on delete cascade,
  primary key (person_id, tag_id)
);

create table public.programs (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  category    text check (category is null or char_length(category) <= 60),
  start_date  date,
  end_date    date,
  year        int check (year between 2000 and 2100),
  location    text check (location is null or char_length(location) <= 120),
  mode        public.program_mode,
  created_by  uuid default auth.uid() references public.accounts (id),
  created_at  timestamptz not null default now(),
  archived_at timestamptz,
  check (end_date is null or start_date is null or end_date >= start_date)
);
create unique index programs_name_unique on public.programs (lower(name)) where archived_at is null;

create table public.program_participants (
  program_id uuid not null references public.programs (id) on delete cascade,
  person_id  uuid not null references public.people (id) on delete cascade,
  status     public.participation_status not null default 'registered',
  source     text not null default 'admin',
  added_at   timestamptz not null default now(),
  primary key (program_id, person_id)
);

-- An RM asks Admin to look at a number owned by someone else.
create table public.ownership_reviews (
  id           bigint generated always as identity primary key,
  mobile       text not null,
  requested_by uuid not null default auth.uid() references public.accounts (id),
  note         text check (note is null or char_length(note) <= 500),
  status       text not null default 'open' check (status in ('open', 'resolved')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  resolved_by  uuid references public.accounts (id)
);

-- Launch import staging (filled by CSV upload in the Table Editor).
create table public.import_contacts (
  row_no    bigint generated always as identity primary key,
  rm_mobile text,
  full_name text,
  mobile    text,
  email     text,
  city      text,
  programs  text  -- program names separated by ';'
);

-- Ownership helper (after tables exist).
create function public.owns_person(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.rm_assignments
    where person_id = p and rm_id = auth.uid() and ended_at is null
  ) and public.current_role_of_user() is not null;
$$;

-- ---------------------------------------------------------------------------
-- Views (security_invoker: the caller's RLS applies)
-- ---------------------------------------------------------------------------
create view public.people_overview with (security_invoker = true) as
  select p.id, p.full_name, p.mobile, p.email, p.city, p.status, p.source,
         p.account_id, p.created_at,
         a.rm_id, a.assigned_at,
         rp.display_name as rm_name,
         acc.role as account_role,
         -- Seekers (or people not signed up yet) without an RM: the Admin allocation queue.
         (a.rm_id is null and coalesce(acc.role, 'seeker') = 'seeker') as needs_rm
  from public.people p
  left join public.rm_assignments a on a.person_id = p.id and a.ended_at is null
  left join public.profiles rp on rp.account_id = a.rm_id
  left join public.accounts acc on acc.id = p.account_id;

-- ---------------------------------------------------------------------------
-- RM actions
-- ---------------------------------------------------------------------------

-- Add a contact. Result: {result: created|exists_mine|exists_other|invalid_mobile, person_id}
-- Never reveals who owns a number that belongs to another RM.
create function public.rm_add_contact(p_mobile text, p_full_name text,
                                      p_email text default null, p_city text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m text := public.normalize_mobile(p_mobile);
  pid uuid;
  owner uuid;
begin
  if public.current_role_of_user() is distinct from 'rm' then
    raise exception 'only RMs can add contacts' using errcode = '42501';
  end if;
  if m is null then
    return jsonb_build_object('result', 'invalid_mobile');
  end if;

  insert into public.people (mobile, full_name, email, city, source, created_by)
  values (m, btrim(p_full_name), nullif(lower(btrim(p_email)), ''), nullif(btrim(p_city), ''), 'rm', auth.uid())
  on conflict (mobile) do nothing
  returning id into pid;

  if pid is not null then
    insert into public.rm_assignments (person_id, rm_id, assigned_by, reason)
    values (pid, auth.uid(), auth.uid(), 'added by RM');
    insert into public.audit_log (actor_id, target_id, action, details)
    values (auth.uid(), auth.uid(), 'contact_added', jsonb_build_object('person_id', pid));
    return jsonb_build_object('result', 'created', 'person_id', pid);
  end if;

  select p.id, a.rm_id into pid, owner
  from public.people p
  left join public.rm_assignments a on a.person_id = p.id and a.ended_at is null
  where p.mobile = m;

  if owner = auth.uid() then
    return jsonb_build_object('result', 'exists_mine', 'person_id', pid);
  end if;
  return jsonb_build_object('result', 'exists_other');
end;
$$;

create function public.rm_request_review(p_mobile text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.ownership_reviews (mobile, note)
  values (coalesce(public.normalize_mobile(p_mobile), btrim(p_mobile)), nullif(btrim(p_note), ''));
end;
$$;

-- ---------------------------------------------------------------------------
-- Registration
-- ---------------------------------------------------------------------------

-- Link the signed-in user's account to a person with the same mobile.
create function public.link_person_for(acct uuid, phone text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  pid uuid;
  pname text;
begin
  if phone is null then return null; end if;
  update public.people
     set account_id = acct, status = 'registered', updated_at = now()
   where mobile = public.normalize_mobile('+' || phone) and account_id is null
  returning id, full_name into pid, pname;
  if pid is not null then
    update public.profiles set display_name = pname
     where account_id = acct and coalesce(display_name, '') = '';
  end if;
  return pid;
end;
$$;

create function public.handle_auth_user_link_person()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.link_person_for(new.id, new.phone);
  return new;
end;
$$;

-- Runs after on_auth_user_created (triggers fire in name order).
create trigger on_auth_user_link_person
  after insert on auth.users
  for each row execute function public.handle_auth_user_link_person();

-- What the app should show after sign-in.
-- needs_onboarding: a seeker with no person record yet -> show "choose your RM".
create function public.my_registration_state()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.app_role := public.current_role_of_user();
  ph text;
  p record;
begin
  if r is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select phone into ph from auth.users where id = me;
  if not exists (select 1 from public.people where account_id = me) then
    perform public.link_person_for(me, ph);
  end if;
  select pe.id, a.rm_id, rp.display_name as rm_name, rp.avatar_url as rm_avatar
    into p
  from public.people pe
  left join public.rm_assignments a on a.person_id = pe.id and a.ended_at is null
  left join public.profiles rp on rp.account_id = a.rm_id
  where pe.account_id = me;
  return jsonb_build_object(
    'needs_onboarding', r = 'seeker' and p.id is null and ph is not null,
    'person_id', p.id,
    'rm_id', p.rm_id,
    'rm_name', p.rm_name,
    'rm_avatar', p.rm_avatar,
    'awaiting_rm', p.id is not null and p.rm_id is null
  );
end;
$$;

-- RMs a new seeker can choose from.
create function public.list_active_rms()
returns table (account_id uuid, display_name text, avatar_url text)
language sql stable security definer set search_path = '' as $$
  select a.id, coalesce(nullif(p.display_name, ''), 'Relationship Manager'), p.avatar_url
  from public.accounts a
  left join public.profiles p on p.account_id = a.id
  where a.role = 'rm' and a.status = 'active' and public.current_role_of_user() is not null
  order by lower(coalesce(p.display_name, ''));
$$;

-- A new seeker finishes registration: name + chosen RM (null = "I'm not sure").
create function public.complete_registration(p_full_name text, p_rm uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ph text;
  pid uuid;
begin
  if public.current_role_of_user() is distinct from 'seeker' then
    raise exception 'only seekers complete registration' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_full_name, ''))) = 0 then
    raise exception 'Please enter your name.' using errcode = '22023';
  end if;
  if p_rm is not null and not public.is_active_rm(p_rm) then
    raise exception 'That Relationship Manager is not available.' using errcode = '22023';
  end if;
  select phone into ph from auth.users where id = me;
  if ph is null then
    raise exception 'A verified mobile number is required.' using errcode = '22023';
  end if;

  pid := public.link_person_for(me, ph);  -- someone may have added them meanwhile
  if pid is null then
    select id into pid from public.people where account_id = me;
  end if;

  if pid is null then
    insert into public.people (mobile, full_name, status, account_id, source, created_by)
    values (public.normalize_mobile('+' || ph), btrim(p_full_name), 'registered', me, 'self', me)
    returning id into pid;
  end if;

  -- An RM is set only if none exists yet (existing ownership is never changed here).
  if p_rm is not null and not exists (
       select 1 from public.rm_assignments where person_id = pid and ended_at is null) then
    insert into public.rm_assignments (person_id, rm_id, assigned_by, reason)
    values (pid, p_rm, me, 'chosen at registration');
  end if;

  update public.profiles set display_name = btrim(p_full_name), updated_at = now()
   where account_id = me;
  insert into public.audit_log (actor_id, target_id, action, details)
  values (me, me, 'registration_completed', jsonb_build_object('person_id', pid, 'rm_id', p_rm));
  return pid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin actions
-- ---------------------------------------------------------------------------

-- Assign or transfer a person to an RM. A transfer (they already have one) needs a reason.
create function public.admin_set_rm(p_person uuid, p_rm uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  cur uuid;
begin
  if not public.is_admin_or_console() then
    raise exception 'only admins can assign RMs' using errcode = '42501';
  end if;
  if not public.is_active_rm(p_rm) then
    raise exception 'The chosen account is not an active RM.' using errcode = '22023';
  end if;
  select rm_id into cur from public.rm_assignments
  where person_id = p_person and ended_at is null
  for update;
  if cur = p_rm then return; end if;
  if cur is not null and char_length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'A reason is required to transfer a seeker.' using errcode = '22023';
  end if;
  update public.rm_assignments set ended_at = now(), ended_by = auth.uid()
   where person_id = p_person and ended_at is null;
  insert into public.rm_assignments (person_id, rm_id, assigned_by, reason)
  values (p_person, p_rm, auth.uid(), nullif(btrim(p_reason), ''));
  insert into public.audit_log (actor_id, target_id, action, details)
  values (auth.uid(), p_rm, case when cur is null then 'rm_assigned' else 'rm_transferred' end,
          jsonb_build_object('person_id', p_person, 'from', cur, 'to', p_rm, 'reason', p_reason));
end;
$$;

-- Move all of one RM's people to another (e.g. when an RM leaves).
create function public.admin_bulk_transfer(p_from uuid, p_to uuid, p_reason text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  n int := 0;
  r record;
begin
  if not public.is_admin_or_console() then
    raise exception 'only admins can transfer seekers' using errcode = '42501';
  end if;
  for r in select person_id from public.rm_assignments where rm_id = p_from and ended_at is null loop
    perform public.admin_set_rm(r.person_id, p_to, p_reason);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Admin adds a person directly (optionally with an RM).
create function public.admin_add_person(p_mobile text, p_full_name text, p_email text default null,
                                        p_city text default null, p_rm uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  m text := public.normalize_mobile(p_mobile);
  pid uuid;
begin
  if not public.is_admin_or_console() then
    raise exception 'only admins can add people this way' using errcode = '42501';
  end if;
  if m is null then
    raise exception 'Invalid mobile number.' using errcode = '22023';
  end if;
  insert into public.people (mobile, full_name, email, city, source, created_by)
  values (m, btrim(p_full_name), nullif(lower(btrim(p_email)), ''), nullif(btrim(p_city), ''), 'admin', auth.uid())
  returning id into pid;
  if p_rm is not null then
    perform public.admin_set_rm(pid, p_rm, 'added by admin');
  end if;
  return pid;
exception when unique_violation then
  raise exception 'This mobile number is already registered.' using errcode = '23505';
end;
$$;

-- Change a person's mobile (Admin; e.g. after the seeker verified a new number).
create function public.admin_set_mobile(p_person uuid, p_mobile text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m text := public.normalize_mobile(p_mobile);
  old text;
begin
  if not public.is_admin_or_console() then
    raise exception 'only admins can change mobile numbers' using errcode = '42501';
  end if;
  if m is null then raise exception 'Invalid mobile number.' using errcode = '22023'; end if;
  select mobile into old from public.people where id = p_person for update;
  update public.people set mobile = m, updated_at = now() where id = p_person;
  insert into public.audit_log (actor_id, target_id, action, details)
  values (auth.uid(), auth.uid(), 'mobile_changed', jsonb_build_object('person_id', p_person, 'from', old, 'to', m));
exception when unique_violation then
  raise exception 'This mobile number is already registered.' using errcode = '23505';
end;
$$;

-- ---------------------------------------------------------------------------
-- Launch import: upload CSV into import_contacts, run admin_import_check(),
-- fix issues, then admin_import_commit().
-- ---------------------------------------------------------------------------
create function public.admin_import_check()
returns table (row_no bigint, severity text, issue text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin_or_console() then
    raise exception 'only admins can import' using errcode = '42501';
  end if;
  return query
  with s as (
    select i.*, public.normalize_mobile(i.mobile) as m, public.normalize_mobile(i.rm_mobile) as rm_m
    from public.import_contacts i
  ), rms as (
    select a.id, public.normalize_mobile('+' || u.phone) as m
    from public.accounts a join auth.users u on u.id = a.id
    where a.role = 'rm' and a.status = 'active'
  ), x as (
    select s.*, (select r.id from rms r where r.m = s.rm_m) as rm_id from s
  )
  select x.row_no, 'error', 'Name is missing' from x where coalesce(btrim(x.full_name), '') = ''
  union all
  select x.row_no, 'error', 'Mobile "' || coalesce(x.mobile, '') || '" is not valid' from x where x.m is null
  union all
  select x.row_no, 'error', 'RM mobile "' || coalesce(x.rm_mobile, '') || '" is not an active RM' from x where x.rm_id is null
  union all
  select x.row_no, 'error', 'Email "' || x.email || '" is not valid'
    from x where coalesce(btrim(x.email), '') <> '' and btrim(x.email) !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  union all
  select x.row_no, 'error', 'Same mobile appears in the file for different RMs'
    from x where x.m is not null and exists (
      select 1 from x y where y.m = x.m and y.row_no <> x.row_no and y.rm_id is distinct from x.rm_id)
  union all
  select x.row_no, 'warning', 'Duplicate row for the same RM (will be loaded once)'
    from x where x.m is not null and exists (
      select 1 from x y where y.m = x.m and y.row_no < x.row_no and y.rm_id is not distinct from x.rm_id)
  union all
  select x.row_no, 'error', 'Mobile already belongs to another RM in infiniBliss'
    from x join public.people p on p.mobile = x.m
    join public.rm_assignments a on a.person_id = p.id and a.ended_at is null
    where a.rm_id is distinct from x.rm_id
  union all
  select x.row_no, 'warning', 'Mobile already exists for this RM (details will not be overwritten)'
    from x join public.people p on p.mobile = x.m
    join public.rm_assignments a on a.person_id = p.id and a.ended_at is null
    where a.rm_id = x.rm_id
  union all
  select x.row_no, 'error', 'Program "' || btrim(pn) || '" not found in Programs'
    from x, regexp_split_to_table(coalesce(x.programs, ''), ';') pn
    where btrim(pn) <> '' and not exists (
      select 1 from public.programs pr where lower(pr.name) = lower(btrim(pn)) and pr.archived_at is null)
  order by 1, 2, 3;
end;
$$;

create function public.admin_import_commit()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  errors int;
  n_people int := 0;
  n_assign int := 0;
  n_part int := 0;
  r record;
  pid uuid;
  pn text;
  prog uuid;
begin
  if not public.is_admin_or_console() then
    raise exception 'only admins can import' using errcode = '42501';
  end if;
  select count(*) into errors from public.admin_import_check() c where c.severity = 'error';
  if errors > 0 then
    raise exception 'Import has % error(s). Run select * from admin_import_check() and fix them first.', errors
      using errcode = '22023';
  end if;

  for r in
    select distinct on (public.normalize_mobile(i.mobile))
           i.*, public.normalize_mobile(i.mobile) as m,
           (select a.id from public.accounts a join auth.users u on u.id = a.id
             where a.role = 'rm' and public.normalize_mobile('+' || u.phone) = public.normalize_mobile(i.rm_mobile)) as rm_id
    from public.import_contacts i
    order by public.normalize_mobile(i.mobile), i.row_no
  loop
    insert into public.people (mobile, full_name, email, city, source, created_by)
    values (r.m, btrim(r.full_name), nullif(lower(btrim(r.email)), ''), nullif(btrim(r.city), ''), 'import', auth.uid())
    on conflict (mobile) do nothing
    returning id into pid;
    if pid is not null then
      n_people := n_people + 1;
      -- Someone who already signed up with this number gets linked now.
      update public.people pe set account_id = u.id, status = 'registered'
        from auth.users u
       where pe.id = pid and public.normalize_mobile('+' || u.phone) = r.m
         and not exists (select 1 from public.people q where q.account_id = u.id);
    else
      select id into pid from public.people where mobile = r.m;
    end if;
    if not exists (select 1 from public.rm_assignments where person_id = pid and ended_at is null) then
      insert into public.rm_assignments (person_id, rm_id, assigned_by, reason)
      values (pid, r.rm_id, auth.uid(), 'launch import');
      n_assign := n_assign + 1;
    end if;
    foreach pn in array regexp_split_to_array(coalesce(r.programs, ''), ';') loop
      if btrim(pn) = '' then continue; end if;
      select id into prog from public.programs
       where lower(name) = lower(btrim(pn)) and archived_at is null;
      insert into public.program_participants (program_id, person_id, source)
      values (prog, pid, 'import') on conflict do nothing;
      if found then n_part := n_part + 1; end if;
    end loop;
  end loop;

  delete from public.import_contacts;
  insert into public.audit_log (actor_id, target_id, action, details)
  values (auth.uid(), auth.uid(), 'contacts_imported',
          jsonb_build_object('people', n_people, 'assignments', n_assign, 'participations', n_part));
  return jsonb_build_object('people_created', n_people, 'rm_assignments', n_assign, 'program_links', n_part);
end;
$$;

-- Deleted accounts: erase the person record too (history stays in the audit log).
create or replace function public.tombstone_account(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.people where account_id = target;
  delete from public.circle_members where account_id = target;
  delete from public.profiles where account_id = target;
  delete from public.devices  where account_id = target;
  update public.accounts
     set status = 'deleted', deleted_at = now()
   where id = target and status = 'active';
  insert into public.audit_log (actor_id, target_id, action)
  values (target, target, 'account_deleted');
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.people               enable row level security;
alter table public.rm_assignments       enable row level security;
alter table public.rm_contact_notes     enable row level security;
alter table public.tags                 enable row level security;
alter table public.person_tags          enable row level security;
alter table public.programs             enable row level security;
alter table public.program_participants enable row level security;
alter table public.ownership_reviews    enable row level security;
alter table public.import_contacts      enable row level security;

-- people: Admin all; RM own contacts; a person their own record.
create policy people_select on public.people for select to authenticated
  using (public.is_admin() or public.owns_person(id) or account_id = auth.uid());
-- RMs may correct name/email/city of contacts who haven't registered yet.
create policy people_update_rm on public.people for update to authenticated
  using (public.owns_person(id) and status = 'invited')
  with check (public.owns_person(id) and status = 'invited');
create policy people_update_admin on public.people for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy rm_assignments_select on public.rm_assignments for select to authenticated
  using (public.is_admin() or (rm_id = auth.uid() and ended_at is null));

-- Notes: private to the RM who wrote them, while they own the contact.
create policy notes_select on public.rm_contact_notes for select to authenticated
  using (public.is_admin() or (rm_id = auth.uid() and public.owns_person(person_id)));
create policy notes_insert on public.rm_contact_notes for insert to authenticated
  with check (rm_id = auth.uid() and public.owns_person(person_id));
create policy notes_delete on public.rm_contact_notes for delete to authenticated
  using (rm_id = auth.uid());

-- Tags: each RM's own labels.
create policy tags_own on public.tags for all to authenticated
  using (rm_id = auth.uid() or public.is_admin())
  with check (rm_id = auth.uid() and public.current_role_of_user() = 'rm');
create policy person_tags_select on public.person_tags for select to authenticated
  using (public.is_admin() or (public.owns_person(person_id)
         and exists (select 1 from public.tags t where t.id = tag_id and t.rm_id = auth.uid())));
create policy person_tags_write on public.person_tags for insert to authenticated
  with check (public.owns_person(person_id)
              and exists (select 1 from public.tags t where t.id = tag_id and t.rm_id = auth.uid()));
create policy person_tags_delete on public.person_tags for delete to authenticated
  using (public.owns_person(person_id)
         and exists (select 1 from public.tags t where t.id = tag_id and t.rm_id = auth.uid()));

-- Programs: staff read; Admin writes.
create policy programs_select on public.programs for select to authenticated using (public.is_staff());
create policy programs_admin on public.programs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy participants_select on public.program_participants for select to authenticated
  using (public.is_admin() or public.owns_person(person_id));
create policy participants_admin on public.program_participants for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy reviews_select on public.ownership_reviews for select to authenticated
  using (public.is_admin() or requested_by = auth.uid());
create policy reviews_admin_update on public.ownership_reviews for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy import_admin on public.import_contacts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Grants: only what the policies above need.
revoke all on public.people, public.rm_assignments, public.rm_contact_notes, public.tags,
  public.person_tags, public.programs, public.program_participants, public.ownership_reviews,
  public.import_contacts, public.people_overview from anon;
revoke insert, update, delete on public.people, public.rm_assignments, public.ownership_reviews
  from authenticated;
grant update (full_name, email, city, updated_at) on public.people to authenticated;
grant update (status, resolved_at, resolved_by) on public.ownership_reviews to authenticated;
revoke update on public.rm_contact_notes from authenticated;

revoke all on function
  public.rm_add_contact(text, text, text, text), public.rm_request_review(text, text),
  public.link_person_for(uuid, text), public.handle_auth_user_link_person(),
  public.my_registration_state(), public.list_active_rms(), public.complete_registration(text, uuid),
  public.admin_set_rm(uuid, uuid, text), public.admin_bulk_transfer(uuid, uuid, text),
  public.admin_add_person(text, text, text, text, uuid), public.admin_set_mobile(uuid, text),
  public.admin_import_check(), public.admin_import_commit(), public.owns_person(uuid),
  public.is_active_rm(uuid), public.is_admin_or_console(), public.tombstone_account(uuid)
  from public, anon;
grant execute on function
  public.rm_add_contact(text, text, text, text), public.rm_request_review(text, text),
  public.my_registration_state(), public.list_active_rms(), public.complete_registration(text, uuid),
  public.admin_set_rm(uuid, uuid, text), public.admin_bulk_transfer(uuid, uuid, text),
  public.admin_add_person(text, text, text, text, uuid), public.admin_set_mobile(uuid, text),
  public.admin_import_check(), public.admin_import_commit(), public.owns_person(uuid),
  public.is_active_rm(uuid), public.is_admin_or_console(), public.normalize_mobile(text)
  to authenticated;
revoke all on function public.link_person_for(uuid, text), public.tombstone_account(uuid) from authenticated;
