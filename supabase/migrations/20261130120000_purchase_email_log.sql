-- =====================================================================
-- Per-recipient purchase email log
--
-- Previously a single payments.notified_at flag gated ALL purchase emails,
-- so if one email failed (or Brevo secrets were missing on the first try)
-- the buyer / farmer / admin could silently never be emailed, with no
-- trace outside the Edge Function logs.
--
-- Now every recipient of every paid purchase gets one row here:
--   status = 'sent'     delivered to Brevo
--            'failed'   Brevo/config error (retried automatically, max 5)
--            'skipped'  permanently not sendable (e.g. sample farm with no
--                       owner, farmer opted out) — see `error` for why
--            'sending'  in flight (stale after 10 minutes → retried)
--
-- Check delivery in the SQL editor:
--   select * from public.purchase_email_log order by created_at desc;
-- =====================================================================

create table if not exists public.purchase_email_log (
  id            uuid primary key default gen_random_uuid(),
  payment_id    uuid not null references public.payments (id) on delete cascade,
  recipient_key text not null check (char_length(recipient_key) <= 400),
  email         text not null default '' check (char_length(email) <= 320),
  status        text not null check (status in ('sending', 'sent', 'failed', 'skipped')),
  error         text not null default '' check (char_length(error) <= 1000),
  attempts      integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (payment_id, recipient_key)
);

create index if not exists idx_purchase_email_log_created
  on public.purchase_email_log (created_at desc);

alter table public.purchase_email_log enable row level security;
alter table public.purchase_email_log force row level security;

drop policy if exists "purchase_email_log: admins read" on public.purchase_email_log;
create policy "purchase_email_log: admins read" on public.purchase_email_log
  for select to authenticated
  using (public.is_admin());

revoke all on public.purchase_email_log from public, anon, authenticated;
grant select on public.purchase_email_log to authenticated;
grant all on public.purchase_email_log to service_role;

-- Atomically claims the right to send one recipient's email.
-- Returns true when the caller should send now: first attempt, a retry of a
-- failed send (under 5 attempts), or a stale 'sending' row. Safe against
-- verify-payment and paystack-webhook racing each other.
create or replace function public.claim_purchase_email(
  p_payment_id uuid,
  p_key text,
  p_email text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.purchase_email_log as l
    (payment_id, recipient_key, email, status, attempts, updated_at)
  values (p_payment_id, p_key, left(coalesce(p_email, ''), 320), 'sending', 1, now())
  on conflict (payment_id, recipient_key) do update
    set status = 'sending',
        attempts = l.attempts + 1,
        email = excluded.email,
        updated_at = now()
    where (l.status = 'failed' and l.attempts < 5)
       or (l.status = 'sending' and l.updated_at < now() - interval '10 minutes')
  returning l.id into v_id;
  return v_id is not null;
end;
$$;

revoke execute on function public.claim_purchase_email(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_purchase_email(uuid, text, text) to service_role;
