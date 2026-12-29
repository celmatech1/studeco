-- ============================================================================
-- Stude-Co PRODUCTION_SCHEMA.sql
-- Single consolidated, idempotent schema for a fresh Supabase project
-- OR safe re-run on an existing project (uses IF NOT EXISTS / drop policy if exists).
--
-- HOW TO APPLY
-- 1. Open Supabase → SQL Editor
-- 2. Paste this entire file and Run
-- 3. Dashboard → Database → Publications → enable Realtime for:
--      profiles, feature_flags, notifications, messages, posts
-- 4. Storage → create public bucket "avatars" (or run storage policies section)
-- 5. Auth → set Site URL + Redirect URLs for your domain
--
-- Generated for Stude-Co 1.0 production (phases 0–8 + web push + admin live)
-- ============================================================================

create extension if not exists "pgcrypto";


-- ##### BEGIN schema.sql #####
-- =========================================================
-- StudeCo Database Schema (run once in Supabase SQL Editor)
-- =========================================================

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- ---------- PROFILES (extends auth.users) ----------
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  full_name text not null,
  email text,
  education_level text check (education_level in ('secondary', 'university')),
  country text default 'MW',
  institution text,
  programme text,
  bio text,
  avatar_url text,
  plan text default 'free',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, full_name, email, education_level, country, institution, programme, plan)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.email,
    coalesce(new.raw_user_meta_data->>'education_level', 'university'),
    coalesce(new.raw_user_meta_data->>'country', 'MW'),
    coalesce(new.raw_user_meta_data->>'institution', 'other'),
    coalesce(new.raw_user_meta_data->>'programme', ''),
    coalesce(new.raw_user_meta_data->>'plan', 'free')
  );
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------- POSTS (academic feed) ----------
create table if not exists public.posts (
  id uuid default uuid_generate_v4() primary key,
  author_id uuid references public.profiles(id) on delete cascade not null,
  institution text,
  content text not null,
  post_type text default 'discussion' check (post_type in ('discussion', 'question', 'announcement', 'resource', 'opportunity')),
  likes_count int default 0,
  comments_count int default 0,
  created_at timestamptz default now()
);

create table if not exists public.post_likes (
  post_id uuid references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (post_id, user_id)
);

create table if not exists public.post_comments (
  id uuid default uuid_generate_v4() primary key,
  post_id uuid references public.posts(id) on delete cascade not null,
  author_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  created_at timestamptz default now()
);

-- ---------- GROUPS / COMMUNITIES ----------
create table if not exists public.groups (
  id uuid default uuid_generate_v4() primary key,
  name text not null,
  description text,
  institution text,
  group_type text default 'study' check (group_type in ('institution', 'programme', 'subject', 'study', 'project')),
  is_private boolean default false,
  created_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

create table if not exists public.group_members (
  group_id uuid references public.groups(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  role text default 'member',
  joined_at timestamptz default now(),
  primary key (group_id, user_id)
);

-- ---------- MESSAGES ----------
create table if not exists public.conversations (
  id uuid default uuid_generate_v4() primary key,
  is_group boolean default false,
  title text,
  created_at timestamptz default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid default uuid_generate_v4() primary key,
  conversation_id uuid references public.conversations(id) on delete cascade not null,
  sender_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  created_at timestamptz default now()
);

-- ---------- MARKETPLACE ----------
create table if not exists public.marketplace_listings (
  id uuid default uuid_generate_v4() primary key,
  seller_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  description text,
  category text default 'other',
  price numeric(10,2) default 0,
  listing_type text default 'sale' check (listing_type in ('sale', 'rent', 'loan', 'free')),
  condition text default 'good',
  institution text,
  status text default 'available' check (status in ('available', 'reserved', 'sold', 'unavailable')),
  image_url text,
  created_at timestamptz default now()
);

-- ---------- RESOURCES ----------
create table if not exists public.resources (
  id uuid default uuid_generate_v4() primary key,
  uploader_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  description text,
  subject text,
  institution text,
  file_url text,
  file_type text,
  downloads int default 0,
  created_at timestamptz default now()
);

-- ---------- PLANNER / TASKS ----------
create table if not exists public.tasks (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  due_date date,
  completed boolean default false,
  created_at timestamptz default now()
);

-- ---------- OPPORTUNITIES (seeded) ----------
create table if not exists public.opportunities (
  id uuid default uuid_generate_v4() primary key,
  title text not null,
  description text,
  category text default 'event',
  institution text,
  deadline date,
  link text,
  created_at timestamptz default now()
);

-- Seed a few opportunities
insert into public.opportunities (title, description, category, institution, deadline) values
  ('Health Sciences Scholarship 2026', 'Open to Year 2–3 students. Strong academic record required.', 'scholarship', 'kuhes', current_date + 30),
  ('Campus Career Fair', 'Meet employers and NGOs. Register to receive a reminder.', 'event', null, current_date + 10),
  ('Anatomy Research Assistant', 'Short-term research assistant positions available.', 'research', 'kuhes', current_date + 21)
on conflict do nothing;

-- ---------- RLS POLICIES (basic – tighten for production) ----------
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_comments enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.marketplace_listings enable row level security;
alter table public.resources enable row level security;
alter table public.tasks enable row level security;
alter table public.opportunities enable row level security;

-- Profiles: public read, own update
create policy "Public profiles are viewable by everyone" on public.profiles for select using (true);
create policy "Users can update own profile" on public.profiles for update using (auth.uid() = id);

-- Posts: anyone authenticated can read/create
create policy "Anyone can view posts" on public.posts for select using (true);
create policy "Authenticated users can create posts" on public.posts for insert with check (auth.uid() = author_id);
create policy "Authors can delete own posts" on public.posts for delete using (auth.uid() = author_id);

create policy "Anyone can view likes" on public.post_likes for select using (true);
create policy "Users can like" on public.post_likes for insert with check (auth.uid() = user_id);
create policy "Users can unlike" on public.post_likes for delete using (auth.uid() = user_id);

create policy "Anyone can view comments" on public.post_comments for select using (true);
create policy "Users can comment" on public.post_comments for insert with check (auth.uid() = author_id);

-- Groups
create policy "Anyone can view groups" on public.groups for select using (true);
create policy "Authenticated can create groups" on public.groups for insert with check (auth.uid() = created_by);
create policy "Anyone can view members" on public.group_members for select using (true);
create policy "Users can join groups" on public.group_members for insert with check (auth.uid() = user_id);
create policy "Users can leave groups" on public.group_members for delete using (auth.uid() = user_id);

-- Marketplace
create policy "Anyone can view listings" on public.marketplace_listings for select using (true);
create policy "Users can create listings" on public.marketplace_listings for insert with check (auth.uid() = seller_id);
create policy "Sellers can update own listings" on public.marketplace_listings for update using (auth.uid() = seller_id);
create policy "Sellers can delete own listings" on public.marketplace_listings for delete using (auth.uid() = seller_id);

-- Resources
create policy "Anyone can view resources" on public.resources for select using (true);
create policy "Users can upload resources" on public.resources for insert with check (auth.uid() = uploader_id);

-- Tasks (private)
create policy "Users manage own tasks" on public.tasks for all using (auth.uid() = user_id);

-- Opportunities public
create policy "Anyone can view opportunities" on public.opportunities for select using (true);

-- Messages (simplified – members only)
create policy "Members can view conversations" on public.conversations for select using (
  exists (select 1 from public.conversation_members cm where cm.conversation_id = id and cm.user_id = auth.uid())
);
create policy "Authenticated can create conversations" on public.conversations for insert with check (true);
create policy "Members can view membership" on public.conversation_members for select using (true);
create policy "Users can join conversations" on public.conversation_members for insert with check (auth.uid() = user_id);
create policy "Members can view messages" on public.messages for select using (
  exists (select 1 from public.conversation_members cm where cm.conversation_id = conversation_id and cm.user_id = auth.uid())
);
create policy "Members can send messages" on public.messages for insert with check (auth.uid() = sender_id);

-- Indexes for performance
create index if not exists idx_posts_created on public.posts (created_at desc);
create index if not exists idx_posts_institution on public.posts (institution);
create index if not exists idx_messages_conversation on public.messages (conversation_id, created_at);
create index if not exists idx_listings_status on public.marketplace_listings (status);


-- ##### END schema.sql #####

-- ##### BEGIN schema-v2.sql #####
-- =========================================================
-- StudeCo Schema v2 – full features
-- Run AFTER original schema OR on a fresh project
-- =========================================================

create extension if not exists "uuid-ossp";

-- ---------- PROFILES (enhanced) ----------
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  full_name text not null default '',
  email text,
  education_level text check (education_level in ('secondary', 'university')),
  country text default 'MW',
  institution text,
  programme text,
  bio text default '',
  avatar_url text,
  age int,
  is_public boolean default true,
  last_seen timestamptz default now(),
  plan text default 'free',
  settings jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Add missing columns if table already exists
alter table public.profiles add column if not exists age int;
alter table public.profiles add column if not exists is_public boolean default true;
alter table public.profiles add column if not exists last_seen timestamptz default now();
alter table public.profiles add column if not exists settings jsonb default '{}'::jsonb;
alter table public.profiles add column if not exists bio text default '';
alter table public.profiles add column if not exists avatar_url text;

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, full_name, email, education_level, country, institution, programme, plan)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.email,
    coalesce(new.raw_user_meta_data->>'education_level', null),
    coalesce(new.raw_user_meta_data->>'country', 'MW'),
    coalesce(new.raw_user_meta_data->>'institution', null),
    coalesce(new.raw_user_meta_data->>'programme', ''),
    coalesce(new.raw_user_meta_data->>'plan', 'free')
  )
  on conflict (id) do update set
    full_name = coalesce(excluded.full_name, profiles.full_name),
    email = coalesce(excluded.email, profiles.email);
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------- POSTS ----------
create table if not exists public.posts (
  id uuid default uuid_generate_v4() primary key,
  author_id uuid references public.profiles(id) on delete cascade not null,
  institution text,
  education_level text,
  content text not null,
  post_type text default 'discussion',
  visibility text default 'institution' check (visibility in ('public', 'institution', 'programme')),
  programme text,
  likes_count int default 0,
  comments_count int default 0,
  group_id uuid,
  created_at timestamptz default now()
);

alter table public.posts add column if not exists visibility text default 'institution';
alter table public.posts add column if not exists education_level text;
alter table public.posts add column if not exists programme text;
alter table public.posts add column if not exists group_id uuid;
alter table public.posts add column if not exists likes_count int default 0;
alter table public.posts add column if not exists comments_count int default 0;

create table if not exists public.post_likes (
  post_id uuid references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (post_id, user_id)
);

create table if not exists public.post_comments (
  id uuid default uuid_generate_v4() primary key,
  post_id uuid references public.posts(id) on delete cascade not null,
  author_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  created_at timestamptz default now()
);

-- Auto-update likes_count
create or replace function public.update_post_likes_count()
returns trigger as $$
begin
  if TG_OP = 'INSERT' then
    update public.posts set likes_count = likes_count + 1 where id = NEW.post_id;
  elsif TG_OP = 'DELETE' then
    update public.posts set likes_count = greatest(likes_count - 1, 0) where id = OLD.post_id;
  end if;
  return null;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_likes_count on public.post_likes;
create trigger trg_likes_count
  after insert or delete on public.post_likes
  for each row execute procedure public.update_post_likes_count();

-- Auto-update comments_count
create or replace function public.update_post_comments_count()
returns trigger as $$
begin
  if TG_OP = 'INSERT' then
    update public.posts set comments_count = comments_count + 1 where id = NEW.post_id;
  elsif TG_OP = 'DELETE' then
    update public.posts set comments_count = greatest(comments_count - 1, 0) where id = OLD.post_id;
  end if;
  return null;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_comments_count on public.post_comments;
create trigger trg_comments_count
  after insert or delete on public.post_comments
  for each row execute procedure public.update_post_comments_count();

-- ---------- GROUPS (enhanced) ----------
create table if not exists public.groups (
  id uuid default uuid_generate_v4() primary key,
  name text not null,
  description text,
  institution text,
  education_level text,
  group_type text default 'study',
  is_private boolean default false,
  requires_approval boolean default false,
  is_institution_level boolean default false,
  cover_url text,
  created_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

alter table public.groups add column if not exists education_level text;
alter table public.groups add column if not exists requires_approval boolean default false;
alter table public.groups add column if not exists is_institution_level boolean default false;
alter table public.groups add column if not exists cover_url text;

create table if not exists public.group_members (
  group_id uuid references public.groups(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  role text default 'member' check (role in ('admin', 'moderator', 'member')),
  joined_at timestamptz default now(),
  primary key (group_id, user_id)
);

create table if not exists public.group_join_requests (
  id uuid default uuid_generate_v4() primary key,
  group_id uuid references public.groups(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  status text default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz default now(),
  unique(group_id, user_id)
);

-- Link posts.group_id
do $$ begin
  alter table public.posts add constraint posts_group_fk foreign key (group_id) references public.groups(id) on delete set null;
exception when others then null;
end $$;

-- ---------- FRIENDS ----------
create table if not exists public.friendships (
  id uuid default uuid_generate_v4() primary key,
  requester_id uuid references public.profiles(id) on delete cascade not null,
  addressee_id uuid references public.profiles(id) on delete cascade not null,
  status text default 'pending' check (status in ('pending', 'accepted', 'rejected', 'blocked')),
  created_at timestamptz default now(),
  unique(requester_id, addressee_id)
);

-- ---------- NOTIFICATIONS ----------
create table if not exists public.notifications (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null,
  title text not null,
  body text,
  link text,
  meta jsonb default '{}'::jsonb,
  is_read boolean default false,
  created_at timestamptz default now()
);

create index if not exists idx_notifications_user on public.notifications (user_id, created_at desc);

-- ---------- MESSAGES ----------
create table if not exists public.conversations (
  id uuid default uuid_generate_v4() primary key,
  is_group boolean default false,
  title text,
  created_at timestamptz default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid default uuid_generate_v4() primary key,
  conversation_id uuid references public.conversations(id) on delete cascade not null,
  sender_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  created_at timestamptz default now()
);

-- ---------- MARKETPLACE ----------
create table if not exists public.marketplace_listings (
  id uuid default uuid_generate_v4() primary key,
  seller_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  description text,
  category text default 'other',
  price numeric(12,2) default 0,
  listing_type text default 'sale',
  condition text default 'good',
  institution text,
  education_level text,
  visibility text default 'institution' check (visibility in ('public', 'institution', 'programme')),
  programme text,
  status text default 'available',
  image_url text,
  created_at timestamptz default now()
);

alter table public.marketplace_listings add column if not exists visibility text default 'institution';
alter table public.marketplace_listings add column if not exists education_level text;
alter table public.marketplace_listings add column if not exists programme text;

-- ---------- RESOURCES ----------
create table if not exists public.resources (
  id uuid default uuid_generate_v4() primary key,
  uploader_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  description text,
  subject text,
  institution text,
  education_level text,
  visibility text default 'institution' check (visibility in ('public', 'institution', 'programme')),
  programme text,
  file_url text,
  file_type text,
  downloads int default 0,
  group_id uuid references public.groups(id) on delete set null,
  created_at timestamptz default now()
);

alter table public.resources add column if not exists visibility text default 'institution';
alter table public.resources add column if not exists education_level text;
alter table public.resources add column if not exists programme text;
alter table public.resources add column if not exists group_id uuid;

-- ---------- TASKS ----------
create table if not exists public.tasks (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  due_date date,
  completed boolean default false,
  priority text default 'normal',
  created_at timestamptz default now()
);

alter table public.tasks add column if not exists priority text default 'normal';

-- ---------- OPPORTUNITIES ----------
create table if not exists public.opportunities (
  id uuid default uuid_generate_v4() primary key,
  title text not null,
  description text,
  category text default 'event',
  institution text,
  education_level text,
  visibility text default 'public' check (visibility in ('public', 'institution', 'programme')),
  programme text,
  deadline date,
  link text,
  created_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

alter table public.opportunities add column if not exists visibility text default 'public';
alter table public.opportunities add column if not exists education_level text;
alter table public.opportunities add column if not exists programme text;
alter table public.opportunities add column if not exists created_by uuid;

-- Seed opportunities if empty
insert into public.opportunities (title, description, category, institution, education_level, visibility, deadline)
select * from (values
  ('Health Sciences Scholarship 2026', 'Open to Year 2–3 university students. Strong academic record required.', 'scholarship', 'kuhes', 'university', 'institution', current_date + 30),
  ('Campus Career Fair', 'Meet employers and NGOs. Open to all university students.', 'event', null, 'university', 'public', current_date + 10),
  ('Secondary Science Olympiad', 'National science competition for secondary students.', 'competition', null, 'secondary', 'public', current_date + 45),
  ('Anatomy Research Assistant', 'Short-term research assistant positions.', 'research', 'kuhes', 'university', 'institution', current_date + 21)
) as v(title, description, category, institution, education_level, visibility, deadline)
where not exists (select 1 from public.opportunities limit 1);

-- ---------- INDEXES ----------
create index if not exists idx_posts_created on public.posts (created_at desc);
create index if not exists idx_posts_visibility on public.posts (visibility, education_level);
create index if not exists idx_posts_institution on public.posts (institution);
create index if not exists idx_notifications_user on public.notifications (user_id, is_read);
create index if not exists idx_friendships_users on public.friendships (requester_id, addressee_id);
create index if not exists idx_profiles_education on public.profiles (education_level, institution);
create index if not exists idx_messages_conv on public.messages (conversation_id, created_at);


-- ##### END schema-v2.sql #####

-- ##### BEGIN schema-v3-admin.sql #####
-- =========================================================
-- StudeCo v3 – Admin, reports, subscriptions, institutions
-- Run after schema-v2.sql and fix-rls-v2.sql
-- =========================================================

-- Platform role on profiles
alter table public.profiles add column if not exists role text default 'student'
  check (role in ('student', 'moderator', 'institution_admin', 'platform_admin'));
alter table public.profiles add column if not exists is_verified boolean default false;
alter table public.profiles add column if not exists is_suspended boolean default false;
alter table public.profiles add column if not exists suspended_reason text;
alter table public.profiles add column if not exists is_minor boolean default false;
alter table public.profiles add column if not exists parental_consent boolean default false;
alter table public.profiles add column if not exists safe_contact boolean default true;

-- Institutions directory (admin-managed)
create table if not exists public.institutions (
  id text primary key,
  name text not null,
  type text check (type in ('university', 'secondary', 'other')) default 'university',
  country text default 'MW',
  is_active boolean default true,
  verified_domain text,
  student_count int default 0,
  created_at timestamptz default now()
);

insert into public.institutions (id, name, type, country) values
  ('kuhes', 'Kamuzu University of Health Sciences (KUHES)', 'university', 'MW'),
  ('unima', 'University of Malawi', 'university', 'MW'),
  ('mubas', 'Malawi University of Business and Applied Sciences', 'university', 'MW'),
  ('must', 'Malawi University of Science and Technology', 'university', 'MW'),
  ('luanar', 'Lilongwe University of Agriculture and Natural Resources', 'university', 'MW'),
  ('sec_demo', 'Demo Secondary School', 'secondary', 'MW'),
  ('other', 'Other institution', 'other', 'MW')
on conflict (id) do nothing;

-- Content reports
create table if not exists public.reports (
  id uuid default uuid_generate_v4() primary key,
  reporter_id uuid references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('post', 'user', 'listing', 'group', 'message', 'resource')),
  target_id text not null,
  reason text not null,
  details text,
  status text default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  resolved_by uuid references public.profiles(id),
  resolution_note text,
  created_at timestamptz default now(),
  resolved_at timestamptz
);

-- Feature flags (admin controlled)
create table if not exists public.feature_flags (
  key text primary key,
  enabled boolean default true,
  label text,
  updated_at timestamptz default now(),
  updated_by uuid references public.profiles(id)
);

insert into public.feature_flags (key, enabled, label) values
  ('marketplace', true, 'Equipment marketplace'),
  ('messaging', true, 'Direct messaging'),
  ('groups', true, 'Study groups'),
  ('resources', true, 'Resource library'),
  ('opportunities', true, 'Opportunities hub'),
  ('ai_tutor', false, 'AI Tutor'),
  ('registrations', true, 'New user registrations'),
  ('public_profiles', true, 'Public profile search')
on conflict (key) do nothing;

-- Subscriptions
create table if not exists public.subscriptions (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  plan text not null default 'free' check (plan in ('free', 'plus', 'institution')),
  status text default 'active' check (status in ('active', 'cancelled', 'expired', 'past_due')),
  provider text default 'manual',
  provider_ref text,
  current_period_start timestamptz default now(),
  current_period_end timestamptz,
  ai_quota int default 0,
  ai_used int default 0,
  created_at timestamptz default now()
);

create table if not exists public.billing_events (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  amount numeric(12,2) default 0,
  currency text default 'MWK',
  description text,
  created_at timestamptz default now()
);

-- Audit log for admin actions
create table if not exists public.admin_audit (
  id uuid default uuid_generate_v4() primary key,
  admin_id uuid references public.profiles(id),
  action text not null,
  target_type text,
  target_id text,
  meta jsonb default '{}',
  created_at timestamptz default now()
);

-- App stats cache (optional)
create table if not exists public.app_stats_daily (
  day date primary key,
  new_users int default 0,
  active_users int default 0,
  new_posts int default 0,
  new_reports int default 0
);

create index if not exists idx_reports_status on public.reports (status, created_at desc);
create index if not exists idx_profiles_role on public.profiles (role);
create index if not exists idx_profiles_suspended on public.profiles (is_suspended);
create index if not exists idx_subscriptions_user on public.subscriptions (user_id, status);

-- RLS
alter table public.institutions enable row level security;
alter table public.reports enable row level security;
alter table public.feature_flags enable row level security;
alter table public.subscriptions enable row level security;
alter table public.billing_events enable row level security;
alter table public.admin_audit enable row level security;

drop policy if exists "inst_select" on public.institutions;
create policy "inst_select" on public.institutions for select using (true);
drop policy if exists "inst_admin" on public.institutions;
create policy "inst_admin" on public.institutions for all using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'platform_admin')
);

drop policy if exists "reports_insert" on public.reports;
create policy "reports_insert" on public.reports for insert to authenticated with check (auth.uid() = reporter_id);
drop policy if exists "reports_select" on public.reports;
create policy "reports_select" on public.reports for select using (
  auth.uid() = reporter_id or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('platform_admin','moderator'))
);
drop policy if exists "reports_update" on public.reports;
create policy "reports_update" on public.reports for update using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('platform_admin','moderator'))
);

drop policy if exists "flags_select" on public.feature_flags;
create policy "flags_select" on public.feature_flags for select using (true);
drop policy if exists "flags_admin" on public.feature_flags;
create policy "flags_admin" on public.feature_flags for all using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'platform_admin')
);

drop policy if exists "subs_select" on public.subscriptions;
create policy "subs_select" on public.subscriptions for select using (
  auth.uid() = user_id or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'platform_admin')
);
drop policy if exists "subs_admin" on public.subscriptions;
create policy "subs_admin" on public.subscriptions for all using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'platform_admin')
);

drop policy if exists "billing_select" on public.billing_events;
create policy "billing_select" on public.billing_events for select using (
  auth.uid() = user_id or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'platform_admin')
);

drop policy if exists "audit_admin" on public.admin_audit;
create policy "audit_admin" on public.admin_audit for all using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'platform_admin')
);

grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;

-- Promote first admin: run manually after signup:
-- update public.profiles set role = 'platform_admin' where email = 'your-admin@email.com';

select 'Admin schema v3 applied' as status;

-- ##### END schema-v3-admin.sql #####

-- ##### BEGIN schema-v4-extras.sql #####
-- Change requests (institution / education level)
create table if not exists public.profile_change_requests (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  field text not null,
  old_value text,
  new_value text not null,
  status text default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references public.profiles(id),
  created_at timestamptz default now()
);

alter table public.post_comments add column if not exists parent_id uuid references public.post_comments(id) on delete cascade;

alter table public.institutions add column if not exists email_token text;

update public.institutions set email_token = id where email_token is null;

alter table public.profile_change_requests enable row level security;
create policy "pcr_own" on public.profile_change_requests for select using (auth.uid() = user_id);
create policy "pcr_insert" on public.profile_change_requests for insert with check (auth.uid() = user_id);
create policy "pcr_admin" on public.profile_change_requests for all using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('platform_admin','moderator'))
);

-- Email tokens for domain check (admin editable via institutions.email_token)
select 'schema-v4 extras applied' as status;

-- ##### END schema-v4-extras.sql #####

-- ##### BEGIN schema-v5-security.sql #####
-- =========================================================
-- StudeCo Schema v5 – Security hardening
-- SAFE TO REVIEW. Do NOT apply to production without approval.
-- Run AFTER schema-v2, fix-rls-v2, schema-v3-admin, schema-v4-extras
-- =========================================================

-- 1. Prevent privilege escalation on profiles
-- Drop overly broad self-update and replace with column-safe approach via trigger.

create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Non-admins cannot change privileged columns
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'platform_admin'
  ) then
    new.role := old.role;
    new.is_verified := old.is_verified;
    new.is_suspended := old.is_suspended;
    new.suspended_reason := old.suspended_reason;
    new.plan := old.plan;
    -- keep email tied to auth; do not allow free change
    if new.email is distinct from old.email then
      new.email := old.email;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_profile on public.profiles;
create trigger trg_protect_profile
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- 2. Tighten profiles SELECT: public fields only for others
-- (Full row still available to owner and admins)
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select_own_or_public" on public.profiles
  for select using (
    auth.uid() = id
    or is_public = true
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('platform_admin', 'moderator')
    )
  );

-- Keep insert/update own policies but trigger protects columns
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);

-- 3. Notifications: only system / actor can insert for a target; recipient manages own
drop policy if exists "notif_insert" on public.notifications;
drop policy if exists "notifications_insert" on public.notifications;
create policy "notif_insert_authenticated" on public.notifications
  for insert to authenticated
  with check (
    -- Allow creating notifications where the actor is the current user
    -- (friend requests, likes, comments, etc.) OR admin broadcasts
    actor_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'platform_admin'
    )
  );

-- 4. Conversation membership: only add self, or be admin of existing conversation
drop policy if exists "cm_insert" on public.conversation_members;
create policy "cm_insert_self_or_member" on public.conversation_members
  for insert to authenticated
  with check (
    user_id = auth.uid()
    or exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = conversation_id and cm.user_id = auth.uid()
    )
  );

-- 5. Conversations insert: creator must become a member (enforced in app + optional trigger)
-- Keep permissive insert but require membership for select (already present)

-- 6. Opportunities: only admins or verified creators (restrict open insert)
drop policy if exists "opp_insert" on public.opportunities;
create policy "opp_insert_admin_or_auth" on public.opportunities
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and (
      exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('platform_admin', 'moderator', 'institution_admin'))
      or true  -- keep student submissions for now; can tighten later with verification flag
    )
  );

-- 7. Messages: already restricted by membership for select; ensure sender is member
drop policy if exists "msg_insert" on public.messages;
create policy "msg_insert_member" on public.messages
  for insert to authenticated
  with check (
    auth.uid() = sender_id
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = conversation_id and cm.user_id = auth.uid()
    )
  );

-- 8. Helper: is_platform_admin
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'platform_admin' and coalesce(is_suspended, false) = false
  );
$$;

-- 9. Suspended users should not act (optional soft gate – app also checks)
-- Can be expanded with policies that check is_suspended = false

comment on function public.protect_profile_columns is 'Blocks non-admins from elevating role/plan/verified/suspended fields';
comment on function public.is_platform_admin is 'Trusted check for admin gates';

select 'schema-v5-security.sql ready – review before applying' as status;

-- 10. Secure direct-message conversation creation
create or replace function public.start_direct_conversation(other_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conv_id uuid;
  existing uuid;
begin
  if me is null then
    raise exception 'Not authenticated';
  end if;
  if other_user is null or other_user = me then
    raise exception 'Invalid participant';
  end if;

  -- Find existing 1:1 conversation
  select c.id into existing
  from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = me
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = other_user
  where coalesce(c.is_group, false) = false
  limit 1;

  if existing is not null then
    return existing;
  end if;

  insert into public.conversations (is_group) values (false) returning id into conv_id;
  insert into public.conversation_members (conversation_id, user_id) values
    (conv_id, me),
    (conv_id, other_user);
  return conv_id;
end;
$$;

grant execute on function public.start_direct_conversation(uuid) to authenticated;

select 'DM helper + security policies ready' as status;

-- ##### END schema-v5-security.sql #####

-- ##### BEGIN schema-v6-social-security.sql #####
-- =========================================================
-- StudeCo Schema v6 – Social features + extra security
-- SAFE TO REVIEW. Apply on DEV after schema-v5-security.sql
-- Do NOT apply to production without approval.
-- =========================================================

-- ---------- POST enrichments ----------
alter table public.posts add column if not exists image_url text;
alter table public.posts add column if not exists link_url text;
alter table public.posts add column if not exists edited_at timestamptz;
alter table public.posts add column if not exists is_deleted boolean default false;

-- Reactions: extend post_likes with reaction type (like, celebrate, insightful, support)
alter table public.post_likes add column if not exists reaction text default 'like'
  check (reaction in ('like', 'celebrate', 'insightful', 'support'));

-- Bookmarks
create table if not exists public.post_bookmarks (
  post_id uuid references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);

alter table public.post_bookmarks enable row level security;

drop policy if exists "bookmarks_select" on public.post_bookmarks;
drop policy if exists "bookmarks_insert" on public.post_bookmarks;
drop policy if exists "bookmarks_delete" on public.post_bookmarks;
create policy "bookmarks_select" on public.post_bookmarks for select using (auth.uid() = user_id);
create policy "bookmarks_insert" on public.post_bookmarks for insert to authenticated with check (auth.uid() = user_id);
create policy "bookmarks_delete" on public.post_bookmarks for delete using (auth.uid() = user_id);

-- Shares (track share events; content remains the original post)
create table if not exists public.post_shares (
  id uuid default uuid_generate_v4() primary key,
  post_id uuid references public.posts(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamptz default now()
);

alter table public.post_shares enable row level security;
drop policy if exists "shares_select" on public.post_shares;
drop policy if exists "shares_insert" on public.post_shares;
create policy "shares_select" on public.post_shares for select using (true);
create policy "shares_insert" on public.post_shares for insert to authenticated with check (auth.uid() = user_id);

create index if not exists idx_bookmarks_user on public.post_bookmarks (user_id, created_at desc);
create index if not exists idx_shares_post on public.post_shares (post_id);

-- Cover photo on profiles
alter table public.profiles add column if not exists cover_url text;

-- ---------- Extra security: block suspended users from writes ----------
create or replace function public.reject_if_suspended()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and coalesce(p.is_suspended, false) = true
  ) then
    raise exception 'Account suspended';
  end if;
  return new;
end;
$$;

-- Apply to high-impact tables (idempotent drops)
drop trigger if exists trg_suspend_posts on public.posts;
create trigger trg_suspend_posts before insert or update on public.posts
  for each row execute function public.reject_if_suspended();

drop trigger if exists trg_suspend_comments on public.post_comments;
create trigger trg_suspend_comments before insert or update on public.post_comments
  for each row execute function public.reject_if_suspended();

drop trigger if exists trg_suspend_messages on public.messages;
create trigger trg_suspend_messages before insert on public.messages
  for each row execute function public.reject_if_suspended();

drop trigger if exists trg_suspend_likes on public.post_likes;
create trigger trg_suspend_likes before insert on public.post_likes
  for each row execute function public.reject_if_suspended();

-- Prevent author_id tampering on posts (counters managed only by DB triggers)
create or replace function public.protect_post_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if TG_OP = 'UPDATE' and new.author_id is distinct from old.author_id then
    new.author_id := old.author_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_post_author on public.posts;
create trigger trg_protect_post_author
  before update on public.posts
  for each row execute function public.protect_post_author();

-- Soft-delete helper: hide deleted posts from default selects via policy refinement
drop policy if exists "posts_select" on public.posts;
create policy "posts_select" on public.posts for select using (
  coalesce(is_deleted, false) = false
  or auth.uid() = author_id
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('platform_admin','moderator'))
);

grant select, insert, delete on public.post_bookmarks to authenticated;
grant select, insert on public.post_shares to authenticated;

select 'schema-v6-social-security ready – apply on DEV only' as status;

-- ##### END schema-v6-social-security.sql #####

-- ##### BEGIN schema-v7-messaging-academic.sql #####
-- =========================================================
-- StudeCo Schema v7 – Messaging, academic, moderation extras
-- Apply on DEV after schema-v5 and schema-v6. Not for production without approval.
-- =========================================================

-- Messages: edit, soft-delete, attachments, read state
alter table public.messages add column if not exists attachment_url text;
alter table public.messages add column if not exists attachment_type text; -- image | document | other
alter table public.messages add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists is_deleted boolean default false;

-- Per-member last read pointer for unread badges
alter table public.conversation_members add column if not exists last_read_at timestamptz default now();

-- Resources: richer metadata for Study Hub
alter table public.resources add column if not exists subject text;
alter table public.resources add column if not exists resource_type text default 'notes'
  check (resource_type in ('notes', 'past_paper', 'guide', 'slides', 'other'));
alter table public.resources add column if not exists file_size int;
alter table public.resources add column if not exists mime_type text;
alter table public.resources add column if not exists download_count int default 0;

-- Resource bookmarks
create table if not exists public.resource_bookmarks (
  resource_id uuid references public.resources(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (resource_id, user_id)
);
alter table public.resource_bookmarks enable row level security;
drop policy if exists "res_bm_select" on public.resource_bookmarks;
drop policy if exists "res_bm_insert" on public.resource_bookmarks;
drop policy if exists "res_bm_delete" on public.resource_bookmarks;
create policy "res_bm_select" on public.resource_bookmarks for select using (auth.uid() = user_id);
create policy "res_bm_insert" on public.resource_bookmarks for insert to authenticated with check (auth.uid() = user_id);
create policy "res_bm_delete" on public.resource_bookmarks for delete using (auth.uid() = user_id);

-- Saved opportunities
create table if not exists public.saved_opportunities (
  opportunity_id uuid references public.opportunities(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (opportunity_id, user_id)
);
alter table public.saved_opportunities enable row level security;
drop policy if exists "saved_opp_all" on public.saved_opportunities;
create policy "saved_opp_all" on public.saved_opportunities for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Planner: optional notes + category
alter table public.tasks add column if not exists notes text;
alter table public.tasks add column if not exists category text default 'general';

-- Notification preferences on profiles.settings (jsonb already exists)
-- Example keys: { "notify_messages": true, "notify_likes": true, ... }

-- Message policies: soft-delete visibility
drop policy if exists "msg_select" on public.messages;
create policy "msg_select" on public.messages for select using (
  exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = messages.conversation_id and cm.user_id = auth.uid()
  )
);

drop policy if exists "msg_update_own" on public.messages;
create policy "msg_update_own" on public.messages for update using (
  auth.uid() = sender_id
) with check (auth.uid() = sender_id);

-- Indexes
create index if not exists idx_messages_conv_created on public.messages (conversation_id, created_at);
create index if not exists idx_resources_subject on public.resources (subject);
create index if not exists idx_tasks_user_due on public.tasks (user_id, due_date);

grant select, insert, delete on public.resource_bookmarks to authenticated;
grant select, insert, delete on public.saved_opportunities to authenticated;

select 'schema-v7-messaging-academic ready – DEV only' as status;

-- ##### END schema-v7-messaging-academic.sql #####

-- ##### BEGIN schema-v8-verify-groups-admin.sql #####
-- =========================================================
-- StudeCo Schema v8 – Email verify, groups privacy, admin inbox, flags
-- DEV first. Do not apply to production without approval.
-- =========================================================

-- Feature flags seed (admin toggles)
insert into public.feature_flags (key, enabled, description) values
  ('email_verification', true, 'Require email verification before dashboard'),
  ('uploads_posts', true, 'Allow image upload on posts'),
  ('uploads_chat', true, 'Allow attachments in messaging'),
  ('uploads_resources', true, 'Allow file upload in Study Hub'),
  ('uploads_avatar', true, 'Allow profile photo upload'),
  ('marketplace', true, 'Marketplace section'),
  ('messaging', true, 'Messaging section'),
  ('groups_private_content', true, 'Hide group posts from non-members')
on conflict (key) do nothing;

-- Ensure feature_flags has description column
alter table public.feature_flags add column if not exists description text;
alter table public.feature_flags add column if not exists key text;
-- key may already be PK from v3

-- Email verification codes (app-managed; works alongside Supabase confirm email)
create table if not exists public.email_verification_codes (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  email text not null,
  code text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists idx_evc_user on public.email_verification_codes (user_id, created_at desc);
alter table public.email_verification_codes enable row level security;
-- Users can only insert/select their own codes (service role preferred for write from trusted path)
drop policy if exists "evc_own" on public.email_verification_codes;
create policy "evc_own_select" on public.email_verification_codes for select using (auth.uid() = user_id);
create policy "evc_own_insert" on public.email_verification_codes for insert to authenticated with check (auth.uid() = user_id);
create policy "evc_own_update" on public.email_verification_codes for update using (auth.uid() = user_id);

alter table public.profiles add column if not exists email_verified boolean default false;
alter table public.profiles add column if not exists pending_institution text;
alter table public.profiles add column if not exists institution_verified boolean default false;

-- Group advanced settings
alter table public.groups add column if not exists settings jsonb default '{}'::jsonb;
alter table public.groups add column if not exists is_private boolean default false;
alter table public.groups add column if not exists rules text default '';
alter table public.group_members add column if not exists role text default 'member'
  check (role in ('member', 'moderator', 'admin'));

-- Admin inbox (user → platform admin messages)
create table if not exists public.admin_messages (
  id uuid default uuid_generate_v4() primary key,
  sender_id uuid references public.profiles(id) on delete set null,
  subject text not null,
  body text not null,
  category text default 'general',
  status text default 'open' check (status in ('open', 'replied', 'closed')),
  admin_reply text,
  replied_by uuid references public.profiles(id),
  replied_at timestamptz,
  created_at timestamptz default now()
);
alter table public.admin_messages enable row level security;
drop policy if exists "am_insert" on public.admin_messages;
drop policy if exists "am_select" on public.admin_messages;
drop policy if exists "am_update" on public.admin_messages;
create policy "am_insert" on public.admin_messages for insert to authenticated
  with check (auth.uid() = sender_id);
create policy "am_select" on public.admin_messages for select using (
  auth.uid() = sender_id
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'platform_admin')
);
create policy "am_update" on public.admin_messages for update using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'platform_admin')
);

-- Institutions: remove demo secondary seed if present
delete from public.institutions where id = 'sec_demo';
insert into public.institutions (id, name, type, country, is_active) values
  ('other_uni', 'Other university (request verification)', 'university', 'MW', true),
  ('other_sec', 'Other secondary school (request verification)', 'secondary', 'MW', true)
on conflict (id) do update set name = excluded.name, is_active = true;

-- Group posts: non-members cannot read when group is private / requires membership
-- (Enforced primarily in app; optional DB policy helper)
create or replace function public.is_group_member(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.group_members gm
    where gm.group_id = gid and gm.user_id = auth.uid()
  );
$$;

-- Tighten posts select for group-bound posts when flag conceptually on
drop policy if exists "posts_select" on public.posts;
create policy "posts_select" on public.posts for select using (
  (group_id is null and coalesce(is_deleted, false) = false)
  or (group_id is not null and public.is_group_member(group_id))
  or auth.uid() = author_id
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('platform_admin','moderator'))
);

-- profile_change_requests: allow institution + education_level fields (already generic)

grant select, insert, update on public.email_verification_codes to authenticated;
grant select, insert, update on public.admin_messages to authenticated;
grant execute on function public.is_group_member(uuid) to authenticated;

select 'schema-v8 ready – DEV only' as status;

-- ##### END schema-v8-verify-groups-admin.sql #####

-- ##### BEGIN schema-v9-fix-profiles-rls.sql #####
-- =========================================================
-- StudeCo Schema v9 – Fix profiles RLS infinite recursion
-- Apply on DEV after v5–v8. Safe, non-destructive.
-- =========================================================
-- Problem: policies on public.profiles that do
--   EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() ...)
-- re-enter the same policy → "infinite recursion detected in policy for relation profiles"

-- Staff check that BYPASSES RLS (security definer)
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('platform_admin', 'moderator')
  );
$$;

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.role from public.profiles p where p.id = auth.uid() limit 1;
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'platform_admin'
  );
$$;

grant execute on function public.is_staff() to authenticated, anon;
grant execute on function public.current_user_role() to authenticated, anon;
grant execute on function public.is_platform_admin() to authenticated, anon;

-- Fix profiles SELECT (no subquery on profiles)
drop policy if exists "profiles_select" on public.profiles;
drop policy if exists "profiles_select_own_or_public" on public.profiles;
create policy "profiles_select_own_or_public" on public.profiles
  for select using (
    auth.uid() = id
    or coalesce(is_public, true) = true
    or public.is_staff()
  );

-- Ensure insert/update own still present
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

-- protect_profile_columns: use is_platform_admin() instead of nested profiles select
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    new.role := old.role;
    new.is_verified := old.is_verified;
    new.is_suspended := old.is_suspended;
    new.suspended_reason := old.suspended_reason;
    new.plan := old.plan;
    if new.email is distinct from old.email then
      new.email := old.email;
    end if;
    -- Clients must not self-set email_verified; only sync paths / admin
    if new.email_verified is distinct from old.email_verified then
      new.email_verified := old.email_verified;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_profile on public.profiles;
create trigger trg_protect_profile
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- Replace other policies that subquery profiles for role checks (common recursion sources)
-- Notifications admin paths, reports, etc. – use is_staff() / is_platform_admin()

-- Groups membership helper already security definer; posts policy OK

-- Admin audit / feature flags policies often use exists profiles – fix if present
do $$
declare
  pol record;
begin
  -- feature_flags
  if exists (select 1 from pg_policies where schemaname='public' and tablename='feature_flags') then
    execute 'drop policy if exists "flags_admin" on public.feature_flags';
    execute 'drop policy if exists "feature_flags_admin" on public.feature_flags';
    execute $p$
      create policy "feature_flags_select" on public.feature_flags
        for select to authenticated using (true);
    $p$;
    execute $p$
      create policy "feature_flags_admin_write" on public.feature_flags
        for all to authenticated
        using (public.is_platform_admin())
        with check (public.is_platform_admin());
    $p$;
  end if;
end $$;

-- Reports admin policy refresh
drop policy if exists "reports_admin" on public.reports;
drop policy if exists "reports_select_admin" on public.reports;
create policy "reports_select" on public.reports for select to authenticated using (
  reporter_id = auth.uid() or public.is_staff()
);
create policy "reports_update_staff" on public.reports for update to authenticated using (
  public.is_staff()
) with check (public.is_staff());

-- Institutions admin write
drop policy if exists "inst_admin" on public.institutions;
create policy "inst_select" on public.institutions for select using (true);
create policy "inst_admin_write" on public.institutions for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- profile_change_requests admin
drop policy if exists "pcr_admin" on public.profile_change_requests;
create policy "pcr_admin" on public.profile_change_requests for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- admin_messages already has role subquery – fix
drop policy if exists "am_select" on public.admin_messages;
drop policy if exists "am_update" on public.admin_messages;
create policy "am_select" on public.admin_messages for select using (
  auth.uid() = sender_id or public.is_platform_admin()
);
create policy "am_update" on public.admin_messages for update using (
  public.is_platform_admin()
) with check (public.is_platform_admin());

-- posts policy admin branch
drop policy if exists "posts_select" on public.posts;
create policy "posts_select" on public.posts for select using (
  (
    group_id is null
    and coalesce(is_deleted, false) = false
  )
  or (group_id is not null and public.is_group_member(group_id))
  or auth.uid() = author_id
  or public.is_staff()
);

select 'schema-v9 profiles RLS recursion fixed' as status;

-- ##### END schema-v9-fix-profiles-rls.sql #####

-- ##### BEGIN schema-v10-admin-deploy.sql #####
-- =========================================================
-- StudeCo Schema v10 – Admin/deploy completeness
-- Run after v9. DEV first.
-- =========================================================

-- Profiles columns used by app/admin
alter table public.profiles add column if not exists email_verified boolean default false;
alter table public.profiles add column if not exists institution_verified boolean default false;
alter table public.profiles add column if not exists pending_institution text;
alter table public.profiles add column if not exists cover_url text;
alter table public.profiles add column if not exists is_public boolean default true;
alter table public.profiles add column if not exists bio text default '';
alter table public.profiles add column if not exists age int;
alter table public.profiles add column if not exists plan text default 'free';
alter table public.profiles add column if not exists role text default 'student';
alter table public.profiles add column if not exists is_suspended boolean default false;
alter table public.profiles add column if not exists suspended_reason text;
alter table public.profiles add column if not exists is_verified boolean default false;
alter table public.profiles add column if not exists settings jsonb default '{}'::jsonb;
alter table public.profiles add column if not exists last_seen timestamptz;
alter table public.profiles add column if not exists updated_at timestamptz default now();

-- Feature flags extras
alter table public.feature_flags add column if not exists description text;
alter table public.feature_flags add column if not exists label text;
alter table public.feature_flags add column if not exists updated_at timestamptz default now();
alter table public.feature_flags add column if not exists updated_by uuid references public.profiles(id);

insert into public.feature_flags (key, enabled, label, description) values
  ('email_verification', true, 'Email verification required', 'Block dashboard until Supabase email is confirmed'),
  ('uploads_posts', true, 'Post image uploads', 'Allow image upload on posts'),
  ('uploads_chat', true, 'Chat attachments', 'Allow file attachments in messages'),
  ('uploads_resources', true, 'Resource uploads', 'Allow Study Hub file uploads'),
  ('uploads_avatar', true, 'Avatar uploads', 'Allow profile photo changes'),
  ('marketplace', true, 'Marketplace', 'Equipment marketplace'),
  ('messaging', true, 'Messaging', 'Direct messaging'),
  ('groups', true, 'Communities', 'Study groups'),
  ('resources', true, 'Study Hub', 'Resource library'),
  ('opportunities', true, 'Opportunities', 'Opportunities hub'),
  ('ai_tutor', false, 'AI Tutor', 'AI tutor feature'),
  ('registrations', true, 'Registrations', 'Allow new signups')
on conflict (key) do update set label = excluded.label;

-- Reports: allow resource target already; ensure resolution columns
alter table public.reports add column if not exists resolution_note text;
alter table public.reports add column if not exists resolved_by uuid references public.profiles(id);
alter table public.reports add column if not exists resolved_at timestamptz;

-- Institutions
alter table public.institutions add column if not exists is_active boolean default true;
alter table public.institutions add column if not exists email_token text;
alter table public.institutions add column if not exists type text default 'university';
alter table public.institutions add column if not exists country text default 'MW';

-- Admin audit meta
alter table public.admin_audit add column if not exists meta jsonb default '{}'::jsonb;

-- Groups settings
alter table public.groups add column if not exists rules text default '';
alter table public.groups add column if not exists is_private boolean default false;
alter table public.groups add column if not exists settings jsonb default '{}'::jsonb;
alter table public.group_members add column if not exists role text default 'member';

-- Ensure admin can update any profile (assign institution, suspend)
drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update" on public.profiles
  for update to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- Admin can select all profiles for user management
drop policy if exists "profiles_admin_select" on public.profiles;
create policy "profiles_admin_select" on public.profiles
  for select to authenticated
  using (auth.uid() = id or coalesce(is_public, true) = true or public.is_staff());

select 'schema-v10 admin/deploy columns ready' as status;

-- ##### END schema-v10-admin-deploy.sql #####

-- ##### BEGIN schema-v11-complete-fix.sql #####
-- =========================================================
-- StudeCo schema-v11 – complete fix pack (idempotent, safe)
-- Run ONCE in Supabase SQL Editor after earlier migrations.
-- Fixes: missing tables, RLS insert violations, storage avatars,
-- notifications, messaging, tasks, likes/comments/bookmarks.
-- =========================================================

-- Extensions
create extension if not exists "pgcrypto";

-- ---------- Core helpers (no recursion on profiles) ----------
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('platform_admin', 'moderator')
  );
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'platform_admin'
  );
$$;

grant execute on function public.is_staff() to authenticated, anon;
grant execute on function public.is_platform_admin() to authenticated, anon;

-- ---------- Ensure columns on profiles ----------
alter table if exists public.profiles add column if not exists avatar_url text;
alter table if exists public.profiles add column if not exists bio text;
alter table if exists public.profiles add column if not exists is_public boolean default true;
alter table if exists public.profiles add column if not exists role text default 'student';
alter table if exists public.profiles add column if not exists plan text default 'free';
alter table if exists public.profiles add column if not exists is_suspended boolean default false;
alter table if exists public.profiles add column if not exists email_verified boolean default false;
alter table if exists public.profiles add column if not exists last_seen timestamptz;
alter table if exists public.profiles add column if not exists settings jsonb default '{}'::jsonb;
alter table if exists public.profiles add column if not exists updated_at timestamptz default now();

-- ---------- Feature flags ----------
create table if not exists public.feature_flags (
  key text primary key,
  enabled boolean default true,
  label text,
  description text,
  updated_at timestamptz default now(),
  updated_by uuid references public.profiles(id)
);
alter table public.feature_flags enable row level security;
drop policy if exists "flags_select" on public.feature_flags;
create policy "flags_select" on public.feature_flags for select using (true);
drop policy if exists "flags_admin" on public.feature_flags;
create policy "flags_admin" on public.feature_flags for all using (public.is_platform_admin())
  with check (public.is_platform_admin());

insert into public.feature_flags (key, enabled, label, description) values
  ('email_verification', true, 'Email verification', 'Require confirmed email before dashboard'),
  ('uploads_posts', true, 'Post uploads', 'Allow images on posts'),
  ('uploads_chat', true, 'Chat uploads', 'Allow message attachments'),
  ('uploads_resources', true, 'Resource uploads', 'Allow study file uploads'),
  ('uploads_avatar', true, 'Avatar uploads', 'Allow profile photos'),
  ('marketplace', true, 'Marketplace', 'Campus marketplace'),
  ('messaging', true, 'Messaging', 'Direct messages'),
  ('planner', true, 'Planner', 'Tasks and deadlines'),
  ('aiTutor', false, 'AI Tutor', 'AI study assistant'),
  ('opportunities', true, 'Opportunities', 'Jobs and opportunities')
on conflict (key) do nothing;

-- ---------- Posts extras ----------
alter table if exists public.posts add column if not exists image_url text;
alter table if exists public.posts add column if not exists link_url text;
alter table if exists public.posts add column if not exists edited_at timestamptz;
alter table if exists public.posts add column if not exists is_deleted boolean default false;
alter table if exists public.posts add column if not exists post_type text default 'discussion';
alter table if exists public.posts add column if not exists group_id uuid;

-- ---------- Likes / comments / bookmarks ----------
create table if not exists public.post_likes (
  post_id uuid references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  reaction text default 'like',
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);
alter table public.post_likes enable row level security;
drop policy if exists "likes_select" on public.post_likes;
drop policy if exists "Anyone can view likes" on public.post_likes;
create policy "likes_select" on public.post_likes for select using (true);
drop policy if exists "likes_insert" on public.post_likes;
create policy "likes_insert" on public.post_likes for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists "likes_delete" on public.post_likes;
create policy "likes_delete" on public.post_likes for delete using (auth.uid() = user_id);
drop policy if exists "likes_update" on public.post_likes;
create policy "likes_update" on public.post_likes for update using (auth.uid() = user_id);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id) on delete cascade not null,
  author_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  parent_id uuid references public.post_comments(id) on delete cascade,
  created_at timestamptz default now()
);
alter table public.post_comments enable row level security;
drop policy if exists "comments_select" on public.post_comments;
create policy "comments_select" on public.post_comments for select using (true);
drop policy if exists "comments_insert" on public.post_comments;
create policy "comments_insert" on public.post_comments for insert to authenticated
  with check (auth.uid() = author_id);
drop policy if exists "comments_delete" on public.post_comments;
create policy "comments_delete" on public.post_comments for delete using (
  auth.uid() = author_id or public.is_staff()
);

create table if not exists public.post_bookmarks (
  post_id uuid references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);
alter table public.post_bookmarks enable row level security;
drop policy if exists "bookmarks_select" on public.post_bookmarks;
create policy "bookmarks_select" on public.post_bookmarks for select using (auth.uid() = user_id);
drop policy if exists "bookmarks_insert" on public.post_bookmarks;
create policy "bookmarks_insert" on public.post_bookmarks for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists "bookmarks_delete" on public.post_bookmarks;
create policy "bookmarks_delete" on public.post_bookmarks for delete using (auth.uid() = user_id);

-- ---------- Notifications ----------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  actor_id uuid references public.profiles(id) on delete set null,
  type text,
  title text,
  body text,
  link text,
  meta jsonb default '{}'::jsonb,
  is_read boolean default false,
  created_at timestamptz default now()
);
alter table public.notifications enable row level security;
drop policy if exists "notif_select" on public.notifications;
create policy "notif_select" on public.notifications for select using (auth.uid() = user_id);
drop policy if exists "notif_update" on public.notifications;
create policy "notif_update" on public.notifications for update using (auth.uid() = user_id);
drop policy if exists "notif_insert_authenticated" on public.notifications;
drop policy if exists "notif_insert" on public.notifications;
-- Actor must be the authenticated user (prevents spoofing)
create policy "notif_insert_authenticated" on public.notifications
  for insert to authenticated
  with check (auth.uid() = actor_id);

-- ---------- Messaging ----------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  title text,
  is_group boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists public.conversation_members (
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  last_read_at timestamptz,
  joined_at timestamptz default now(),
  primary key (conversation_id, user_id)
);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade not null,
  sender_id uuid references public.profiles(id) on delete cascade not null,
  content text,
  attachment_url text,
  attachment_type text,
  edited_at timestamptz,
  created_at timestamptz default now()
);
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

drop policy if exists "conv_select" on public.conversations;
create policy "conv_select" on public.conversations for select using (
  exists (
    select 1 from public.conversation_members m
    where m.conversation_id = id and m.user_id = auth.uid()
  ) or public.is_staff()
);
drop policy if exists "conv_insert" on public.conversations;
create policy "conv_insert" on public.conversations for insert to authenticated with check (true);

drop policy if exists "cm_select" on public.conversation_members;
create policy "cm_select" on public.conversation_members for select using (
  user_id = auth.uid()
  or exists (
    select 1 from public.conversation_members m2
    where m2.conversation_id = conversation_members.conversation_id and m2.user_id = auth.uid()
  )
);
drop policy if exists "cm_insert" on public.conversation_members;
create policy "cm_insert" on public.conversation_members for insert to authenticated with check (true);
drop policy if exists "cm_update" on public.conversation_members;
create policy "cm_update" on public.conversation_members for update using (user_id = auth.uid());

drop policy if exists "msg_select" on public.messages;
create policy "msg_select" on public.messages for select using (
  exists (
    select 1 from public.conversation_members m
    where m.conversation_id = messages.conversation_id and m.user_id = auth.uid()
  )
);
drop policy if exists "msg_insert" on public.messages;
create policy "msg_insert" on public.messages for insert to authenticated
  with check (
    auth.uid() = sender_id
    and exists (
      select 1 from public.conversation_members m
      where m.conversation_id = messages.conversation_id and m.user_id = auth.uid()
    )
  );
drop policy if exists "msg_update_own" on public.messages;
create policy "msg_update_own" on public.messages for update using (auth.uid() = sender_id);
drop policy if exists "msg_delete_own" on public.messages;
create policy "msg_delete_own" on public.messages for delete using (auth.uid() = sender_id);

-- ---------- Tasks (planner) ----------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  due_date date,
  priority text default 'normal',
  completed boolean default false,
  notes text,
  category text default 'general',
  created_at timestamptz default now()
);
alter table public.tasks enable row level security;
drop policy if exists "tasks_all" on public.tasks;
drop policy if exists "tasks_select" on public.tasks;
drop policy if exists "tasks_insert" on public.tasks;
drop policy if exists "tasks_update" on public.tasks;
drop policy if exists "tasks_delete" on public.tasks;
create policy "tasks_select" on public.tasks for select using (auth.uid() = user_id);
create policy "tasks_insert" on public.tasks for insert to authenticated with check (auth.uid() = user_id);
create policy "tasks_update" on public.tasks for update using (auth.uid() = user_id);
create policy "tasks_delete" on public.tasks for delete using (auth.uid() = user_id);

-- ---------- Profiles policies (safe, no recursion) ----------
alter table public.profiles enable row level security;
drop policy if exists "profiles_select" on public.profiles;
drop policy if exists "profiles_select_own_or_public" on public.profiles;
create policy "profiles_select_own_or_public" on public.profiles
  for select using (
    auth.uid() = id
    or coalesce(is_public, true) = true
    or public.is_staff()
  );
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

-- Protect privileged columns
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    new.role := old.role;
    new.plan := old.plan;
    new.is_suspended := old.is_suspended;
    new.is_verified := coalesce(old.is_verified, false);
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trg_protect_profile on public.profiles;
create trigger trg_protect_profile
  before update on public.profiles
  for each row execute procedure public.protect_profile_columns();

-- ---------- Posts insert/update policies ----------
alter table if exists public.posts enable row level security;
drop policy if exists "posts_insert" on public.posts;
create policy "posts_insert" on public.posts for insert to authenticated
  with check (auth.uid() = author_id);
drop policy if exists "posts_update_own" on public.posts;
create policy "posts_update_own" on public.posts for update using (
  auth.uid() = author_id or public.is_staff()
);
drop policy if exists "posts_delete_own" on public.posts;
create policy "posts_delete_own" on public.posts for delete using (
  auth.uid() = author_id or public.is_staff()
);

-- ---------- Storage: avatars bucket policies ----------
-- Create bucket in Dashboard if missing: Storage → New bucket → name "avatars" → Public
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

drop policy if exists "Avatar public read" on storage.objects;
drop policy if exists "Avatar upload own" on storage.objects;
drop policy if exists "Avatar update own" on storage.objects;
drop policy if exists "Avatar delete own" on storage.objects;
drop policy if exists "avatars_public_read" on storage.objects;
drop policy if exists "avatars_insert_own" on storage.objects;
drop policy if exists "avatars_update_own" on storage.objects;
drop policy if exists "avatars_delete_own" on storage.objects;

create policy "avatars_public_read" on storage.objects
  for select using (bucket_id = 'avatars');

create policy "avatars_insert_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "avatars_update_own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "avatars_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Grants
grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;

select 'schema-v11 complete fix applied' as status;

-- ---------- Admin messages & profile change requests ----------
-- admin_messages uses sender_id (not user_id) – matches app + schema-v8
create table if not exists public.admin_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references public.profiles(id) on delete set null,
  subject text not null default '',
  body text not null default '',
  category text default 'general',
  status text default 'open',
  admin_reply text,
  replied_by uuid references public.profiles(id),
  replied_at timestamptz,
  created_at timestamptz default now()
);
alter table public.admin_messages add column if not exists sender_id uuid references public.profiles(id) on delete set null;
alter table public.admin_messages add column if not exists admin_reply text;
alter table public.admin_messages enable row level security;
drop policy if exists "admin_msg_select" on public.admin_messages;
drop policy if exists "admin_msg_insert" on public.admin_messages;
drop policy if exists "admin_msg_update" on public.admin_messages;
drop policy if exists "am_select" on public.admin_messages;
drop policy if exists "am_insert" on public.admin_messages;
drop policy if exists "am_update" on public.admin_messages;
create policy "am_select" on public.admin_messages for select using (
  auth.uid() = sender_id or public.is_staff()
);
create policy "am_insert" on public.admin_messages for insert to authenticated
  with check (auth.uid() = sender_id);
create policy "am_update" on public.admin_messages for update using (
  public.is_staff() or auth.uid() = sender_id
);

create table if not exists public.profile_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  field text not null,
  old_value text,
  new_value text,
  status text default 'pending',
  reviewed_by uuid references public.profiles(id),
  created_at timestamptz default now()
);
alter table public.profile_change_requests enable row level security;
drop policy if exists "pcr_select" on public.profile_change_requests;
create policy "pcr_select" on public.profile_change_requests for select using (
  auth.uid() = user_id or public.is_staff()
);
drop policy if exists "pcr_insert" on public.profile_change_requests;
create policy "pcr_insert" on public.profile_change_requests for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists "pcr_update" on public.profile_change_requests;
create policy "pcr_update" on public.profile_change_requests for update using (
  public.is_staff() or auth.uid() = user_id
);

-- Direct conversation RPC (secure membership create)
create or replace function public.start_direct_conversation(other_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  existing uuid;
  new_id uuid;
begin
  if me is null then
    raise exception 'Not authenticated';
  end if;
  if other_user is null or other_user = me then
    raise exception 'Invalid participant';
  end if;

  select c.id into existing
  from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = me
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = other_user
  where coalesce(c.is_group, false) = false
  limit 1;

  if existing is not null then
    return existing;
  end if;

  insert into public.conversations (is_group) values (false) returning id into new_id;
  insert into public.conversation_members (conversation_id, user_id) values (new_id, me);
  insert into public.conversation_members (conversation_id, user_id) values (new_id, other_user);
  return new_id;
end;
$$;

grant execute on function public.start_direct_conversation(uuid) to authenticated;

-- Groups helpers
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  education_level text,
  institution text,
  is_private boolean default false,
  created_by uuid references public.profiles(id),
  created_at timestamptz default now()
);
create table if not exists public.group_members (
  group_id uuid references public.groups(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  role text default 'member',
  joined_at timestamptz default now(),
  primary key (group_id, user_id)
);
create table if not exists public.group_join_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  status text default 'pending',
  created_at timestamptz default now(),
  unique (group_id, user_id)
);
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_join_requests enable row level security;

drop policy if exists "groups_select" on public.groups;
create policy "groups_select" on public.groups for select using (true);
drop policy if exists "groups_insert" on public.groups;
create policy "groups_insert" on public.groups for insert to authenticated with check (auth.uid() = created_by);
drop policy if exists "groups_update" on public.groups;
create policy "groups_update" on public.groups for update using (
  auth.uid() = created_by or public.is_staff()
  or exists (select 1 from public.group_members gm where gm.group_id = id and gm.user_id = auth.uid() and gm.role = 'admin')
);

drop policy if exists "gm_select" on public.group_members;
create policy "gm_select" on public.group_members for select using (true);
drop policy if exists "gm_insert" on public.group_members;
create policy "gm_insert" on public.group_members for insert to authenticated with check (true);
drop policy if exists "gm_delete" on public.group_members;
create policy "gm_delete" on public.group_members for delete using (
  auth.uid() = user_id or public.is_staff()
  or exists (select 1 from public.group_members gm where gm.group_id = group_members.group_id and gm.user_id = auth.uid() and gm.role = 'admin')
);

drop policy if exists "gjr_select" on public.group_join_requests;
create policy "gjr_select" on public.group_join_requests for select using (
  auth.uid() = user_id or public.is_staff()
  or exists (select 1 from public.group_members gm where gm.group_id = group_id and gm.user_id = auth.uid() and gm.role = 'admin')
);
drop policy if exists "gjr_insert" on public.group_join_requests;
create policy "gjr_insert" on public.group_join_requests for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "gjr_update" on public.group_join_requests;
create policy "gjr_update" on public.group_join_requests for update using (
  public.is_staff()
  or exists (select 1 from public.group_members gm where gm.group_id = group_id and gm.user_id = auth.uid() and gm.role = 'admin')
);

select 'schema-v11 admin + groups + DM rpc ready' as status;

-- ##### END schema-v11-complete-fix.sql #####

-- ##### BEGIN schema-v12-hotfix-user-id.sql #####
-- =========================================================
-- StudeCo schema-v12 hotfix
-- Fixes: ERROR 42703 column "user_id" does not exist
-- Cause: admin_messages (and similar) already exist with
--        sender_id, not user_id. CREATE IF NOT EXISTS skips
--        and later policies still referenced user_id.
-- Safe to re-run.
-- =========================================================

create extension if not exists "pgcrypto";

-- Staff helpers
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('platform_admin', 'moderator')
  );
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'platform_admin'
  );
$$;

grant execute on function public.is_staff() to authenticated, anon;
grant execute on function public.is_platform_admin() to authenticated, anon;

-- ---------- admin_messages (uses sender_id – matches app + v8) ----------
create table if not exists public.admin_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references public.profiles(id) on delete set null,
  subject text not null default '',
  body text not null default '',
  category text default 'general',
  status text default 'open',
  admin_reply text,
  replied_by uuid references public.profiles(id),
  replied_at timestamptz,
  created_at timestamptz default now()
);

-- If an older broken table was created with user_id only, map columns
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'admin_messages' and column_name = 'user_id'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'admin_messages' and column_name = 'sender_id'
  ) then
    alter table public.admin_messages rename column user_id to sender_id;
  end if;
end $$;

alter table public.admin_messages add column if not exists sender_id uuid references public.profiles(id) on delete set null;
alter table public.admin_messages add column if not exists subject text;
alter table public.admin_messages add column if not exists body text;
alter table public.admin_messages add column if not exists category text default 'general';
alter table public.admin_messages add column if not exists status text default 'open';
alter table public.admin_messages add column if not exists admin_reply text;
alter table public.admin_messages add column if not exists replied_by uuid references public.profiles(id);
alter table public.admin_messages add column if not exists replied_at timestamptz;
alter table public.admin_messages add column if not exists created_at timestamptz default now();

alter table public.admin_messages enable row level security;

drop policy if exists "admin_msg_select" on public.admin_messages;
drop policy if exists "admin_msg_insert" on public.admin_messages;
drop policy if exists "admin_msg_update" on public.admin_messages;
drop policy if exists "am_select" on public.admin_messages;
drop policy if exists "am_insert" on public.admin_messages;
drop policy if exists "am_update" on public.admin_messages;

create policy "am_select" on public.admin_messages for select using (
  auth.uid() = sender_id or public.is_staff() or public.is_platform_admin()
);
create policy "am_insert" on public.admin_messages for insert to authenticated
  with check (auth.uid() = sender_id);
create policy "am_update" on public.admin_messages for update using (
  public.is_staff() or public.is_platform_admin() or auth.uid() = sender_id
);

-- ---------- profile_change_requests ----------
create table if not exists public.profile_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  field text not null,
  old_value text,
  new_value text,
  status text default 'pending',
  reviewed_by uuid references public.profiles(id),
  created_at timestamptz default now()
);
alter table public.profile_change_requests enable row level security;
drop policy if exists "pcr_select" on public.profile_change_requests;
drop policy if exists "pcr_insert" on public.profile_change_requests;
drop policy if exists "pcr_update" on public.profile_change_requests;
create policy "pcr_select" on public.profile_change_requests for select using (
  auth.uid() = user_id or public.is_staff()
);
create policy "pcr_insert" on public.profile_change_requests for insert to authenticated
  with check (auth.uid() = user_id);
create policy "pcr_update" on public.profile_change_requests for update using (
  public.is_staff() or auth.uid() = user_id
);

-- ---------- Ensure critical columns exist on core tables ----------
alter table if exists public.tasks add column if not exists user_id uuid references public.profiles(id) on delete cascade;
alter table if exists public.tasks add column if not exists title text;
alter table if exists public.tasks add column if not exists due_date date;
alter table if exists public.tasks add column if not exists completed boolean default false;
alter table if exists public.tasks add column if not exists priority text default 'normal';
alter table if exists public.tasks add column if not exists notes text;
alter table if exists public.tasks add column if not exists category text default 'general';

alter table if exists public.notifications add column if not exists user_id uuid references public.profiles(id) on delete cascade;
alter table if exists public.notifications add column if not exists actor_id uuid references public.profiles(id) on delete set null;
alter table if exists public.notifications add column if not exists type text;
alter table if exists public.notifications add column if not exists title text;
alter table if exists public.notifications add column if not exists body text;
alter table if exists public.notifications add column if not exists link text;
alter table if exists public.notifications add column if not exists is_read boolean default false;

alter table if exists public.conversation_members add column if not exists user_id uuid references public.profiles(id) on delete cascade;
alter table if exists public.conversation_members add column if not exists conversation_id uuid;
alter table if exists public.conversation_members add column if not exists last_read_at timestamptz;

alter table if exists public.posts add column if not exists group_id uuid;
alter table if exists public.posts add column if not exists is_deleted boolean default false;
alter table if exists public.posts add column if not exists image_url text;

-- ---------- tasks RLS (only if user_id exists) ----------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tasks' and column_name = 'user_id'
  ) then
    alter table public.tasks enable row level security;
    execute 'drop policy if exists "tasks_select" on public.tasks';
    execute 'drop policy if exists "tasks_insert" on public.tasks';
    execute 'drop policy if exists "tasks_update" on public.tasks';
    execute 'drop policy if exists "tasks_delete" on public.tasks';
    execute 'drop policy if exists "tasks_all" on public.tasks';
    execute 'create policy "tasks_select" on public.tasks for select using (auth.uid() = user_id)';
    execute 'create policy "tasks_insert" on public.tasks for insert to authenticated with check (auth.uid() = user_id)';
    execute 'create policy "tasks_update" on public.tasks for update using (auth.uid() = user_id)';
    execute 'create policy "tasks_delete" on public.tasks for delete using (auth.uid() = user_id)';
  end if;
end $$;

-- ---------- notifications RLS ----------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'notifications' and column_name = 'user_id'
  ) then
    alter table public.notifications enable row level security;
    execute 'drop policy if exists "notif_select" on public.notifications';
    execute 'drop policy if exists "notif_update" on public.notifications';
    execute 'drop policy if exists "notif_insert_authenticated" on public.notifications';
    execute 'drop policy if exists "notif_insert" on public.notifications';
    execute 'create policy "notif_select" on public.notifications for select using (auth.uid() = user_id)';
    execute 'create policy "notif_update" on public.notifications for update using (auth.uid() = user_id)';
    execute 'create policy "notif_insert_authenticated" on public.notifications for insert to authenticated with check (auth.uid() = actor_id)';
  end if;
end $$;

-- ---------- DM RPC ----------
create or replace function public.start_direct_conversation(other_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  existing uuid;
  new_id uuid;
begin
  if me is null then raise exception 'Not authenticated'; end if;
  if other_user is null or other_user = me then raise exception 'Invalid participant'; end if;

  select c.id into existing
  from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.user_id = me
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.user_id = other_user
  where coalesce(c.is_group, false) = false
  limit 1;

  if existing is not null then return existing; end if;

  insert into public.conversations (is_group) values (false) returning id into new_id;
  insert into public.conversation_members (conversation_id, user_id) values (new_id, me);
  insert into public.conversation_members (conversation_id, user_id) values (new_id, other_user);
  return new_id;
end;
$$;
grant execute on function public.start_direct_conversation(uuid) to authenticated;

-- Storage avatars (ignore if storage schema missing)
do $$
begin
  insert into storage.buckets (id, name, public)
  values ('avatars', 'avatars', true)
  on conflict (id) do update set public = true;
exception when others then
  raise notice 'storage bucket skip: %', sqlerrm;
end $$;

select 'schema-v12 hotfix applied (admin_messages uses sender_id)' as status;

-- ##### END schema-v12-hotfix-user-id.sql #####

-- ##### BEGIN schema-v13-groups-polls-invites.sql #####
-- StudeCo Schema v13 – Group avatars, invites, polls + opportunity student posts
-- Apply AFTER schema-v11 / v12 in Supabase SQL Editor.
-- Safe to re-run (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).

-- ========== GROUPS: ensure all columns the app uses ==========
alter table public.groups add column if not exists avatar_url text;
alter table public.groups add column if not exists visibility text default 'public';
alter table public.groups add column if not exists group_type text default 'study';
alter table public.groups add column if not exists requires_approval boolean default false;
alter table public.groups add column if not exists is_institution_level boolean default false;
alter table public.groups add column if not exists is_private boolean default false;
alter table public.groups add column if not exists rules text default '';
alter table public.groups add column if not exists settings jsonb default '{}'::jsonb;
alter table public.groups add column if not exists education_level text;
alter table public.groups add column if not exists institution text;
alter table public.groups add column if not exists description text;
alter table public.groups add column if not exists created_by uuid references public.profiles(id);

alter table public.group_members add column if not exists role text default 'member';
alter table public.group_members add column if not exists joined_at timestamptz default now();

-- ========== GROUP INVITATIONS ==========
create table if not exists public.group_invitations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  invitee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz default now(),
  unique (group_id, invitee_id)
);
create index if not exists idx_group_invitations_invitee on public.group_invitations(invitee_id, status);

alter table public.group_invitations enable row level security;
drop policy if exists "gi_select" on public.group_invitations;
create policy "gi_select" on public.group_invitations for select using (
  auth.uid() = inviter_id or auth.uid() = invitee_id
  or exists (select 1 from public.group_members gm where gm.group_id = group_id and gm.user_id = auth.uid() and gm.role = 'admin')
);
drop policy if exists "gi_insert" on public.group_invitations;
create policy "gi_insert" on public.group_invitations for insert to authenticated with check (
  auth.uid() = inviter_id
  and exists (select 1 from public.group_members gm where gm.group_id = group_id and gm.user_id = auth.uid())
);
drop policy if exists "gi_update" on public.group_invitations;
create policy "gi_update" on public.group_invitations for update using (
  auth.uid() = invitee_id or auth.uid() = inviter_id
);
grant select, insert, update on public.group_invitations to authenticated;

-- ========== GROUP POLLS ==========
create table if not exists public.group_polls (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  question text not null,
  options jsonb not null default '[]'::jsonb,
  closes_at timestamptz,
  is_closed boolean default false,
  created_at timestamptz default now()
);
create index if not exists idx_group_polls_group on public.group_polls(group_id, created_at desc);

create table if not exists public.group_poll_votes (
  poll_id uuid not null references public.group_polls(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  option_index int not null,
  created_at timestamptz default now(),
  primary key (poll_id, user_id)
);

alter table public.group_polls enable row level security;
alter table public.group_poll_votes enable row level security;

drop policy if exists "gp_select" on public.group_polls;
create policy "gp_select" on public.group_polls for select using (
  exists (select 1 from public.group_members gm where gm.group_id = group_id and gm.user_id = auth.uid())
);
drop policy if exists "gp_insert" on public.group_polls;
create policy "gp_insert" on public.group_polls for insert to authenticated with check (
  auth.uid() = created_by
  and exists (select 1 from public.group_members gm where gm.group_id = group_id and gm.user_id = auth.uid())
);
drop policy if exists "gp_update" on public.group_polls;
create policy "gp_update" on public.group_polls for update using (
  auth.uid() = created_by
  or exists (select 1 from public.group_members gm where gm.group_id = group_id and gm.user_id = auth.uid() and gm.role = 'admin')
);

drop policy if exists "gpv_select" on public.group_poll_votes;
create policy "gpv_select" on public.group_poll_votes for select using (
  exists (
    select 1 from public.group_polls p
    join public.group_members gm on gm.group_id = p.group_id
    where p.id = poll_id and gm.user_id = auth.uid()
  )
);
drop policy if exists "gpv_insert" on public.group_poll_votes;
create policy "gpv_insert" on public.group_poll_votes for insert to authenticated with check (
  auth.uid() = user_id
);
drop policy if exists "gpv_update" on public.group_poll_votes;
create policy "gpv_update" on public.group_poll_votes for update using (auth.uid() = user_id);

grant select, insert, update on public.group_polls to authenticated;
grant select, insert, update on public.group_poll_votes to authenticated;

-- ========== OPPORTUNITIES: student posts ==========
alter table if exists public.opportunities add column if not exists created_by uuid references public.profiles(id);
alter table if exists public.opportunities add column if not exists is_active boolean default true;
alter table if exists public.opportunities add column if not exists link text;
alter table if exists public.opportunities add column if not exists visibility text default 'public';
alter table if exists public.opportunities add column if not exists education_level text;
alter table if exists public.opportunities add column if not exists programme text;
alter table if exists public.opportunities add column if not exists institution text;
alter table if exists public.opportunities add column if not exists deadline date;
alter table if exists public.opportunities add column if not exists category text default 'event';
alter table if exists public.opportunities add column if not exists description text;

-- Ensure students can insert opportunities
drop policy if exists "opp_insert" on public.opportunities;
drop policy if exists "opp_insert_admin_or_auth" on public.opportunities;
drop policy if exists "opportunities_insert" on public.opportunities;
drop policy if exists "opp_insert_authenticated" on public.opportunities;
create policy "opp_insert_authenticated" on public.opportunities
  for insert to authenticated with check (auth.uid() = created_by or created_by is null);

-- ========== FEATURE FLAGS ==========
insert into public.feature_flags (key, enabled, description, label)
values
  ('group_avatars', true, 'Allow group profile pictures', 'Group avatars'),
  ('group_polls', true, 'Allow polls inside groups', 'Group polls'),
  ('opportunity_user_posts', true, 'Allow students to post opportunities', 'Student opportunity posts'),
  ('notif_messages', true, 'Desktop/phone alerts for messages', 'Message notifications'),
  ('notif_groups', true, 'Alerts for group activity', 'Group notifications'),
  ('notif_social', true, 'Likes, comments, friends', 'Social notifications'),
  ('notif_admin', true, 'Admin/account change alerts', 'Admin notifications')
on conflict (key) do nothing;

-- Optional Realtime (Dashboard → Database → Publications if preferred):
-- alter publication supabase_realtime add table public.group_polls;
-- alter publication supabase_realtime add table public.group_poll_votes;
-- alter publication supabase_realtime add table public.group_invitations;
-- alter publication supabase_realtime add table public.messages;
-- alter publication supabase_realtime add table public.notifications;
-- alter publication supabase_realtime add table public.profiles;

-- ##### END schema-v13-groups-polls-invites.sql #####

-- ##### BEGIN schema-v14-blocks-comments.sql #####
-- StudeCo Schema v14 – Block enforcement for messaging + comment parent_id safety
-- Apply after schema-v13.

-- Ensure comment threading column exists
alter table public.post_comments add column if not exists parent_id uuid references public.post_comments(id) on delete cascade;
create index if not exists idx_post_comments_parent on public.post_comments(parent_id);
create index if not exists idx_post_comments_post on public.post_comments(post_id, created_at);

-- Helper: true if either user blocked the other
create or replace function public.users_blocked(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'blocked'
      and (
        (f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a)
      )
  );
$$;

grant execute on function public.users_blocked(uuid, uuid) to authenticated;

-- Block message inserts when participants are blocked
drop policy if exists "msg_insert" on public.messages;
drop policy if exists "msg_insert_blocked_check" on public.messages;
create policy "msg_insert_blocked_check" on public.messages
  for insert to authenticated
  with check (
    auth.uid() = sender_id
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = messages.conversation_id
        and cm.user_id = auth.uid()
    )
    and not exists (
      select 1
      from public.conversation_members other
      where other.conversation_id = messages.conversation_id
        and other.user_id <> auth.uid()
        and public.users_blocked(auth.uid(), other.user_id)
    )
  );

-- Harden conversation member insert: cannot add yourself into a chat with someone you blocked / blocked you
-- (covers start of new DMs when members are inserted)
drop policy if exists "cm_insert" on public.conversation_members;
drop policy if exists "cm_insert_no_block" on public.conversation_members;
create policy "cm_insert_no_block" on public.conversation_members
  for insert to authenticated
  with check (
    auth.uid() = user_id
    or not public.users_blocked(auth.uid(), user_id)
  );

-- Optional: prevent starting friendship message path when blocked is already handled in app
-- Friendships block status is the source of truth

comment on function public.users_blocked is 'True if a block exists either direction between two users';

-- ##### END schema-v14-blocks-comments.sql #####

-- ##### BEGIN schema-v15-admin-apply.sql #####
-- StudeCo Schema v15 – Admin can apply profile changes + reliable feature flags
-- Run after v13/v14 in Supabase SQL Editor.

-- Ensure is_platform_admin exists and is stable
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'platform_admin'
      and coalesce(p.is_suspended, false) = false
  );
$$;
grant execute on function public.is_platform_admin() to authenticated, anon;

-- Admins can UPDATE any profile (institution, verify, plan, suspend, etc.)
drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_admin" on public.profiles
  for update
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- Protect trigger still allows admins to change privileged columns
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    new.role := old.role;
    new.is_verified := old.is_verified;
    new.is_suspended := old.is_suspended;
    new.suspended_reason := old.suspended_reason;
    new.plan := old.plan;
    if new.email is distinct from old.email then
      new.email := old.email;
    end if;
    if new.email_verified is distinct from old.email_verified then
      new.email_verified := old.email_verified;
    end if;
    -- Students cannot self-verify institution
    if new.institution_verified is distinct from old.institution_verified then
      new.institution_verified := old.institution_verified;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_profile on public.profiles;
create trigger trg_protect_profile
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- Feature flags: admin full access + everyone can read
alter table public.feature_flags enable row level security;
drop policy if exists "flags_select" on public.feature_flags;
create policy "flags_select" on public.feature_flags for select using (true);
drop policy if exists "flags_admin" on public.feature_flags;
drop policy if exists "flags_admin_all" on public.feature_flags;
create policy "flags_admin_all" on public.feature_flags
  for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- Ensure flag columns exist
alter table public.feature_flags add column if not exists description text;
alter table public.feature_flags add column if not exists label text;
alter table public.feature_flags add column if not exists updated_at timestamptz default now();
alter table public.feature_flags add column if not exists updated_by uuid;

-- profile_change_requests: admin can update status
drop policy if exists "pcr_update" on public.profile_change_requests;
drop policy if exists "pcr_update_admin" on public.profile_change_requests;
create policy "pcr_update_admin" on public.profile_change_requests
  for update using (
    public.is_platform_admin()
    or auth.uid() = user_id
  )
  with check (
    public.is_platform_admin()
    or auth.uid() = user_id
  );

-- Institution / verification columns on profiles
alter table public.profiles add column if not exists institution_verified boolean default false;
alter table public.profiles add column if not exists pending_institution text;
alter table public.profiles add column if not exists education_level text;
alter table public.profiles add column if not exists institution text;

comment on policy "profiles_update_admin" on public.profiles is
  'Platform admins may update any profile so institution approvals and verifies apply in real time';

-- ##### END schema-v15-admin-apply.sql #####

-- ##### BEGIN schema-v16-phase1-security.sql #####
-- =========================================================
-- Stude-Co Schema v16 – Phase 1 Security Hardening
-- SAFE / BACKWARD-COMPATIBLE. Apply on DEV/staging first.
-- Run AFTER schema-v15-admin-apply.sql
-- Does NOT drop existing data or break prior policies.
-- =========================================================

-- ---------- 1. AI usage tracking (server-side quota foundation) ----------
create table if not exists public.ai_usage (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  request_count int default 1,
  tokens_in int default 0,
  tokens_out int default 0,
  model text,
  day date default (timezone('utc', now()))::date not null,
  created_at timestamptz default now(),
  unique (user_id, day)
);

alter table public.ai_usage enable row level security;

drop policy if exists "ai_usage_select_own" on public.ai_usage;
create policy "ai_usage_select_own" on public.ai_usage
  for select to authenticated using (auth.uid() = user_id);

-- Inserts/updates only via service role (backend). No client insert policy.
drop policy if exists "ai_usage_insert" on public.ai_usage;
drop policy if exists "ai_usage_update" on public.ai_usage;

create index if not exists idx_ai_usage_user_day on public.ai_usage (user_id, day);

-- ---------- 2. Stricter conversation membership (prevent arbitrary join) ----------
-- Ensure only participants can insert themselves into a conversation they already belong to,
-- or via trusted RPC. Tighten any open insert policies.

drop policy if exists "cm_insert" on public.conversation_members;
drop policy if exists "conversation_members_insert" on public.conversation_members;
drop policy if exists "cm_insert_self" on public.conversation_members;

-- Allow insert only when the actor is already a member of the conversation
-- OR when creating the first membership for a brand-new conversation they own
-- (application code + security-definer RPC should be the primary path).
create policy "cm_insert_member_or_owner" on public.conversation_members
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and (
      exists (
        select 1 from public.conversation_members existing
        where existing.conversation_id = conversation_members.conversation_id
          and existing.user_id = auth.uid()
      )
      or not exists (
        select 1 from public.conversation_members existing
        where existing.conversation_id = conversation_members.conversation_id
      )
    )
  );

-- ---------- 3. Messages: prevent non-members from inserting ----------
drop policy if exists "msg_insert" on public.messages;
drop policy if exists "messages_insert" on public.messages;
create policy "msg_insert_member" on public.messages
  for insert to authenticated
  with check (
    auth.uid() = sender_id
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = messages.conversation_id
        and cm.user_id = auth.uid()
    )
  );

-- ---------- 4. Group posts visibility helper (idempotent) ----------
-- Ensure private group content is not readable by non-members.
-- (Relies on posts.group_id + group_members; adjust if policy name differs.)

do $$
begin
  if exists (select 1 from pg_policies where tablename = 'posts' and policyname = 'posts_select') then
    execute 'drop policy if exists "posts_select" on public.posts';
  end if;
exception when others then null;
end $$;

-- Prefer a single coherent select policy that respects group membership.
drop policy if exists "posts_select_visible" on public.posts;
create policy "posts_select_visible" on public.posts
  for select using (
    coalesce(is_deleted, false) = false
    and (
      group_id is null
      or exists (
        select 1 from public.group_members gm
        where gm.group_id = posts.group_id and gm.user_id = auth.uid()
      )
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role in ('platform_admin', 'moderator')
      )
    )
  );

-- ---------- 5. Notifications: actor must be the authenticated user ----------
drop policy if exists "notifications_insert" on public.notifications;
drop policy if exists "notif_insert" on public.notifications;
create policy "notifications_insert_own_actor" on public.notifications
  for insert to authenticated
  with check (
    auth.uid() = actor_id
    or actor_id is null
  );

-- ---------- 6. Opportunities: restrict open insert (prefer moderated / admin) ----------
-- Students may still submit if feature flag allows; policy remains open for authenticated
-- but we add a note that application + admin moderation is required.
-- Optional tighter policy (commented – enable only after admin review UI is confirmed):
-- drop policy if exists "opportunities_insert" on public.opportunities;
-- create policy "opportunities_insert_auth" on public.opportunities
--   for insert to authenticated with check (auth.uid() = created_by);

-- ---------- 7. Blocked users cannot message (helper for RLS) ----------
create or replace function public.is_blocked_pair(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'blocked'
      and (
        (f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a)
      )
  );
$$;

-- ---------- 8. Profiles: ensure role column has safe default ----------
alter table public.profiles
  alter column role set default 'student';

-- Ensure role check constraint if missing (idempotent)
do $$
begin
  alter table public.profiles
    add constraint profiles_role_check
    check (role in ('student', 'moderator', 'platform_admin', 'institution_moderator'));
exception when duplicate_object then null;
end $$;

-- ---------- 9. Indexes for common secure lookups ----------
create index if not exists idx_group_members_user on public.group_members (user_id);
create index if not exists idx_conversation_members_user on public.conversation_members (user_id);
create index if not exists idx_friendships_pair on public.friendships (requester_id, addressee_id);
create index if not exists idx_messages_sender on public.messages (sender_id, created_at desc);

-- ---------- 10. Grants (minimal) ----------
grant select on public.ai_usage to authenticated;
-- no insert/update/delete to authenticated for ai_usage

select 'schema-v16-phase1-security ready – apply on DEV/staging first' as status;

-- ##### END schema-v16-phase1-security.sql #####

-- ##### BEGIN schema-v17-web-push.sql #####
-- Stude-Co schema v17 – Web Push subscriptions
-- Apply after schema-v16.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (endpoint)
);

create index if not exists idx_push_subs_user on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_select_own" on public.push_subscriptions;
create policy "push_select_own" on public.push_subscriptions
  for select using (auth.uid() = user_id);

drop policy if exists "push_insert_own" on public.push_subscriptions;
create policy "push_insert_own" on public.push_subscriptions
  for insert with check (auth.uid() = user_id);

drop policy if exists "push_update_own" on public.push_subscriptions;
create policy "push_update_own" on public.push_subscriptions
  for update using (auth.uid() = user_id);

drop policy if exists "push_delete_own" on public.push_subscriptions;
create policy "push_delete_own" on public.push_subscriptions
  for delete using (auth.uid() = user_id);

-- Service role bypasses RLS for sending pushes from the Express backend.

comment on table public.push_subscriptions is 'Browser Web Push subscriptions (VAPID). One row per endpoint.';

-- ##### END schema-v17-web-push.sql #####

-- ##### BEGIN schema-v18-admin-live.sql #####
-- Stude-Co schema v18 – Admin → user live enforcement support
-- Apply after v17. Enables Realtime for profile + feature flag changes.

-- Ensure suspended_reason exists
alter table public.profiles add column if not exists suspended_reason text;
alter table public.profiles add column if not exists suspended_at timestamptz;

-- Touch trigger: keep updated_at fresh so clients can poll if needed
alter table public.profiles add column if not exists updated_at timestamptz default now();

create or replace function public.tg_profiles_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  if new.is_suspended is true and (old.is_suspended is distinct from true) then
    new.suspended_at = now();
  end if;
  if new.is_suspended is false then
    new.suspended_at = null;
    new.suspended_reason = null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_touch on public.profiles;
create trigger trg_profiles_touch
  before update on public.profiles
  for each row execute function public.tg_profiles_touch();

-- Feature flags updated_at
alter table public.feature_flags add column if not exists updated_at timestamptz default now();
create or replace function public.tg_flags_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists trg_flags_touch on public.feature_flags;
create trigger trg_flags_touch
  before update on public.feature_flags
  for each row execute function public.tg_flags_touch();

-- REALTIME: In Supabase Dashboard → Database → Replication,
-- enable publication for tables:
--   public.profiles
--   public.feature_flags
--   public.notifications
--   public.messages
-- Or run (service role / dashboard SQL):
-- alter publication supabase_realtime add table public.profiles;
-- alter publication supabase_realtime add table public.feature_flags;

comment on column public.profiles.suspended_reason is 'Set by platform admin when suspending; cleared on unsuspend';

-- ##### END schema-v18-admin-live.sql #####

-- ##### BEGIN fix-rls-v2.sql #####
-- =========================================================
-- StudeCo RLS v2 – complete policies
-- =========================================================

do $$
declare r record;
begin
  for r in (select policyname, tablename from pg_policies where schemaname = 'public') loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_comments enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_join_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.notifications enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.marketplace_listings enable row level security;
alter table public.resources enable row level security;
alter table public.tasks enable row level security;
alter table public.opportunities enable row level security;

-- PROFILES
create policy "profiles_select" on public.profiles for select using (true);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);

-- POSTS
create policy "posts_select" on public.posts for select using (true);
create policy "posts_insert" on public.posts for insert to authenticated with check (auth.uid() = author_id);
create policy "posts_update_own" on public.posts for update using (auth.uid() = author_id);
create policy "posts_delete_own" on public.posts for delete using (auth.uid() = author_id);

-- LIKES
create policy "likes_select" on public.post_likes for select using (true);
create policy "likes_insert" on public.post_likes for insert to authenticated with check (auth.uid() = user_id);
create policy "likes_delete" on public.post_likes for delete using (auth.uid() = user_id);

-- COMMENTS
create policy "comments_select" on public.post_comments for select using (true);
create policy "comments_insert" on public.post_comments for insert to authenticated with check (auth.uid() = author_id);
create policy "comments_delete" on public.post_comments for delete using (auth.uid() = author_id);

-- GROUPS
create policy "groups_select" on public.groups for select using (true);
create policy "groups_insert" on public.groups for insert to authenticated with check (auth.uid() = created_by);
create policy "groups_update" on public.groups for update using (auth.uid() = created_by);

-- GROUP MEMBERS
create policy "gm_select" on public.group_members for select using (true);
create policy "gm_insert" on public.group_members for insert to authenticated with check (auth.uid() = user_id or exists (
  select 1 from public.group_members m where m.group_id = group_id and m.user_id = auth.uid() and m.role in ('admin','moderator')
));
create policy "gm_delete" on public.group_members for delete using (
  auth.uid() = user_id or exists (
    select 1 from public.group_members m where m.group_id = group_id and m.user_id = auth.uid() and m.role = 'admin'
  )
);
create policy "gm_update" on public.group_members for update using (
  exists (select 1 from public.group_members m where m.group_id = group_id and m.user_id = auth.uid() and m.role = 'admin')
);

-- JOIN REQUESTS
create policy "gjr_select" on public.group_join_requests for select using (
  auth.uid() = user_id or exists (
    select 1 from public.group_members m where m.group_id = group_id and m.user_id = auth.uid() and m.role in ('admin','moderator')
  )
);
create policy "gjr_insert" on public.group_join_requests for insert to authenticated with check (auth.uid() = user_id);
create policy "gjr_update" on public.group_join_requests for update using (
  exists (select 1 from public.group_members m where m.group_id = group_id and m.user_id = auth.uid() and m.role in ('admin','moderator'))
);

-- FRIENDSHIPS
create policy "friends_select" on public.friendships for select using (
  auth.uid() = requester_id or auth.uid() = addressee_id
);
create policy "friends_insert" on public.friendships for insert to authenticated with check (auth.uid() = requester_id);
create policy "friends_update" on public.friendships for update using (
  auth.uid() = addressee_id or auth.uid() = requester_id
);
create policy "friends_delete" on public.friendships for delete using (
  auth.uid() = requester_id or auth.uid() = addressee_id
);

-- NOTIFICATIONS
create policy "notif_select" on public.notifications for select using (auth.uid() = user_id);
create policy "notif_insert" on public.notifications for insert to authenticated with check (true);
create policy "notif_update" on public.notifications for update using (auth.uid() = user_id);
create policy "notif_delete" on public.notifications for delete using (auth.uid() = user_id);

-- CONVERSATIONS
create policy "conv_select" on public.conversations for select using (
  exists (select 1 from public.conversation_members cm where cm.conversation_id = id and cm.user_id = auth.uid())
);
create policy "conv_insert" on public.conversations for insert to authenticated with check (true);

-- CONV MEMBERS
create policy "cm_select" on public.conversation_members for select using (true);
create policy "cm_insert" on public.conversation_members for insert to authenticated with check (true);
create policy "cm_delete" on public.conversation_members for delete using (auth.uid() = user_id);

-- MESSAGES
create policy "msg_select" on public.messages for select using (
  exists (select 1 from public.conversation_members cm where cm.conversation_id = conversation_id and cm.user_id = auth.uid())
);
create policy "msg_insert" on public.messages for insert to authenticated with check (auth.uid() = sender_id);

-- MARKETPLACE
create policy "mkt_select" on public.marketplace_listings for select using (true);
create policy "mkt_insert" on public.marketplace_listings for insert to authenticated with check (auth.uid() = seller_id);
create policy "mkt_update" on public.marketplace_listings for update using (auth.uid() = seller_id) with check (auth.uid() = seller_id);
create policy "mkt_delete" on public.marketplace_listings for delete using (auth.uid() = seller_id);

-- RESOURCES
create policy "res_select" on public.resources for select using (true);
create policy "res_insert" on public.resources for insert to authenticated with check (auth.uid() = uploader_id);
create policy "res_delete" on public.resources for delete using (auth.uid() = uploader_id);

-- TASKS
create policy "tasks_all" on public.tasks for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- OPPORTUNITIES
create policy "opp_select" on public.opportunities for select using (true);
create policy "opp_insert" on public.opportunities for insert to authenticated with check (true);

grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;

select 'RLS v2 applied successfully' as status;

-- ##### END fix-rls-v2.sql #####

-- ##### FINAL SEED: ensure critical feature flags exist #####
insert into public.feature_flags (key, enabled, label, description) values
  ('marketplace', true, 'Marketplace', 'Campus marketplace'),
  ('resources', true, 'Study Hub', 'Academic resources'),
  ('messaging', true, 'Messaging', 'Direct messages'),
  ('planner', true, 'Planner', 'Student planner'),
  ('aiTutor', true, 'AI Tutor', 'AI study help (needs backend keys)'),
  ('opportunities', true, 'Opportunities', 'Scholarships and events'),
  ('opportunity_user_posts', true, 'Student opportunity posts', 'Allow students to post opportunities'),
  ('friends', true, 'Friends', 'Friend requests'),
  ('notifications', true, 'Notifications', 'In-app notifications'),
  ('email_verification', true, 'Email verification', 'Require confirmed email'),
  ('uploads_posts', true, 'Post uploads', 'Images on posts'),
  ('uploads_chat', true, 'Chat uploads', 'Message attachments'),
  ('uploads_resources', true, 'Resource uploads', 'Study Hub files'),
  ('uploads_avatar', true, 'Avatar uploads', 'Profile photos'),
  ('group_avatars', true, 'Group avatars', 'Group profile pictures'),
  ('group_polls', true, 'Group polls', 'Polls inside groups'),
  ('notif_messages', true, 'Message alerts', 'Notification preference'),
  ('notif_groups', true, 'Group alerts', 'Notification preference'),
  ('notif_social', true, 'Social alerts', 'Notification preference'),
  ('notif_admin', true, 'Admin alerts', 'Notification preference')
on conflict (key) do nothing;

-- ##### Storage bucket note (run in dashboard if missing) #####
-- insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
-- on conflict (id) do nothing;

-- ##### Realtime publication (may require dashboard if not permitted via SQL) #####
do $$
begin
  begin
    execute 'alter publication supabase_realtime add table public.profiles';
  exception when others then null;
  end;
  begin
    execute 'alter publication supabase_realtime add table public.feature_flags';
  exception when others then null;
  end;
  begin
    execute 'alter publication supabase_realtime add table public.notifications';
  exception when others then null;
  end;
  begin
    execute 'alter publication supabase_realtime add table public.messages';
  exception when others then null;
  end;
  begin
    execute 'alter publication supabase_realtime add table public.posts';
  exception when others then null;
  end;
end $$;

-- ##### Quick verification #####
do $$
declare
  missing text := '';
  t text;
begin
  foreach t in array array[
    'profiles','posts','post_likes','post_comments','post_bookmarks','post_shares',
    'groups','group_members','group_join_requests','group_invitations','group_polls','group_poll_votes',
    'friendships','notifications','conversations','conversation_members','messages',
    'marketplace_listings','resources','resource_bookmarks','tasks','opportunities','saved_opportunities',
    'feature_flags','reports','admin_audit','admin_messages','profile_change_requests',
    'ai_usage','push_subscriptions'
  ]
  loop
    if not exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = t
    ) then
      missing := missing || t || ', ';
    end if;
  end loop;
  if missing <> '' then
    raise warning 'Stude-Co schema missing tables: %', missing;
  else
    raise notice 'Stude-Co PRODUCTION_SCHEMA: all critical tables present.';
  end if;
end $$;
