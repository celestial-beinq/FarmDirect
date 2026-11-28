-- =====================================================================
-- Purchase Emails & In-App Sale Notifications
--
-- Adds:
--   1. public.payments.notified_at: ensures transactional emails and
--      notifications are sent strictly once per successful payment even
--      when both verify-payment and paystack-webhook run.
--   2. public.notifications: in-app alerts for buyers (order confirmed),
--      farmers (new paid order), and admins (new marketplace sale),
--      strictly locked with RLS and Realtime-enabled.
-- =====================================================================

alter table public.payments
  add column if not exists notified_at timestamptz;

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('order_confirmation', 'new_order', 'new_sale', 'order_status')),
  title      text not null check (char_length(title) <= 160),
  body       text not null default '' check (char_length(body) <= 500),
  link       text not null default '' check (char_length(link) <= 200),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);

-- Only read_at may be edited by the recipient; all other fields are locked.
create or replace function public.protect_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jwt_role text := nullif(current_setting('request.jwt.claim.role', true), '');
  v_is_privileged boolean := (v_jwt_role = 'service_role') or ((select auth.uid()) is null and v_jwt_role is null);
begin
  if not v_is_privileged then
    new.id := old.id;
    new.user_id := old.user_id;
    new.kind := old.kind;
    new.title := old.title;
    new.body := old.body;
    new.link := old.link;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_notification on public.notifications;
create trigger protect_notification
  before update on public.notifications
  for each row execute function public.protect_notification();

revoke execute on function public.protect_notification() from public, anon, authenticated;

alter table public.notifications enable row level security;
alter table public.notifications force row level security;

drop policy if exists "notifications: read own" on public.notifications;
create policy "notifications: read own" on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "notifications: update own read_at" on public.notifications;
create policy "notifications: update own read_at" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.notifications from public, anon, authenticated;
grant select, update (read_at) on public.notifications to authenticated;
grant all on public.notifications to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
