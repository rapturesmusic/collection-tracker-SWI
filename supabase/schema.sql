-- Collection Tracker SWI schema. Run in Supabase SQL Editor.
-- Then: Authentication > Providers > Email: enable. Authentication > Settings:
-- disable public sign-ups (registration goes through register-invite Edge Function).
create extension if not exists pgcrypto;

create table public.profiles(
 id uuid primary key references auth.users(id) on delete cascade,
 username text unique not null check(username ~ '^[a-z0-9_.]{3,20}$'),
 display_name text not null default '', bio text not null default '' check(char_length(bio)<=160),
 avatar_url text, is_admin boolean not null default false, is_private boolean not null default false,
 disabled boolean not null default false, created_at timestamptz not null default now());
create table public.invites(
 id uuid primary key default gen_random_uuid(), code_hash text unique not null,
 created_by uuid references public.profiles(id), max_uses int not null default 1 check(max_uses>0),
 uses int not null default 0, expires_at timestamptz, revoked boolean not null default false,
 created_at timestamptz not null default now());
create table public.owned(user_id uuid references public.profiles(id) on delete cascade,
 game_id text not null, platform text not null check(platform in('switch1','switch2')),
 via text not null default 'scan', created_at timestamptz not null default now(),
 primary key(user_id,game_id,platform));
create table public.wishlist(user_id uuid references public.profiles(id) on delete cascade,
 game_id text not null, created_at timestamptz not null default now(), primary key(user_id,game_id));
create table public.notes(user_id uuid references public.profiles(id) on delete cascade,
 game_id text not null, body text not null default '', primary key(user_id,game_id));
create table public.custom_games(id uuid primary key default gen_random_uuid(),
 owner_id uuid references public.profiles(id) on delete cascade, title text not null,
 platform text not null default 'switch1', series text not null default 'Standalone & One-offs',
 created_at timestamptz not null default now());
create table public.barcodes(code text primary key, game_id text not null, platform text not null,
 created_by uuid references public.profiles(id), created_at timestamptz not null default now());
create table public.barcode_conflicts(id uuid primary key default gen_random_uuid(), code text not null,
 proposed_game_id text not null, proposed_platform text not null,
 reported_by uuid references public.profiles(id), resolved boolean not null default false,
 created_at timestamptz not null default now());
create table public.follows(follower_id uuid references public.profiles(id) on delete cascade,
 following_id uuid references public.profiles(id) on delete cascade,
 status text not null default 'active' check(status in('active','pending')),
 created_at timestamptz not null default now(), primary key(follower_id,following_id),
 check(follower_id<>following_id));
create table public.blocks(blocker_id uuid references public.profiles(id) on delete cascade,
 blocked_id uuid references public.profiles(id) on delete cascade, primary key(blocker_id,blocked_id));
create table public.reports(id uuid primary key default gen_random_uuid(),
 reporter_id uuid references public.profiles(id), reported_id uuid references public.profiles(id),
 reason text not null default '', created_at timestamptz not null default now());
create table public.notifications(id uuid primary key default gen_random_uuid(),
 user_id uuid references public.profiles(id) on delete cascade, kind text not null,
 body text not null, read boolean not null default false, created_at timestamptz not null default now());
create table public.activity(id uuid primary key default gen_random_uuid(),
 user_id uuid references public.profiles(id) on delete cascade, kind text not null,
 game_id text, body text not null, created_at timestamptz not null default now());
create table public.trophies(user_id uuid references public.profiles(id) on delete cascade,
 series text not null, tier text not null, earned_at timestamptz not null default now(),
 seen boolean not null default false, primary key(user_id,series));
create table public.collector_tiers(user_id uuid references public.profiles(id) on delete cascade,
 tier text not null, earned_at timestamptz not null default now(), seen boolean not null default false,
 primary key(user_id,tier));

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public as
$$ select coalesce((select is_admin and not disabled from profiles where id=auth.uid()),false) $$;
create or replace function public.can_view(target uuid) returns boolean language sql stable security definer set search_path=public as
$$ select auth.uid() is not null and not exists(select 1 from blocks b where (b.blocker_id=auth.uid() and b.blocked_id=target) or (b.blocked_id=auth.uid() and b.blocker_id=target))
 and (target=auth.uid() or public.is_admin() or exists(select 1 from profiles p where p.id=target and not p.disabled and (not p.is_private or exists(select 1 from follows f where f.follower_id=auth.uid() and f.following_id=target and f.status='active')))) $$;

alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.owned enable row level security;
alter table public.wishlist enable row level security;
alter table public.notes enable row level security;
alter table public.custom_games enable row level security;
alter table public.barcodes enable row level security;
alter table public.barcode_conflicts enable row level security;
alter table public.follows enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;
alter table public.activity enable row level security;
alter table public.trophies enable row level security;
alter table public.collector_tiers enable row level security;

-- Profiles: members see stubs of everyone (app hides private detail), edit own; admin edits flags.
create policy profiles_read on public.profiles for select to authenticated using(not disabled or id=auth.uid() or public.is_admin());
create policy profiles_update on public.profiles for update to authenticated using(id=auth.uid() or public.is_admin())
 with check(id=auth.uid() or public.is_admin());
-- Invites: admin only (codes stored hashed; plaintext shown once by app).
create policy invites_admin on public.invites for all to authenticated using(public.is_admin()) with check(public.is_admin());
-- Owned: view per visibility, mutate own only. Members scan-unlock enforced in app + via check:
-- catalogue unlock insert requires via='scan' unless admin; re-lock (delete) own always.
create policy owned_read on public.owned for select to authenticated using(public.can_view(user_id));
create policy owned_insert on public.owned for insert to authenticated with check(user_id=auth.uid() and (via='scan' or public.is_admin()));
create policy owned_delete on public.owned for delete to authenticated using(user_id=auth.uid());
create policy wishlist_own on public.wishlist for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy notes_own on public.notes for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy custom_own on public.custom_games for all to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
create policy barcodes_read on public.barcodes for select to authenticated using(true);
create policy barcodes_insert on public.barcodes for insert to authenticated with check(created_by=auth.uid());
create policy barcodes_admin on public.barcodes for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy conflicts_insert on public.barcode_conflicts for insert to authenticated with check(reported_by=auth.uid());
create policy conflicts_admin on public.barcode_conflicts for select to authenticated using(public.is_admin() or reported_by=auth.uid());
create policy conflicts_update on public.barcode_conflicts for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy follows_read on public.follows for select to authenticated using(follower_id=auth.uid() or following_id=auth.uid() or public.can_view(following_id));
create policy follows_insert on public.follows for insert to authenticated with check(follower_id=auth.uid());
create policy follows_update on public.follows for update to authenticated using(follower_id=auth.uid() or following_id=auth.uid());
create policy follows_delete on public.follows for delete to authenticated using(follower_id=auth.uid() or following_id=auth.uid());
create policy blocks_own on public.blocks for all to authenticated using(blocker_id=auth.uid()) with check(blocker_id=auth.uid());
create policy reports_insert on public.reports for insert to authenticated with check(reporter_id=auth.uid());
create policy reports_admin on public.reports for select to authenticated using(public.is_admin());
create policy notif_own on public.notifications for select to authenticated using(user_id=auth.uid());
create policy notif_update on public.notifications for update to authenticated using(user_id=auth.uid());
create policy notif_insert on public.notifications for insert to authenticated with check(true);
create policy activity_read on public.activity for select to authenticated using(public.can_view(user_id));
create policy activity_insert on public.activity for insert to authenticated with check(user_id=auth.uid());
create policy trophies_read on public.trophies for select to authenticated using(public.can_view(user_id));
create policy trophies_write on public.trophies for insert to authenticated with check(user_id=auth.uid());
create policy trophies_update on public.trophies for update to authenticated using(user_id=auth.uid());
create policy tiers_read on public.collector_tiers for select to authenticated using(public.can_view(user_id));
create policy tiers_write on public.collector_tiers for insert to authenticated with check(user_id=auth.uid());
create policy tiers_update on public.collector_tiers for update to authenticated using(user_id=auth.uid());

-- Seed the four verified barcode mappings (UPC-A).
insert into public.barcodes(code,game_id,platform) values
 ('045496905453','mario-kart-world','switch2'),
 ('045496590673','super-mario-odyssey','switch1'),
 ('045496596804','the-legend-of-zelda-tears-of-the-kingdom','switch1'),
 ('045496905460','the-legend-of-zelda-tears-of-the-kingdom','switch2')
on conflict (code) do nothing;

-- FIRST ADMIN: 1) Authentication > Users > Add user (email+password, auto-confirm).
-- 2) Run with that user's UUID/email:
-- insert into public.profiles(id,username,display_name,is_admin)
-- select id,'raptures','Dhairya',true from auth.users where email='info.rapturesmusic@gmail.com';
