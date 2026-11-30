drop policy if exists "Users can read their own Cytlex sync state" on public.cytlex_sync_state;
create policy "Users can read their own Cytlex sync state"
  on public.cytlex_sync_state for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own Cytlex sync state" on public.cytlex_sync_state;
create policy "Users can insert their own Cytlex sync state"
  on public.cytlex_sync_state for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own Cytlex sync state" on public.cytlex_sync_state;
create policy "Users can update their own Cytlex sync state"
  on public.cytlex_sync_state for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop function if exists public.cytlex_has_active_subscription();
drop table if exists public.cytlex_subscriptions;

notify pgrst, 'reload schema';
