create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'cytlex-cleanup-unverified-users',
  '15 4 * * *',
  $cron$
    select net.http_post(
      url := rtrim((
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'cytlex_project_url'
      ), '/') || '/functions/v1/cleanup-unverified-users',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'cytlex_secret_key'
        )
      ),
      body := '{}'::jsonb
    );
  $cron$
);
