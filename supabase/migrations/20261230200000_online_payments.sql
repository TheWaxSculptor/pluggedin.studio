-- Online payments through Stripe Connect. Run after 20261230190000_launch_security_and_signups.sql.
begin;
alter table public.studios add column if not exists accepts_payments boolean not null default false;
alter table public.bookings add column if not exists total_cents integer check (total_cents is null or total_cents between 0 and 10000000);

-- The price is worked out here from the studio's rate, so a browser cannot change it.
create or replace function public.price_booking() returns trigger language plpgsql security definer set search_path = '' as $$
declare hours numeric := extract(epoch from (new.end_time - new.start_time)) / 3600;
begin
  if hours <= 0 then hours := hours + 24; end if;
  select round(s.hourly_rate * 100 * hours)::integer into new.total_cents from public.studios s where s.id = new.studio_id and s.hourly_rate > 0;
  return new;
end $$;
revoke all on function public.price_booking() from public, anon, authenticated;
create trigger price_booking before insert on public.bookings for each row execute function public.price_booking();

create table public.studio_payment_accounts (
  studio_id uuid primary key references public.studios(id) on delete cascade,
  stripe_account_id text not null unique, created_at timestamptz not null default now());
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id),
  user_id uuid not null references public.users(id),
  amount integer not null check (amount > 0), platform_fee integer not null check (platform_fee >= 0 and platform_fee < amount),
  currency text not null default 'usd',
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'refunded', 'partially_refunded')),
  checkout_session_id text unique, payment_intent_id text unique,
  created_at timestamptz not null default now(), paid_at timestamptz);
create index payments_user_id_idx on public.payments(user_id);

alter table public.studio_payment_accounts enable row level security;
alter table public.payments enable row level security;
revoke all on public.studio_payment_accounts, public.payments from anon, authenticated;
grant all on public.studio_payment_accounts, public.payments to service_role;
grant select on public.payments to authenticated;
-- Only the payments function (service role) writes here. Account ids are never readable from a browser.
create policy "Guests and hosts read payments" on public.payments for select to authenticated using (
  user_id = (select auth.uid()) or public.is_admin()
  or booking_id in (select b.id from public.bookings b join public.studios s on s.id = b.studio_id where s.owner_id = (select auth.uid())));
create policy "Hosts read their guests" on public.users for select to authenticated using (
  id in (select b.user_id from public.bookings b join public.studios s on s.id = b.studio_id where s.owner_id = (select auth.uid())));
commit;
