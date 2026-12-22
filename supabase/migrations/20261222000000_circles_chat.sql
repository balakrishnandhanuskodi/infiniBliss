-- infiniBliss: circles, membership and text chat.
-- Depends on 20261121000000_identity.sql (accounts, roles, is_staff/is_admin).
--
-- Rules:
--   * Staff (RM, moderator, admin) create circles. RM circles are "RM Connect".
--   * People join with the circle's join code, or a host/staff adds them by
--     Account Number.
--   * Only members read and write a circle's messages. Moderators and admins
--     can read every circle (safety), but post only where they are members.
--   * Messages are never hard-deleted by clients: "delete" blanks the text and
--     marks deleted_at, so threads stay readable ("Message removed").
--   * A deleted account's messages stay; the app shows "Former member".

create type public.circle_kind as enum ('community', 'rm_connect');
create type public.circle_member_role as enum ('host', 'member');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.circles (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  kind        public.circle_kind not null default 'community',
  join_code   text not null unique check (join_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  created_by  uuid not null references public.accounts (id),
  created_at  timestamptz not null default now(),
  archived_at timestamptz
);

create table public.circle_members (
  circle_id    uuid not null references public.circles (id) on delete cascade,
  account_id   uuid not null references public.accounts (id),
  role         public.circle_member_role not null default 'member',
  joined_at    timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (circle_id, account_id)
);
create index circle_members_account_idx on public.circle_members (account_id);

create table public.messages (
  id         bigint generated always as identity primary key,
  circle_id  uuid not null references public.circles (id) on delete cascade,
  sender_id  uuid not null default auth.uid() references public.accounts (id),
  body       text not null check (char_length(body) <= 4000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.accounts (id),
  constraint body_present check (deleted_at is not null or char_length(btrim(body)) > 0)
);
create index messages_circle_created_idx on public.messages (circle_id, created_at desc, id desc);

-- ---------------------------------------------------------------------------
-- Helpers (security definer so RLS policies don't recurse)
-- ---------------------------------------------------------------------------
create function public.is_moderator_or_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_role_of_user() in ('moderator', 'admin'), false);
$$;

create function public.is_circle_member(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.circle_members m
    join public.accounts a on a.id = m.account_id
    where m.circle_id = c and m.account_id = auth.uid() and a.status = 'active'
  );
$$;

create function public.is_circle_host(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.circle_members m
    join public.accounts a on a.id = m.account_id
    where m.circle_id = c and m.account_id = auth.uid()
      and m.role = 'host' and a.status = 'active'
  );
$$;

-- Unambiguous 8-character code (no 0/O, 1/I).
create function public.generate_join_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  code text := '';
  i int;
begin
  -- Skip bytes 6 and 8, which carry the UUID version/variant bits.
  foreach i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop
    code := code || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return code;
end;
$$;

-- ---------------------------------------------------------------------------
-- Actions (the only way clients change circles and membership)
-- ---------------------------------------------------------------------------
create function public.create_circle(p_name text, p_description text default '',
                                     p_kind public.circle_kind default 'community')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
  attempt int := 0;
begin
  if not public.is_staff() then
    raise exception 'only staff can create circles' using errcode = '42501';
  end if;
  if p_kind = 'rm_connect' and public.current_role_of_user() = 'moderator' then
    raise exception 'RM Connect circles are created by RMs or admins' using errcode = '42501';
  end if;
  loop
    begin
      insert into public.circles (name, description, kind, join_code, created_by)
      values (btrim(p_name), coalesce(btrim(p_description), ''), p_kind,
              public.generate_join_code(), auth.uid())
      returning id into new_id;
      exit;
    exception when unique_violation then
      attempt := attempt + 1;
      if attempt >= 10 then raise; end if;
    end;
  end loop;
  insert into public.circle_members (circle_id, account_id, role)
  values (new_id, auth.uid(), 'host');
  insert into public.audit_log (actor_id, target_id, action, details)
  values (auth.uid(), auth.uid(), 'circle_created',
          jsonb_build_object('circle_id', new_id, 'name', btrim(p_name), 'kind', p_kind));
  return new_id;
end;
$$;

create function public.join_circle(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  if public.current_role_of_user() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select id into c from public.circles
  where join_code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'))
    and archived_at is null;
  if not found then
    raise exception 'No circle found for that code.' using errcode = 'P0002';
  end if;
  insert into public.circle_members (circle_id, account_id)
  values (c, auth.uid())
  on conflict do nothing;
  return c;
end;
$$;

-- Hosts of the circle, moderators and admins can add people by Account Number.
create function public.add_circle_member(p_circle uuid, p_account_number text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  if not (public.is_circle_host(p_circle) or public.is_moderator_or_admin()) then
    raise exception 'only hosts can add members' using errcode = '42501';
  end if;
  select id into target from public.accounts
  where account_number = upper(regexp_replace(p_account_number, '[^A-Za-z0-9]', '', 'g'))
    and status = 'active';
  if not found then
    raise exception 'No active account with that Account Number.' using errcode = 'P0002';
  end if;
  insert into public.circle_members (circle_id, account_id)
  values (p_circle, target)
  on conflict do nothing;
  insert into public.audit_log (actor_id, target_id, action, details)
  values (auth.uid(), target, 'circle_member_added', jsonb_build_object('circle_id', p_circle));
  return target;
end;
$$;

-- Leave yourself, or (host/moderator/admin) remove someone else.
create function public.remove_circle_member(p_circle uuid, p_account uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_account <> auth.uid()
     and not (public.is_circle_host(p_circle) or public.is_moderator_or_admin()) then
    raise exception 'only hosts can remove members' using errcode = '42501';
  end if;
  delete from public.circle_members where circle_id = p_circle and account_id = p_account;
  if p_account <> auth.uid() then
    insert into public.audit_log (actor_id, target_id, action, details)
    values (auth.uid(), p_account, 'circle_member_removed', jsonb_build_object('circle_id', p_circle));
  end if;
end;
$$;

-- Server time, so unread counts don't depend on the phone's clock.
create function public.mark_circle_read(p_circle uuid)
returns void language sql security definer set search_path = '' as $$
  update public.circle_members set last_read_at = now()
  where circle_id = p_circle and account_id = auth.uid();
$$;

-- Sender removes their own message; hosts, moderators and admins remove any.
create function public.delete_message(p_message bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  select circle_id, sender_id into m from public.messages
  where id = p_message and deleted_at is null;
  if not found then return; end if;
  if not (m.sender_id = auth.uid() and public.is_circle_member(m.circle_id))
     and not public.is_circle_host(m.circle_id)
     and not public.is_moderator_or_admin() then
    raise exception 'you cannot remove this message' using errcode = '42501';
  end if;
  update public.messages set body = '', deleted_at = now(), deleted_by = auth.uid()
  where id = p_message;
  if m.sender_id <> auth.uid() then
    insert into public.audit_log (actor_id, target_id, action, details)
    values (auth.uid(), m.sender_id, 'message_removed',
            jsonb_build_object('circle_id', m.circle_id, 'message_id', p_message));
  end if;
end;
$$;

-- Inbox: my circles with last message and unread count, newest activity first.
create function public.my_circles()
returns table (
  id uuid, name text, description text, kind public.circle_kind,
  my_role public.circle_member_role, member_count bigint,
  last_body text, last_sender_name text, last_deleted boolean, last_at timestamptz,
  unread bigint
)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.description, c.kind, me.role,
         (select count(*) from public.circle_members x where x.circle_id = c.id),
         lm.body, lm.sender_name, lm.deleted_at is not null, lm.created_at,
         (select count(*) from public.messages u
           where u.circle_id = c.id and u.created_at > me.last_read_at
             and u.sender_id <> auth.uid() and u.deleted_at is null)
  from public.circle_members me
  join public.circles c on c.id = me.circle_id and c.archived_at is null
  left join lateral (
    select m.body, m.created_at, m.deleted_at,
           coalesce(nullif(p.display_name, ''), case when a.status = 'deleted' then 'Former member' else 'Member' end) as sender_name
    from public.messages m
    join public.accounts a on a.id = m.sender_id
    left join public.profiles p on p.account_id = m.sender_id
    where m.circle_id = c.id
    order by m.created_at desc, m.id desc
    limit 1
  ) lm on true
  where me.account_id = auth.uid() and public.current_role_of_user() is not null
  order by coalesce(lm.created_at, c.created_at) desc;
$$;

-- Members list (for members of the circle, moderators and admins).
-- Account Numbers are shown only to hosts and staff.
create function public.circle_member_list(p_circle uuid)
returns table (account_id uuid, display_name text, role public.circle_member_role,
               account_number text, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.account_id,
         coalesce(nullif(p.display_name, ''), case when a.status = 'deleted' then 'Former member' else 'Member' end),
         m.role,
         case when public.is_circle_host(p_circle) or public.is_staff() then a.account_number end,
         m.joined_at
  from public.circle_members m
  join public.accounts a on a.id = m.account_id
  left join public.profiles p on p.account_id = m.account_id
  where m.circle_id = p_circle
    and (public.is_circle_member(p_circle) or public.is_moderator_or_admin())
  order by m.role, lower(coalesce(p.display_name, '')), m.joined_at;
$$;

-- Leaving the platform removes memberships (messages stay, as "Former member").
create or replace function public.tombstone_account(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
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
alter table public.circles        enable row level security;
alter table public.circle_members enable row level security;
alter table public.messages       enable row level security;

create policy circles_select on public.circles
  for select to authenticated
  using (public.is_circle_member(id) or public.is_moderator_or_admin());

-- Hosts edit name/description (column grant below).
create policy circles_update_host on public.circles
  for update to authenticated
  using (public.is_circle_host(id)) with check (public.is_circle_host(id));

create policy circle_members_select on public.circle_members
  for select to authenticated
  using (public.is_circle_member(circle_id) or public.is_moderator_or_admin());

create policy messages_select on public.messages
  for select to authenticated
  using (public.is_circle_member(circle_id) or public.is_moderator_or_admin());

create policy messages_insert_member on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_circle_member(circle_id)
              and exists (select 1 from public.circles c
                          where c.id = circle_id and c.archived_at is null));

revoke all on public.circles, public.circle_members, public.messages from anon;
revoke insert, update, delete on public.circles from authenticated;
grant update (name, description) on public.circles to authenticated;
revoke insert, update, delete on public.circle_members from authenticated;
revoke insert, update, delete on public.messages from authenticated;
grant insert (circle_id, body) on public.messages to authenticated;

revoke all on function
  public.create_circle(text, text, public.circle_kind), public.join_circle(text),
  public.add_circle_member(uuid, text), public.remove_circle_member(uuid, uuid),
  public.mark_circle_read(uuid), public.delete_message(bigint), public.my_circles(),
  public.circle_member_list(uuid), public.generate_join_code(), public.tombstone_account(uuid)
  from public, anon;
grant execute on function
  public.create_circle(text, text, public.circle_kind), public.join_circle(text),
  public.add_circle_member(uuid, text), public.remove_circle_member(uuid, uuid),
  public.mark_circle_read(uuid), public.delete_message(bigint), public.my_circles(),
  public.circle_member_list(uuid)
  to authenticated;
revoke all on function public.tombstone_account(uuid) from authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: stream new/removed messages and membership changes to the app.
-- (Realtime applies the RLS policies above to each subscriber.)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.circle_members;
  end if;
end $$;
