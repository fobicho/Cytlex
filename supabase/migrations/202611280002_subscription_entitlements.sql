create table if not exists public.cytlex_subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  provider text not null default 'mercadopago',
  provider_subscription_id text unique,
  plan_code text not null default 'invalid',
  status text not null default 'pending',
  price_clp integer not null default 0,
  next_payment_at timestamptz,
  last_payment_id text,
  paid_through_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.cytlex_subscriptions
  add column if not exists last_payment_id text,
  add column if not exists last_payment_at timestamptz,
  add column if not exists paid_through_at timestamptz;

alter table public.cytlex_subscriptions enable row level security;
revoke all on table public.cytlex_subscriptions from anon, authenticated;
grant select on table public.cytlex_subscriptions to authenticated;
grant all on table public.cytlex_subscriptions to service_role;

drop policy if exists "Users can read their own Cytlex subscription" on public.cytlex_subscriptions;
create policy "Users can read their own Cytlex subscription"
  on public.cytlex_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.cytlex_has_active_subscription()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.cytlex_subscriptions as subscription
    where subscription.user_id = (select auth.uid())
      and subscription.plan_code in ('monthly', 'annual')
      and subscription.price_clp = case subscription.plan_code
        when 'monthly' then 2000
        when 'annual' then 15000
      end
      and subscription.status in ('authorized', 'cancelled', 'canceled')
      and subscription.paid_through_at > now()
  );
$$;

revoke all on function public.cytlex_has_active_subscription() from public, anon;
grant execute on function public.cytlex_has_active_subscription() to authenticated;

drop policy if exists "Users can read their own Cytlex sync state" on public.cytlex_sync_state;
create policy "Users can read their own Cytlex sync state"
  on public.cytlex_sync_state for select to authenticated
  using ((select auth.uid()) = user_id and (select public.cytlex_has_active_subscription()));

drop policy if exists "Users can insert their own Cytlex sync state" on public.cytlex_sync_state;
create policy "Users can insert their own Cytlex sync state"
  on public.cytlex_sync_state for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.cytlex_has_active_subscription()));

drop policy if exists "Users can update their own Cytlex sync state" on public.cytlex_sync_state;
create policy "Users can update their own Cytlex sync state"
  on public.cytlex_sync_state for update to authenticated
  using ((select auth.uid()) = user_id and (select public.cytlex_has_active_subscription()))
  with check ((select auth.uid()) = user_id and (select public.cytlex_has_active_subscription()));

notify pgrst, 'reload schema';
