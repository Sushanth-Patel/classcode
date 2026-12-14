-- ClassCode — Supabase Schema, Single-Admin Approval Workflow, Traffic Monitor & Realtime
-- Run this in your Supabase Dashboard -> SQL Editor (idempotent).

-- 1. Single-admin allowlist table
-- Enforces at most ONE admin user via unique index on ((true)).
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  label text,
  created_at timestamptz not null default now()
);

create unique index if not exists admin_users_single_admin_idx
  on public.admin_users ((true));

alter table public.admin_users enable row level security;

revoke all on table public.admin_users from public, anon, authenticated;
grant select on table public.admin_users to authenticated;

drop policy if exists "Admins can view own admin record" on public.admin_users;
create policy "Admins can view own admin record"
  on public.admin_users
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Messages / shared code, text & picture table
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  title text constraint messages_title_length check (title is null or char_length(title) <= 200),
  content text not null default '',
  format text not null default 'markdown' constraint messages_format_check check (format in ('markdown', 'plain', 'code')),
  source_filename text constraint messages_filename_length check (source_filename is null or char_length(source_filename) <= 255),
  image_url text constraint messages_image_url_length check (image_url is null or char_length(image_url) <= 1000),
  image_path text constraint messages_image_path_length check (image_path is null or char_length(image_path) <= 500),
  is_pinned boolean not null default false,
  status text not null default 'pending' constraint messages_status_check check (status in ('pending', 'approved', 'rejected')),
  is_admin_post boolean not null default false,
  author_id uuid references auth.users(id) on delete set null default auth.uid(),
  author_name text constraint messages_author_name_length check (author_name is null or char_length(author_name) <= 120),
  admin_note text constraint messages_admin_note_length check (admin_note is null or char_length(admin_note) <= 500),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint messages_content_length check (
    char_length(content) <= 200000
    and (char_length(trim(content)) > 0 or image_url is not null)
  )
);

-- Upgrade path if messages already existed from an earlier version
alter table public.messages add column if not exists status text not null default 'approved';
alter table public.messages add column if not exists is_admin_post boolean not null default true;
alter table public.messages add column if not exists author_name text;
alter table public.messages add column if not exists admin_note text;
alter table public.messages add column if not exists reviewed_at timestamptz;
alter table public.messages add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.messages add column if not exists image_url text;
alter table public.messages add column if not exists image_path text;

-- Ensure new inserts default to 'pending' and false unless explicitly set by admin
alter table public.messages alter column status set default 'pending';
alter table public.messages alter column is_admin_post set default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_status_check'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_status_check check (status in ('pending', 'approved', 'rejected'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_author_name_length'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_author_name_length check (author_name is null or char_length(author_name) <= 120);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_admin_note_length'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_admin_note_length check (admin_note is null or char_length(admin_note) <= 500);
  end if;
end $$;

-- Indexes for feed ordering, pending queue, pinned spotlight, and FKs
create index if not exists messages_feed_order_idx
  on public.messages (created_at desc, id desc);

create index if not exists messages_approved_feed_idx
  on public.messages (id desc)
  where status = 'approved';

create index if not exists messages_pending_queue_idx
  on public.messages (created_at asc, id asc)
  where status = 'pending';

create index if not exists messages_pinned_idx
  on public.messages (created_at desc, id desc)
  where is_pinned = true and status = 'approved';

create index if not exists messages_author_id_idx
  on public.messages (author_id);

create index if not exists messages_reviewed_by_idx
  on public.messages (reviewed_by);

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
drop policy if exists "Public can read approved messages" on public.messages;
create policy "Public can read approved messages"
  on public.messages
  for select
  to anon
  using (status = 'approved');

drop policy if exists "Authenticated can read approved, own, or admin all" on public.messages;
create policy "Authenticated can read approved, own, or admin all"
  on public.messages
  for select
  to authenticated
  using (
    status = 'approved'
    or author_id = (select auth.uid())
    or exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Admins can insert messages" on public.messages;
drop policy if exists "Admins or registered users can insert messages" on public.messages;
create policy "Admins or registered users can insert messages"
  on public.messages
  for insert
  to authenticated
  with check (
    author_id = (select auth.uid())
    and (
      exists (
        select 1 from public.admin_users a
        where a.user_id = (select auth.uid())
      )
      or (
        status = 'pending'
        and is_admin_post = false
        and is_pinned = false
        and reviewed_at is null
        and reviewed_by is null
      )
    )
  );

drop policy if exists "Admins can update messages" on public.messages;
drop policy if exists "Admins or pending authors can update messages" on public.messages;
create policy "Admins or pending authors can update messages"
  on public.messages
  for update
  to authenticated
  using (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
    or (
      author_id = (select auth.uid())
      and status = 'pending'
    )
  )
  with check (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
    or (
      author_id = (select auth.uid())
      and status = 'pending'
      and is_admin_post = false
      and is_pinned = false
      and reviewed_at is null
      and reviewed_by is null
    )
  );

drop policy if exists "Admins can delete messages" on public.messages;
drop policy if exists "Admins or pending authors can delete messages" on public.messages;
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

-- 4b. Private admin username/password credentials (bcrypt via pgcrypto)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.admin_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  admin_email text not null unique,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

create unique index if not exists admin_credentials_single_idx
  on private.admin_credentials ((true));

revoke all on table private.admin_credentials from public, anon, authenticated;
grant select, insert, update, delete on table private.admin_credentials to service_role;

create or replace function public.verify_admin_login(p_identifier text, p_password text)
returns table (
  user_id uuid,
  admin_email text,
  username text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  select c.user_id, c.admin_email, c.username
  from private.admin_credentials c
  join public.admin_users a on a.user_id = c.user_id
  where (
    lower(trim(p_identifier)) = lower(c.username)
    or lower(trim(p_identifier)) = lower(c.admin_email)
  )
  and c.password_hash = extensions.crypt(p_password, c.password_hash);
end;
$$;

revoke all on function public.verify_admin_login(text, text) from public, anon, authenticated;
grant execute on function public.verify_admin_login(text, text) to service_role;

create or replace function public.change_admin_password(
  p_user_id uuid,
  p_old_password text,
  p_new_password text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated int;
begin
  if p_new_password is null or char_length(p_new_password) < 4 or char_length(p_new_password) > 128 then
    return false;
  end if;

  update private.admin_credentials c
  set
    password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf', 10)),
    updated_at = now()
  where c.user_id = p_user_id
    and exists (select 1 from public.admin_users a where a.user_id = p_user_id)
    and c.password_hash = extensions.crypt(p_old_password, c.password_hash);

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

revoke all on function public.change_admin_password(uuid, text, text) from public, anon, authenticated;
grant execute on function public.change_admin_password(uuid, text, text) to service_role;

-- 5. Atomic single-spotlight pin helper (only approved posts can be pinned)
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

    update public.messages
    set is_pinned = true
    where id = target_id and status = 'approved';
  else
    update public.messages
    set is_pinned = false
    where id = target_id;
  end if;
end;
$$;

revoke all on function public.set_message_pin(bigint, boolean) from public, anon;
grant execute on function public.set_message_pin(bigint, boolean) to authenticated;

-- 6. Traffic monitoring table + aggregated daily/monthly stats RPC
create table if not exists public.page_visits (
  id bigint generated always as identity primary key,
  visit_path text not null default '/' constraint page_visits_path_check check (char_length(visit_path) > 0 and char_length(visit_path) <= 120),
  visitor_key text not null constraint page_visits_visitor_check check (char_length(visitor_key) between 8 and 80),
  visited_at timestamptz not null default now()
);

create index if not exists page_visits_visited_at_idx
  on public.page_visits (visited_at desc);

create index if not exists page_visits_visitor_day_idx
  on public.page_visits (visited_at desc, visitor_key);

revoke all on table public.page_visits from public, anon, authenticated;
grant insert on table public.page_visits to anon, authenticated;
grant select on table public.page_visits to authenticated;
grant usage, select on sequence public.page_visits_id_seq to anon, authenticated;

alter table public.page_visits enable row level security;

drop policy if exists "Anyone can record page visit" on public.page_visits;
create policy "Anyone can record page visit"
  on public.page_visits
  for insert
  to anon, authenticated
  with check (
    char_length(visit_path) > 0
    and char_length(visit_path) <= 120
    and char_length(visitor_key) between 8 and 80
  );

drop policy if exists "Only admin can read page visits" on public.page_visits;
create policy "Only admin can read page visits"
  on public.page_visits
  for select
  to authenticated
  using (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

create or replace function public.get_traffic_stats(days_back int default 30, months_back int default 12)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_days int := least(greatest(coalesce(days_back, 30), 1), 90);
  v_months int := least(greatest(coalesce(months_back, 12), 1), 24);
  v_today_visits bigint;
  v_today_unique bigint;
  v_month_visits bigint;
  v_month_unique bigint;
  v_total_visits bigint;
  v_total_unique bigint;
  v_daily jsonb;
  v_monthly jsonb;
  v_recent jsonb;
begin
  if not exists (
    select 1 from public.admin_users a
    where a.user_id = (select auth.uid())
  ) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  select
    count(*),
    count(distinct visitor_key)
  into v_today_visits, v_today_unique
  from public.page_visits
  where visited_at >= date_trunc('day', now() at time zone 'utc');

  select
    count(*),
    count(distinct visitor_key)
  into v_month_visits, v_month_unique
  from public.page_visits
  where visited_at >= date_trunc('month', now() at time zone 'utc');

  select
    count(*),
    count(distinct visitor_key)
  into v_total_visits, v_total_unique
  from public.page_visits;

  select coalesce(jsonb_agg(row_to_json(d) order by d.day), '[]'::jsonb)
  into v_daily
  from (
    select
      to_char(gs.day, 'YYYY-MM-DD') as day,
      coalesce(v.visits, 0) as visits,
      coalesce(v.unique_visitors, 0) as unique_visitors
    from generate_series(
      (date_trunc('day', now() at time zone 'utc') - ((v_days - 1) || ' days')::interval)::date,
      (date_trunc('day', now() at time zone 'utc'))::date,
      interval '1 day'
    ) as gs(day)
    left join (
      select
        (visited_at at time zone 'utc')::date as day,
        count(*) as visits,
        count(distinct visitor_key) as unique_visitors
      from public.page_visits
      where visited_at >= date_trunc('day', now() at time zone 'utc') - ((v_days - 1) || ' days')::interval
      group by 1
    ) v on v.day = gs.day
  ) d;

  select coalesce(jsonb_agg(row_to_json(m) order by m.month), '[]'::jsonb)
  into v_monthly
  from (
    select
      to_char(gs.month_start, 'YYYY-MM') as month,
      coalesce(v.visits, 0) as visits,
      coalesce(v.unique_visitors, 0) as unique_visitors
    from generate_series(
      (date_trunc('month', now() at time zone 'utc') - ((v_months - 1) || ' months')::interval)::date,
      (date_trunc('month', now() at time zone 'utc'))::date,
      interval '1 month'
    ) as gs(month_start)
    left join (
      select
        date_trunc('month', visited_at at time zone 'utc')::date as month_start,
        count(*) as visits,
        count(distinct visitor_key) as unique_visitors
      from public.page_visits
      where visited_at >= date_trunc('month', now() at time zone 'utc') - ((v_months - 1) || ' months')::interval
      group by 1
    ) v on v.month_start = gs.month_start
  ) m;

  select coalesce(jsonb_agg(row_to_json(r) order by r.id desc), '[]'::jsonb)
  into v_recent
  from (
    select
      id,
      visit_path,
      left(visitor_key, 8) as visitor_tag,
      visited_at
    from public.page_visits
    order by id desc
    limit 15
  ) r;

  return jsonb_build_object(
    'today_visits', v_today_visits,
    'today_unique', v_today_unique,
    'month_visits', v_month_visits,
    'month_unique', v_month_unique,
    'total_visits', v_total_visits,
    'total_unique', v_total_unique,
    'daily', v_daily,
    'monthly', v_monthly,
    'recent_visits', v_recent
  );
end;
$$;

revoke all on function public.get_traffic_stats(int, int) from public, anon;
grant execute on function public.get_traffic_stats(int, int) to authenticated;

-- 6b. Storage bucket for post images (5 MB limit, PNG/JPEG/WEBP/GIF)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-images',
  'post-images',
  true,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can upload post images to own folder" on storage.objects;
create policy "Users can upload post images to own folder"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'post-images'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );

drop policy if exists "Users or admin can read own storage metadata" on storage.objects;
create policy "Users or admin can read own storage metadata"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'post-images'
    and (
      (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
      or exists (
        select 1 from public.admin_users a
        where a.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists "Users can update own post images" on storage.objects;
create policy "Users can update own post images"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'post-images'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  )
  with check (
    bucket_id = 'post-images'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );

drop policy if exists "Admin can delete post images" on storage.objects;
create policy "Admin can delete post images"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'post-images'
    and exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

-- 7. Enable Realtime Postgres Changes for public.messages and public.page_visits
alter table public.messages replica identity full;
alter table public.page_visits replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'page_visits'
  ) then
    alter publication supabase_realtime add table public.page_visits;
  end if;
end
$$;

-- 8. Anonymous Chat + Emoji Reactions + Strong Profanity Moderation
create or replace function public.contains_abusive_language(input_text text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $fn$
declare
  v_clean text;
  v_leet text;
  v_compact text;
begin
  if input_text is null then
    return false;
  end if;

  v_clean := lower(regexp_replace(input_text, E'[\u200B-\u200D\uFEFF]', '', 'g'));
  v_leet := translate(v_clean, '013457@$!', 'oieastasi');

  if v_leet ~* '\y(f+[\W_]*[u*]+[\W_]*c+[\W_]*k+|s+[\W_]*h+[\W_]*[i*]+[\W_]*t+|b+[\W_]*[i*]+[\W_]*t+[\W_]*c+[\W_]*h+|c+[\W_]*[u*]+[\W_]*n+[\W_]*t+|a+[\W_]*s+[\W_]*s+[\W_]*h+[\W_]*o+[\W_]*l+[\W_]*e+|a+[\W_]*s+[\W_]*s+|d+[\W_]*i+[\W_]*c+[\W_]*k+|c+[\W_]*o+[\W_]*c+[\W_]*k+|p+[\W_]*u+[\W_]*s+[\W_]*s+[\W_]*y+|w+[\W_]*h+[\W_]*o+[\W_]*r+[\W_]*e+|s+[\W_]*l+[\W_]*u+[\W_]*t+|b+[\W_]*a+[\W_]*s+[\W_]*t+[\W_]*a+[\W_]*r+[\W_]*d+|f+[\W_]*a+[\W_]*g+(g+[\W_]*o+[\W_]*t+)?|n+[\W_]*i+[\W_]*g+(g+[\W_]*[ea]+)+|r+[\W_]*e+[\W_]*t+[\W_]*a+[\W_]*r+[\W_]*d+|w+[\W_]*a+[\W_]*n+[\W_]*k+[\W_]*e+[\W_]*r+|t+[\W_]*w+[\W_]*a+[\W_]*t+|m+[\W_]*o+[\W_]*t+[\W_]*h+[\W_]*e+[\W_]*r+[\W_]*f+[\W_]*[u*]+[\W_]*c+[\W_]*k+|c+[\W_]*h+[\W_]*u+[\W_]*t+[\W_]*i+[\W_]*y+[\W_]*a+|m+[\W_]*a+[\W_]*d+[\W_]*a+[\W_]*r+[\W_]*c+[\W_]*h+[\W_]*o+[\W_]*d+|b+[\W_]*h+[\W_]*e+[\W_]*n+[\W_]*c+[\W_]*h+[\W_]*o+[\W_]*d+|b+[\W_]*e+[\W_]*h+[\W_]*e+[\W_]*n+[\W_]*c+[\W_]*h+[\W_]*o+[\W_]*d+|b+[\W_]*h+[\W_]*o+[\W_]*s+[\W_]*d+[\W_]*i+[\W_]*k+[\W_]*e+|g+[\W_]*a+[\W_]*n+[\W_]*d+[\W_]*u+|h+[\W_]*a+[\W_]*r+[\W_]*a+[\W_]*m+[\W_]*i+|k+[\W_]*a+[\W_]*m+[\W_]*i+[\W_]*n+[\W_]*a+|r+[\W_]*a+[\W_]*n+[\W_]*d+[\W_]*i+|l+[\W_]*a+[\W_]*[uv]+[\W_]*d+[\W_]*a+)\y' then
    return true;
  end if;

  v_compact := regexp_replace(v_leet, '[^a-z]', '', 'g');
  v_compact := regexp_replace(v_compact, '(.)\1{2,}', '\1', 'g');

  if v_compact ~* '(fuck|bitch|asshole|motherfucker|dickhead|shithead|bullshit|dumbass|jackass|faggot|nigger|madarchod|bhenchod|behenchod|chutiya|bhosdike)' then
    return true;
  end if;

  return false;
end;
$fn$;

grant execute on function public.contains_abusive_language(text) to anon, authenticated;

create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  nickname text not null constraint chat_messages_nickname_len check (char_length(trim(nickname)) between 2 and 60),
  body text not null constraint chat_messages_body_len check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_id_desc_idx
  on public.chat_messages (id desc);

create index if not exists chat_messages_user_id_idx
  on public.chat_messages (user_id);

create or replace function public.enforce_chat_moderation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $trg$
begin
  new.nickname := trim(new.nickname);
  new.body := trim(new.body);

  if char_length(new.nickname) < 2 or char_length(new.nickname) > 60 then
    raise exception 'Display name must be between 2 and 60 characters.'
      using errcode = '22023';
  end if;

  if public.contains_abusive_language(new.nickname) or public.contains_abusive_language(new.body) then
    raise exception 'Abusive or inappropriate words are not allowed in chat.'
      using errcode = '22023';
  end if;

  return new;
end;
$trg$;

drop trigger if exists check_chat_messages_moderation on public.chat_messages;
create trigger check_chat_messages_moderation
  before insert or update on public.chat_messages
  for each row
  execute function public.enforce_chat_moderation();

revoke all on table public.chat_messages from public, anon, authenticated;
grant select, insert, delete on table public.chat_messages to authenticated;
revoke all on sequence public.chat_messages_id_seq from public, anon;
grant usage, select on sequence public.chat_messages_id_seq to authenticated;

alter table public.chat_messages enable row level security;

drop policy if exists "Authenticated users can read chat messages" on public.chat_messages;
create policy "Authenticated users can read chat messages"
  on public.chat_messages
  for select
  to authenticated
  using (true);

drop policy if exists "Authenticated users can post respectful chat messages" on public.chat_messages;
create policy "Authenticated users can post respectful chat messages"
  on public.chat_messages
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and char_length(trim(nickname)) between 2 and 60
    and char_length(trim(body)) between 1 and 1000
  );

drop policy if exists "Only admin can delete chat messages" on public.chat_messages;
create policy "Only admin can delete chat messages"
  on public.chat_messages
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

create table if not exists public.chat_reactions (
  id bigint generated always as identity primary key,
  message_id bigint not null references public.chat_messages(id) on delete cascade,
  emoji text not null constraint chat_reactions_emoji_check check (emoji in ('👍', '❤️', '🔥', '👏', '😂', '💡')),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  reactor_name text not null constraint chat_reactions_reactor_len check (char_length(trim(reactor_name)) between 2 and 60),
  created_at timestamptz not null default now(),
  constraint chat_reactions_one_per_user unique (message_id, user_id)
);

create index if not exists chat_reactions_message_id_idx
  on public.chat_reactions (message_id);

create index if not exists chat_reactions_order_idx
  on public.chat_reactions (message_id, created_at asc, id asc);

create index if not exists chat_reactions_user_id_idx
  on public.chat_reactions (user_id);

create or replace function public.enforce_chat_reaction_moderation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $trg$
begin
  new.reactor_name := trim(new.reactor_name);
  if char_length(new.reactor_name) < 2 or char_length(new.reactor_name) > 60 then
    raise exception 'Reaction name must be between 2 and 60 characters.'
      using errcode = '22023';
  end if;
  if public.contains_abusive_language(new.reactor_name) then
    raise exception 'Abusive or inappropriate words are not allowed in reaction names.'
      using errcode = '22023';
  end if;
  return new;
end;
$trg$;

drop trigger if exists check_chat_reactions_moderation on public.chat_reactions;
create trigger check_chat_reactions_moderation
  before insert or update on public.chat_reactions
  for each row
  execute function public.enforce_chat_reaction_moderation();

revoke all on table public.chat_reactions from public, anon, authenticated;
grant select, insert, delete on table public.chat_reactions to authenticated;
revoke all on sequence public.chat_reactions_id_seq from public, anon;
grant usage, select on sequence public.chat_reactions_id_seq to authenticated;

alter table public.chat_reactions enable row level security;

drop policy if exists "Authenticated users can read chat reactions" on public.chat_reactions;
create policy "Authenticated users can read chat reactions"
  on public.chat_reactions
  for select
  to authenticated
  using (true);

drop policy if exists "Authenticated users can add chat reactions" on public.chat_reactions;
create policy "Authenticated users can add chat reactions"
  on public.chat_reactions
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and emoji in ('👍', '❤️', '🔥', '👏', '😂', '💡')
    and char_length(trim(reactor_name)) between 2 and 60
  );

drop policy if exists "Users or admin can remove chat reactions" on public.chat_reactions;
create policy "Users or admin can remove chat reactions"
  on public.chat_reactions
  for delete
  to authenticated
  using (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

create or replace function public.set_chat_reaction(
  target_message_id bigint,
  target_emoji text,
  target_reactor_name text
)
returns text
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_user_id uuid := (select auth.uid());
  v_existing_emoji text;
  v_clean_name text := trim(coalesce(target_reactor_name, ''));
begin
  if v_user_id is null then
    raise exception 'Login required to react in chat.' using errcode = '42501';
  end if;
  if target_emoji not in ('👍', '❤️', '🔥', '👏', '😂', '💡') then
    raise exception 'Invalid emoji reaction.' using errcode = '22023';
  end if;
  if char_length(v_clean_name) < 2 or char_length(v_clean_name) > 60 then
    raise exception 'Username must be between 2 and 60 characters.' using errcode = '22023';
  end if;
  if public.contains_abusive_language(v_clean_name) then
    raise exception 'Abusive or inappropriate words are not allowed.' using errcode = '22023';
  end if;

  select emoji into v_existing_emoji
  from public.chat_reactions
  where message_id = target_message_id
    and user_id = v_user_id;

  delete from public.chat_reactions
  where message_id = target_message_id
    and user_id = v_user_id;

  if v_existing_emoji is not null and v_existing_emoji = target_emoji then
    return 'removed';
  end if;

  insert into public.chat_reactions (message_id, emoji, user_id, reactor_name)
  values (target_message_id, target_emoji, v_user_id, v_clean_name);

  return case when v_existing_emoji is null then 'added' else 'switched' end;
end;
$fn$;

revoke all on function public.set_chat_reaction(bigint, text, text) from public, anon;
grant execute on function public.set_chat_reaction(bigint, text, text) to authenticated;

alter table public.chat_messages replica identity full;
alter table public.chat_reactions replica identity full;

do $pub$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages'
  ) then
    alter publication supabase_realtime add table public.chat_messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_reactions'
  ) then
    alter publication supabase_realtime add table public.chat_reactions;
  end if;
end
$pub$;
