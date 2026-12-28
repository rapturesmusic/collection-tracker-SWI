-- Collection Tracker SWI — security fix 2 (28 Dec 2026 tester report)
-- Run in Supabase SQL Editor. Idempotent; safe to re-run. No data deleted.
-- ALSO REQUIRED in dashboard: Authentication > Settings > disable public
-- sign-ups (live check 28 Dec: disable_signup=false). Until then, RLS below
-- means an auth user with no profile (public sign-up) can read/write nothing.
-- Redeploy Edge Functions login-username + register-invite after this.

-- Columns
alter table public.profiles add column if not exists username_changed_at timestamptz;
alter table public.barcodes add column if not exists status text not null default 'approved'
  check (status in ('approved','pending'));
-- Existing mappings were first-write taught; keep them approved (seeded + taught).
update public.barcodes set status='approved' where status is null;

-- Helpers: an active member = profile exists and not disabled.
create or replace function public.is_member() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from profiles where id=auth.uid() and not disabled) $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public as
$$ select coalesce((select is_admin and not disabled from profiles where id=auth.uid()),false) $$;
create or replace function public.can_view(target uuid) returns boolean language sql stable security definer set search_path=public as
$$ select public.is_member() and not exists(select 1 from blocks b where (b.blocker_id=auth.uid() and b.blocked_id=target) or (b.blocked_id=auth.uid() and b.blocker_id=target))
 and (target=auth.uid() or public.is_admin() or exists(select 1 from profiles p where p.id=target and not p.disabled and (not p.is_private or exists(select 1 from follows f where f.follower_id=auth.uid() and f.following_id=target and f.status='active')))) $$;

-- 1. Profile column guard: non-admins cannot change is_admin/disabled/id/
--    created_at; username change allowed once per 30 days.
create or replace function public.guard_profile_flags() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.is_admin is distinct from old.is_admin or new.disabled is distinct from old.disabled
       or new.id is distinct from old.id or new.created_at is distinct from old.created_at then
      raise exception 'Only an admin can change admin or disabled status';
    end if;
    if new.username is distinct from old.username then
      if old.username_changed_at is not null and old.username_changed_at > now() - interval '30 days' then
        raise exception 'Username can be changed once every 30 days';
      end if;
      new.username_changed_at := now();
    else
      new.username_changed_at := old.username_changed_at;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_flags on public.profiles;
create trigger profiles_guard_flags before update on public.profiles
  for each row execute function public.guard_profile_flags();

-- 4. Follow guard: follower can never create/approve an active follow of a
--    private profile; only the followed user approves pending requests.
create or replace function public.guard_follow() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.status='active' and exists(select 1 from profiles p where p.id=new.following_id and p.is_private)
       and auth.uid() is distinct from new.following_id then
      raise exception 'Private profiles must approve follow requests';
    end if;
    if tg_op='UPDATE' and old.status='pending' and new.status='active'
       and auth.uid() is distinct from new.following_id then
      raise exception 'Only the followed member can approve this request';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists follows_guard on public.follows;
create trigger follows_guard before insert or update on public.follows
  for each row execute function public.guard_follow();

-- 6. Barcode/owned guard: member-taught mappings start pending; a scan
--    unlock requires an APPROVED mapping for that game+platform.
create or replace function public.guard_barcode() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op='INSERT' then new.status := 'pending'; new.created_by := auth.uid(); end if;
    if tg_op='UPDATE' then raise exception 'Only an admin can change barcode mappings'; end if;
  end if;
  return new;
end $$;
drop trigger if exists barcodes_guard on public.barcodes;
create trigger barcodes_guard before insert or update on public.barcodes
  for each row execute function public.guard_barcode();

create or replace function public.guard_owned() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.via <> 'scan' then raise exception 'Members unlock by scanning the case barcode'; end if;
    if not exists(select 1 from barcodes b where b.game_id=new.game_id and b.platform=new.platform and b.status='approved') then
      raise exception 'Barcode mapping is awaiting admin approval — scan again once approved';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists owned_guard on public.owned;
create trigger owned_guard before insert on public.owned
  for each row execute function public.guard_owned();

-- 3+5. Rewrite policies: every table requires an active member profile.
--      No-profile (public sign-up) and disabled users get nothing except
--      reading their own profile row (so the app can sign them out).
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname='public' loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy profiles_read on public.profiles for select to authenticated
  using (id=auth.uid() or (public.is_member() and not disabled));
create policy profiles_update on public.profiles for update to authenticated
  using ((id=auth.uid() and public.is_member()) or public.is_admin())
  with check ((id=auth.uid() and public.is_member()) or public.is_admin());
-- No profiles_insert/delete policy: profiles are created only by the
-- register-invite Edge Function (service role) or direct SQL.

create policy invites_admin on public.invites for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy owned_read on public.owned for select to authenticated using (public.can_view(user_id));
create policy owned_insert on public.owned for insert to authenticated
  with check (user_id=auth.uid() and public.is_member() and (via='scan' or public.is_admin()));
create policy owned_delete on public.owned for delete to authenticated
  using (user_id=auth.uid() and public.is_member());

create policy wishlist_own on public.wishlist for all to authenticated
  using (user_id=auth.uid() and public.is_member()) with check (user_id=auth.uid() and public.is_member());
create policy notes_own on public.notes for all to authenticated
  using (user_id=auth.uid() and public.is_member()) with check (user_id=auth.uid() and public.is_member());
create policy custom_own on public.custom_games for all to authenticated
  using (owner_id=auth.uid() and public.is_member()) with check (owner_id=auth.uid() and public.is_member());

create policy barcodes_read on public.barcodes for select to authenticated
  using (public.is_member() and (status='approved' or created_by=auth.uid() or public.is_admin()));
create policy barcodes_insert on public.barcodes for insert to authenticated
  with check (created_by=auth.uid() and public.is_member() and (status='pending' or public.is_admin()));
create policy barcodes_admin_update on public.barcodes for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy barcodes_admin_delete on public.barcodes for delete to authenticated
  using (public.is_admin());

create policy conflicts_insert on public.barcode_conflicts for insert to authenticated
  with check (reported_by=auth.uid() and public.is_member());
create policy conflicts_read on public.barcode_conflicts for select to authenticated
  using (public.is_admin() or (reported_by=auth.uid() and public.is_member()));
create policy conflicts_update on public.barcode_conflicts for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy follows_read on public.follows for select to authenticated
  using (public.is_member() and (follower_id=auth.uid() or following_id=auth.uid() or public.can_view(following_id)));
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id=auth.uid() and public.is_member()
    and exists(select 1 from profiles p where p.id=following_id and not p.disabled)
    and (status='pending' or exists(select 1 from profiles p where p.id=following_id and not p.is_private and not p.disabled)));
create policy follows_update on public.follows for update to authenticated
  using (following_id=auth.uid() and public.is_member())
  with check (following_id=auth.uid() and public.is_member());
create policy follows_delete on public.follows for delete to authenticated
  using (public.is_member() and (follower_id=auth.uid() or following_id=auth.uid()));

create policy blocks_own on public.blocks for all to authenticated
  using (blocker_id=auth.uid() and public.is_member()) with check (blocker_id=auth.uid() and public.is_member());
create policy reports_insert on public.reports for insert to authenticated
  with check (reporter_id=auth.uid() and public.is_member());
create policy reports_admin on public.reports for select to authenticated using (public.is_admin());
create policy notif_own on public.notifications for select to authenticated
  using (user_id=auth.uid() and public.is_member());
create policy notif_update on public.notifications for update to authenticated
  using (user_id=auth.uid() and public.is_member()) with check (user_id=auth.uid() and public.is_member());
-- No client notification inserts.
create policy activity_read on public.activity for select to authenticated using (public.can_view(user_id));
create policy activity_insert on public.activity for insert to authenticated
  with check (user_id=auth.uid() and public.is_member());
create policy trophies_read on public.trophies for select to authenticated using (public.can_view(user_id));
create policy trophies_write on public.trophies for insert to authenticated
  with check (user_id=auth.uid() and public.is_member());
create policy trophies_update on public.trophies for update to authenticated
  using (user_id=auth.uid() and public.is_member()) with check (user_id=auth.uid() and public.is_member());
create policy tiers_read on public.collector_tiers for select to authenticated using (public.can_view(user_id));
create policy tiers_write on public.collector_tiers for insert to authenticated
  with check (user_id=auth.uid() and public.is_member());
create policy tiers_update on public.collector_tiers for update to authenticated
  using (user_id=auth.uid() and public.is_member()) with check (user_id=auth.uid() and public.is_member());

-- Grants: anon gets nothing (profiles/barcodes were anon-readable before).
revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
