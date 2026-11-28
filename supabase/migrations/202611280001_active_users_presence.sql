drop policy if exists "Read Cytlex active-user presence" on realtime.messages;
create policy "Read Cytlex active-user presence"
  on realtime.messages for select to anon, authenticated
  using (
    (select realtime.topic()) = 'cytlex:active-users'
    and extension = 'presence'
  );

drop policy if exists "Track Cytlex active-user presence" on realtime.messages;
create policy "Track Cytlex active-user presence"
  on realtime.messages for insert to authenticated
  with check (
    (select realtime.topic()) = 'cytlex:active-users'
    and extension = 'presence'
  );
