-- Text Viewer — Supabase Schema, RLS Policies, and Realtime Configuration
-- Run this once in your Supabase Dashboard -> SQL Editor.
-- Safe to re-run (idempotent).

-- 1. Admin allowlist table
-- Only users listed here can publish, edit, pin, or delete messages.
-- Public signups (even if enabled in Auth settings) cannot write to this table.
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  label text,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

revoke all on table public.admin_users from public, anon, authenticated;
grant select on table public.admin_users to authenticated;

drop policy if exists "Admins can view own admin record" on public.admin_users;
create policy "Admins can view own admin record"
  on public.admin_users
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Messages table
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  title text constraint messages_title_length check (title is null or char_length(title) <= 200),
  content text not null constraint messages_content_length check (char_length(trim(content)) > 0 and char_length(content) <= 200000),
  format text not null default 'markdown' constraint messages_format_check check (format in ('markdown', 'plain', 'code')),
  source_filename text constraint messages_filename_length check (source_filename is null or char_length(source_filename) <= 255),
  is_pinned boolean not null default false,
  author_id uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes for feed ordering, pinned spotlight lookup, and author FK
create index if not exists messages_feed_order_idx
  on public.messages (created_at desc, id desc);

create index if not exists messages_pinned_idx
  on public.messages (created_at desc, id desc)
  where is_pinned = true;

create index if not exists messages_author_id_idx
  on public.messages (author_id);

-- 3. Automatic updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_messages_updated_at on public.messages;
create trigger set_messages_updated_at
  before update on public.messages
  for each row
  execute function public.set_updated_at();

-- 4. Explicit Data API grants and Row Level Security on messages
grant usage on schema public to anon, authenticated;

revoke all on table public.messages from public, anon, authenticated;
grant select on table public.messages to anon, authenticated;
grant insert, update, delete on table public.messages to authenticated;
grant usage, select on sequence public.messages_id_seq to authenticated;

alter table public.messages enable row level security;

drop policy if exists "Public can read messages" on public.messages;
create policy "Public can read messages"
  on public.messages
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Admins can insert messages" on public.messages;
create policy "Admins can insert messages"
  on public.messages
  for insert
  to authenticated
  with check (
    author_id = (select auth.uid())
    and exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Admins can update messages" on public.messages;
create policy "Admins can update messages"
  on public.messages
  for update
  to authenticated
  using (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Admins can delete messages" on public.messages;
create policy "Admins can delete messages"
  on public.messages
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

-- 5. Atomic single-spotlight pin helper (SECURITY INVOKER; respects RLS)
create or replace function public.set_message_pin(target_id bigint, should_pin boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.admin_users a
    where a.user_id = (select auth.uid())
  ) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  if should_pin then
    update public.messages
    set is_pinned = false
    where is_pinned = true and id <> target_id;
  end if;

  update public.messages
  set is_pinned = should_pin
  where id = target_id;
end;
$$;

revoke all on function public.set_message_pin(bigint, boolean) from public, anon;
grant execute on function public.set_message_pin(bigint, boolean) to authenticated;

-- 6. Enable Realtime Postgres Changes for public.messages
alter table public.messages replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end
$$;

-- =============================================================================
-- NEXT STEP: Add your Admin User!
-- 1. Go to Supabase Dashboard -> Authentication -> Users -> Add user -> Create new user
-- 2. Replace the email below and run this snippet in the SQL Editor:
--
-- insert into public.admin_users (user_id, label)
-- select id, email from auth.users
-- where email = 'your-admin@example.com'
-- on conflict (user_id) do nothing;
-- =============================================================================
