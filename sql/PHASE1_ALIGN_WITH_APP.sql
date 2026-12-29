-- =============================================================================
-- Stude-Co Phase 1 — Align web schema with Android app contracts
-- Idempotent. Safe to run on an existing production project.
--
-- Goals:
--   1. post_likes: id + reaction + UNIQUE(post_id, user_id)
--   2. post_bookmarks: id + UNIQUE(post_id, user_id) if missing
--   3. profiles: dual privacy (is_public + is_profile_private), country default
--   4. Keep RLS using is_public; keep app writing is_profile_private
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. post_likes — canonical shape used by Android + web
-- -----------------------------------------------------------------------------
create table if not exists public.post_likes (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction text default 'like',
  created_at timestamptz default now()
);

-- Add missing columns on older composite-key tables
alter table public.post_likes add column if not exists id uuid default gen_random_uuid();
alter table public.post_likes add column if not exists reaction text default 'like';
alter table public.post_likes add column if not exists created_at timestamptz default now();

-- Backfill id where null (older rows)
update public.post_likes set id = gen_random_uuid() where id is null;

-- Prefer a stable unique pair so toggle works the same on web and app
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'post_likes_post_user_unique'
      and conrelid = 'public.post_likes'::regclass
  ) then
    begin
      alter table public.post_likes
        add constraint post_likes_post_user_unique unique (post_id, user_id);
    exception when others then
      -- Duplicates may exist; leave unique for a later cleanup pass
      raise notice 'Could not add post_likes unique(post_id,user_id): %', sqlerrm;
    end;
  end if;
end $$;

-- Primary key: if table still has only composite PK, leave it; app also works with id PK
do $$
begin
  -- Ensure id is not null going forward
  alter table public.post_likes alter column id set default gen_random_uuid();
exception when others then null;
end $$;

create index if not exists idx_post_likes_user on public.post_likes (user_id);
create index if not exists idx_post_likes_post on public.post_likes (post_id);

-- -----------------------------------------------------------------------------
-- 2. post_bookmarks — same id + unique pattern
-- -----------------------------------------------------------------------------
create table if not exists public.post_bookmarks (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz default now()
);

alter table public.post_bookmarks add column if not exists id uuid default gen_random_uuid();
alter table public.post_bookmarks add column if not exists created_at timestamptz default now();
update public.post_bookmarks set id = gen_random_uuid() where id is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'post_bookmarks_post_user_unique'
      and conrelid = 'public.post_bookmarks'::regclass
  ) then
    begin
      alter table public.post_bookmarks
        add constraint post_bookmarks_post_user_unique unique (post_id, user_id);
    exception when others then
      raise notice 'Could not add post_bookmarks unique: %', sqlerrm;
    end;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 3. profiles — dual privacy columns + country normalisation helpers
-- -----------------------------------------------------------------------------
alter table public.profiles add column if not exists is_public boolean default true;
alter table public.profiles add column if not exists is_profile_private boolean default false;
alter table public.profiles add column if not exists show_email_on_profile boolean default false;
alter table public.profiles add column if not exists suspended_reason text;
alter table public.profiles add column if not exists ai_bonus_quota integer default 0;
alter table public.profiles add column if not exists country text default 'Malawi';

-- Sync privacy columns both directions (best-effort backfill)
update public.profiles
set is_profile_private = (coalesce(is_public, true) = false)
where is_profile_private is distinct from (coalesce(is_public, true) = false);

update public.profiles
set is_public = (coalesce(is_profile_private, false) = false)
where is_public is distinct from (coalesce(is_profile_private, false) = false);

-- Normalise common country codes to display name used by the app
update public.profiles set country = 'Malawi' where country in ('MW', 'mw', 'Malawi ');
update public.profiles set country = 'Malawi' where country is null or trim(country) = '';

-- Trigger: keep is_public and is_profile_private in sync on write
create or replace function public.sync_profile_privacy_columns()
returns trigger
language plpgsql
as $$
begin
  -- If client sent is_public, derive is_profile_private
  if tg_op = 'UPDATE' and new.is_public is distinct from old.is_public then
    new.is_profile_private := (coalesce(new.is_public, true) = false);
  elsif tg_op = 'UPDATE' and new.is_profile_private is distinct from old.is_profile_private then
    new.is_public := (coalesce(new.is_profile_private, false) = false);
  elsif tg_op = 'INSERT' then
    if new.is_public is not null and new.is_profile_private is null then
      new.is_profile_private := (coalesce(new.is_public, true) = false);
    elsif new.is_profile_private is not null and new.is_public is null then
      new.is_public := (coalesce(new.is_profile_private, false) = false);
    else
      new.is_public := coalesce(new.is_public, true);
      new.is_profile_private := coalesce(new.is_profile_private, false);
      -- Prefer is_public if both set inconsistently
      if new.is_public is not null then
        new.is_profile_private := (new.is_public = false);
      end if;
    end if;
  end if;

  if new.country is null or trim(new.country) = '' or upper(new.country) = 'MW' then
    new.country := 'Malawi';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_profile_privacy on public.profiles;
create trigger trg_sync_profile_privacy
  before insert or update on public.profiles
  for each row execute function public.sync_profile_privacy_columns();

-- -----------------------------------------------------------------------------
-- 4. Ensure app_config global row exists (admin control plane source of truth)
-- -----------------------------------------------------------------------------
create table if not exists public.app_config (
  id text primary key default 'global',
  maintenance_mode boolean not null default false,
  maintenance_message text default '',
  min_supported_version_code integer default 1,
  force_update_message text default '',
  platform_track_mode text default 'both',
  global_announcement_enabled boolean not null default false,
  global_announcement_title text default '',
  global_announcement_body text default '',
  global_announcement_cta_url text default '',
  allow_uploads boolean not null default true,
  allow_post_image_uploads boolean not null default true,
  allow_study_hub_uploads boolean not null default true,
  allow_chat_attachments boolean not null default true,
  allow_create_post boolean not null default true,
  allow_post_opportunity boolean not null default true,
  allow_create_listing boolean not null default true,
  allow_create_community boolean not null default true,
  allow_comments boolean not null default true,
  allow_registration boolean not null default true,
  feature_ai_tutor boolean not null default true,
  feature_marketplace boolean not null default true,
  feature_opportunities boolean not null default true,
  feature_study_hub boolean not null default true,
  feature_communities boolean not null default true,
  feature_messaging boolean not null default true,
  feature_planner boolean not null default true,
  show_notifications_tab boolean not null default true,
  allow_push_notifications boolean not null default true,
  allow_in_app_notifications boolean not null default true,
  updated_at timestamptz default now()
);

insert into public.app_config (id)
values ('global')
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- 5. Realtime publication (best-effort)
-- -----------------------------------------------------------------------------
do $$
begin
  begin
    execute 'alter publication supabase_realtime add table public.post_likes';
  exception when others then null;
  end;
  begin
    execute 'alter publication supabase_realtime add table public.post_bookmarks';
  exception when others then null;
  end;
  begin
    execute 'alter publication supabase_realtime add table public.app_config';
  exception when others then null;
  end;
  begin
    execute 'alter publication supabase_realtime add table public.profiles';
  exception when others then null;
  end;
end $$;

-- -----------------------------------------------------------------------------
-- 6. Verification notice
-- -----------------------------------------------------------------------------
do $$
begin
  raise notice 'PHASE1_ALIGN_WITH_APP applied. Verify: post_likes has reaction + unique(post_id,user_id); profiles has is_public + is_profile_private; app_config global row exists.';
end $$;
