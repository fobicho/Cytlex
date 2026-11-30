import { withSupabase } from 'npm:@supabase/server@1';

const RETENTION_DAYS = 7;
const PAGE_SIZE = 1000;
type AuthUser = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  created_at: string;
  is_anonymous?: boolean;
  app_metadata?: { provider?: string; providers?: string[] };
  identities?: Array<{ provider?: string }>;
};

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' }
  });
}

function isUnverifiedEmailSignup(user: AuthUser, cutoff: number) {
  const createdAt = Date.parse(user.created_at);
  const hasEmailProvider = user.app_metadata?.provider === 'email'
    || user.app_metadata?.providers?.includes('email')
    || user.identities?.some((identity) => identity.provider === 'email');

  return Boolean(
    user.id
    && user.email
    && user.email_confirmed_at === null
    && !user.is_anonymous
    && hasEmailProvider
    && Number.isFinite(createdAt)
    && createdAt < cutoff
  );
}

export default {
  fetch: withSupabase({ auth: 'secret' }, async (request, { supabaseAdmin }) => {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const candidates: string[] = [];

    try {
      for (let page = 1; ; page += 1) {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
        if (error) throw new Error(`Auth user listing failed (${error.status || 'unknown'})`);

        candidates.push(...data.users.filter((user) => isUnverifiedEmailSignup(user, cutoff)).map((user) => user.id));
        if (data.users.length < PAGE_SIZE) break;
      }

      let deleted = 0;
      for (const userId of candidates) {
        const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
        if (error?.status === 404) continue;
        if (error) throw new Error(`Auth user lookup failed (${error.status || 'unknown'})`);
        if (!isUnverifiedEmailSignup(data.user, cutoff)) continue;

        const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);
        if (deleteError?.status === 404) continue;
        if (deleteError) throw new Error(`Auth user deletion failed (${deleteError.status || 'unknown'})`);
        deleted += 1;
      }

      return json({ deleted, retentionDays: RETENTION_DAYS });
    } catch (error) {
      console.error('[cleanup-unverified-users]', error instanceof Error ? error.message : 'Cleanup failed');
      return json({ error: 'Cleanup failed' }, 500);
    }
  })
};
