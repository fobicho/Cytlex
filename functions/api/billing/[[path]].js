const PLANS = {
  monthly: { amount: 2000, frequency: 1, label: 'Mensual' },
  annual: { amount: 15000, frequency: 12, label: 'Anual' },
};

const SITE_ORIGINS = new Set([
  'https://cytlex.dev',
  'https://www.cytlex.dev',
  'https://cytlex.pages.dev',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
]);

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

function missingConfiguration(env) {
  return ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'MP_ACCESS_TOKEN', 'MP_WEBHOOK_SECRET']
    .filter((name) => !String(env[name] || '').trim());
}

function isConfigured(env) {
  return missingConfiguration(env).length === 0;
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = new Set(SITE_ORIGINS);
  try { if (env.CYTLEX_SITE_URL) allowed.add(new URL(env.CYTLEX_SITE_URL).origin); } catch {}
  return origin && allowed.has(origin)
    ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
    : { Vary: 'Origin' };
}

function siteOrigin(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = new Set(SITE_ORIGINS);
  try { if (env.CYTLEX_SITE_URL) allowed.add(new URL(env.CYTLEX_SITE_URL).origin); } catch {}
  return origin && allowed.has(origin) ? origin : (env.CYTLEX_SITE_URL || 'https://cytlex.dev');
}

async function authenticatedUser(request, env) {
  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const user = await response.json();
  return user?.id && user?.email ? user : null;
}

async function subscriptionForUser(userId, env) {
  const url = new URL(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/cytlex_subscriptions`);
  url.searchParams.set('select', 'user_id,provider_subscription_id,plan_code,status,price_clp,next_payment_at,last_payment_id,last_payment_at,paid_through_at');
  url.searchParams.set('user_id', `eq.${userId}`);
  const response = await fetch(url, { headers: adminHeaders(env) });
  if (!response.ok) throw new Error('No se pudo consultar la suscripción.');
  return (await response.json())[0] || null;
}

function adminHeaders(env, extra = {}) {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function saveSubscription(row, env) {
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/cytlex_subscriptions?on_conflict=user_id`, {
    method: 'POST',
    headers: adminHeaders(env, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(row),
  });
  if (!response.ok) throw new Error('No se pudo guardar el estado de la suscripción.');
}

async function savePreapproval(subscription, userId, env) {
  const previous = await subscriptionForUser(userId, env);
  if (previous?.provider_subscription_id && previous.provider_subscription_id !== String(subscription.id)) return null;
  const row = {
    ...subscriptionRow(subscription, userId),
    last_payment_id: previous?.last_payment_id || null,
    last_payment_at: previous?.last_payment_at || null,
    paid_through_at: previous?.paid_through_at || null,
  };
  await saveSubscription(row, env);
  return row;
}

async function mercadoPago(path, env, options = {}) {
  const response = await fetch(`https://api.mercadopago.com${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json', ...options.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || 'Mercado Pago no pudo procesar la solicitud.');
    error.status = response.status;
    throw error;
  }
  return body;
}

async function cancelPreapproval(subscriptionId, userId, env) {
  const path = `/preapproval/${encodeURIComponent(subscriptionId)}`;
  try {
    const updated = await mercadoPago(path, env, {
      method: 'PUT', body: JSON.stringify({ status: 'cancelled' }),
    });
    if (updated.external_reference !== userId) throw new Error('La suscripci\u00f3n no corresponde a esta cuenta.');
    return updated;
  } catch (error) {
    let latest;
    try { latest = await mercadoPago(path, env); }
    catch { throw error; }
    if (latest.external_reference !== userId) throw new Error('La suscripci\u00f3n no corresponde a esta cuenta.');
    if (['canceled', 'cancelled'].includes(String(latest.status || '').toLowerCase())) return latest;
    throw error;
  }
}

function resolvePlan(subscription) {
  const recurring = subscription?.auto_recurring;
  const amount = Number(recurring?.transaction_amount);
  if (recurring?.currency_id !== 'CLP' || recurring?.frequency_type !== 'months') return null;
  return Object.entries(PLANS).find(([, plan]) => plan.amount === amount && plan.frequency === Number(recurring.frequency))?.[0] || null;
}

function subscriptionRow(subscription, userId) {
  const planCode = resolvePlan(subscription);
  return {
    user_id: userId,
    provider: 'mercadopago',
    provider_subscription_id: String(subscription.id),
    plan_code: planCode || 'invalid',
    status: planCode ? String(subscription.status || 'pending').toLowerCase() : 'invalid',
    price_clp: Number(subscription.auto_recurring?.transaction_amount) || 0,
    next_payment_at: subscription.next_payment_date || null,
    last_payment_id: null,
    last_payment_at: null,
    paid_through_at: null,
    updated_at: new Date().toISOString(),
  };
}

function hasAccess(subscription) {
  if (!subscription) return false;
  const plan = PLANS[subscription.plan_code];
  if (!plan || Number(subscription.price_clp) !== plan.amount) return false;
  return ['authorized', 'cancelled', 'canceled'].includes(subscription.status)
    && Number.isFinite(Date.parse(subscription.paid_through_at || ''))
    && Date.parse(subscription.paid_through_at) > Date.now();
}

function paidThroughDate(invoice, payment, planCode) {
  const plan = PLANS[planCode];
  const base = Date.parse(payment?.date_approved || invoice.debit_date || invoice.date_created || '') || Date.now();
  const date = new Date(base);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + plan.frequency);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

async function syncAuthorizedPayment(invoiceId, env) {
  const invoice = await mercadoPago(`/authorized_payments/${encodeURIComponent(invoiceId)}`, env);
  const subscriptionId = String(invoice.preapproval_id || '');
  if (!subscriptionId) return;
  const subscription = await mercadoPago(`/preapproval/${encodeURIComponent(subscriptionId)}`, env);
  const userId = String(subscription.external_reference || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return;
  const baseRow = await savePreapproval(subscription, userId, env);
  if (!baseRow) return;
  const planCode = resolvePlan(subscription);
  const amountMatches = planCode
    && invoice.currency_id === 'CLP'
    && Number(invoice.transaction_amount) === PLANS[planCode].amount;
  const payment = invoice.payment;
  if (!amountMatches || !payment?.id) return;

  let paymentStatus = String(payment.status || '').toLowerCase();
  let authoritativePayment = null;
  try {
    authoritativePayment = await mercadoPago(`/v1/payments/${encodeURIComponent(payment.id)}`, env);
    paymentStatus = String(authoritativePayment.status || paymentStatus).toLowerCase();
    if (authoritativePayment.currency_id !== 'CLP'
      || Number(authoritativePayment.transaction_amount) !== PLANS[planCode].amount) return;
  } catch (error) {
    if (paymentStatus !== 'approved') throw error;
  }

  const lastPaymentId = String(baseRow.last_payment_id || '');
  const currentPaymentId = String(payment.id);
  const approved = paymentStatus === 'approved';
  const reversed = ['refunded', 'charged_back', 'chargeback'].includes(paymentStatus);
  const nextPaidThrough = approved ? paidThroughDate(invoice, authoritativePayment || payment, planCode) : '';
  const previousPaidThrough = Date.parse(baseRow.paid_through_at || '');
  const paymentDate = authoritativePayment?.date_approved || payment.date_approved || invoice.debit_date || invoice.date_created || new Date().toISOString();
  const previousPaymentDate = Date.parse(baseRow.last_payment_at || '');
  const isNewerPayment = approved && Date.parse(paymentDate) >= (Number.isFinite(previousPaymentDate) ? previousPaymentDate : 0);
  const row = {
    ...baseRow,
    ...(isNewerPayment ? {
      last_payment_id: currentPaymentId,
      last_payment_at: paymentDate,
    } : {}),
    ...(approved && Date.parse(nextPaidThrough) > (Number.isFinite(previousPaidThrough) ? previousPaidThrough : 0)
      ? { paid_through_at: nextPaidThrough } : {}),
    ...(reversed && lastPaymentId === currentPaymentId ? { paid_through_at: new Date().toISOString() } : {}),
    updated_at: new Date().toISOString(),
  };
  await saveSubscription(row, env);
}

async function syncPayment(paymentId, env) {
  const url = new URL('https://api.mercadopago.com/authorized_payments/search');
  url.searchParams.set('payment_id', String(paymentId));
  const result = await mercadoPago(`${url.pathname}${url.search}`, env);
  const invoice = result.results?.find((item) => String(item.payment?.id) === String(paymentId));
  if (invoice?.id) await syncAuthorizedPayment(invoice.id, env);
}

async function syncLatestInvoice(subscriptionId, env) {
  const url = new URL('https://api.mercadopago.com/authorized_payments/search');
  url.searchParams.set('preapproval_id', String(subscriptionId));
  const result = await mercadoPago(`${url.pathname}${url.search}`, env);
  const invoices = Array.isArray(result.results) ? result.results : [];
  invoices.sort((a, b) => Date.parse(b.last_modified || b.date_created || '') - Date.parse(a.last_modified || a.date_created || ''));
  if (invoices[0]?.id) await syncAuthorizedPayment(invoices[0].id, env);
}

async function checkout(request, env) {
  if (!isConfigured(env)) return json({ error: 'La facturación todavía no está configurada.' }, 503);
  const user = await authenticatedUser(request, env);
  if (!user) return json({ error: 'Inicia sesión para suscribirte.' }, 401);
  const { plan: planCode } = await request.json().catch(() => ({}));
  const plan = PLANS[planCode];
  if (!plan) return json({ error: 'El plan seleccionado no es válido.' }, 400);

  let previous;
  try { previous = await subscriptionForUser(user.id, env); }
  catch (error) {
    console.error('[billing checkout]', { stage: 'subscription_lookup', status: error?.status || null, message: String(error?.message || 'Error').slice(0, 240) });
    return json({ error: error.message }, 502);
  }
  if (previous?.provider_subscription_id) {
    try {
      const current = await mercadoPago(`/preapproval/${encodeURIComponent(previous.provider_subscription_id)}`, env);
      if (current.external_reference !== user.id) return json({ error: 'La suscripción no corresponde a esta cuenta.' }, 403);
      previous = await savePreapproval(current, user.id, env);
      if (previous?.status === 'pending' && previous.plan_code === planCode && current.init_point) {
        return json({ checkoutUrl: current.init_point });
      }
      if (!previous) return json({ error: 'La suscripción cambió mientras se procesaba. Actualiza su estado e inténtalo de nuevo.' }, 409);
      if (previous.status === 'authorized' && !hasAccess(previous)) {
        return json({ error: 'Mercado Pago autorizó la suscripción; Cytlex está esperando la confirmación del primer pago.' }, 409);
      }
      if (hasAccess(previous)) {
        if (previous.status !== 'pending') return json({ error: 'Tu suscripción ya está activa.' }, 409);
      }
      if (previous.status === 'pending') {
        await cancelPreapproval(previous.provider_subscription_id, user.id, env);
      }
    } catch (error) {
      console.error('[billing checkout]', { stage: 'existing_subscription', status: error?.status || null, message: String(error?.message || 'Error').slice(0, 240) });
      return json({ error: error.message }, error?.status === 400 ? 409 : 502);
    }
  }

  const origin = siteOrigin(request, env);
  let created;
  let checkoutStage = 'create_preapproval';
  try {
    created = await mercadoPago('/preapproval', env, {
      method: 'POST',
      body: JSON.stringify({
        reason: `Cytlex ${plan.label}`,
        external_reference: user.id,
        payer_email: env.MP_TEST_PAYER_EMAIL?.trim() || user.email,
        auto_recurring: {
          frequency: plan.frequency,
          frequency_type: 'months',
          transaction_amount: plan.amount,
          currency_id: 'CLP',
        },
        back_url: `${origin}/ajustes?section=cuenta&billing=return`,
        status: 'pending',
      }),
    });
    if (!created.id || !created.init_point) throw new Error('Mercado Pago no devolvió el enlace de pago.');
    checkoutStage = 'save_subscription';
    await saveSubscription(subscriptionRow(created, user.id), env);
    return json({ checkoutUrl: created.init_point });
  } catch (error) {
    if (created?.id) {
      try { await mercadoPago(`/preapproval/${encodeURIComponent(created.id)}`, env, { method: 'PUT', body: JSON.stringify({ status: 'canceled' }) }); } catch {}
    }
    console.error('[billing checkout]', { stage: checkoutStage, status: error?.status || null, message: String(error?.message || 'Error').slice(0, 240) });
    return json({ error: error.message }, 502);
  }
}

async function status(request, env) {
  const missing = missingConfiguration(env);
  if (missing.length) return json({ available: false, active: false, missing });
  const user = await authenticatedUser(request, env);
  if (!user) return json({ error: 'Inicia sesión para consultar la suscripción.' }, 401);
  try {
    let subscription = await subscriptionForUser(user.id, env);
    if (subscription?.provider_subscription_id) {
      let current = null;
      try {
        current = await mercadoPago(`/preapproval/${encodeURIComponent(subscription.provider_subscription_id)}`, env);
      } catch (error) {
        if (error.status === 404) {
          subscription = { ...subscription, status: 'cancelled', next_payment_at: null };
          await saveSubscription({ ...subscription, updated_at: new Date().toISOString() }, env);
        } else throw error;
      }
      if (current) {
        if (current.external_reference !== user.id) return json({ error: 'La suscripción no corresponde a esta cuenta.' }, 403);
        const updated = await savePreapproval(current, user.id, env);
        if (updated) {
          subscription = { ...subscription, ...updated };
          await syncLatestInvoice(current.id, env);
        }
        subscription = await subscriptionForUser(user.id, env);
      }
    }
    return json({
      available: true,
      active: hasAccess(subscription),
      plan: subscription?.plan_code || null,
      status: subscription?.status || 'none',
      nextPaymentAt: subscription?.next_payment_at || null,
      paidThroughAt: subscription?.paid_through_at || null,
    });
  } catch (error) {
    console.error('[billing status]', error?.name || 'Error', error?.message || String(error), error?.status || '');
    return json({ error: error.message }, 502);
  }
}

async function cancel(request, env) {
  if (!isConfigured(env)) return json({ error: 'La facturación todavía no está configurada.' }, 503);
  const user = await authenticatedUser(request, env);
  if (!user) return json({ error: 'Inicia sesión para administrar la suscripción.' }, 401);
  try {
    const current = await subscriptionForUser(user.id, env);
    if (!current?.provider_subscription_id) return json({ error: 'No hay una suscripción para cancelar.' }, 404);
    const existing = await mercadoPago(`/preapproval/${encodeURIComponent(current.provider_subscription_id)}`, env);
    if (existing.external_reference !== user.id) return json({ error: 'La suscripción no corresponde a esta cuenta.' }, 403);
    const updated = ['canceled', 'cancelled'].includes(String(existing.status || '').toLowerCase())
      ? existing
      : await cancelPreapproval(current.provider_subscription_id, user.id, env);
    const row = await savePreapproval(updated, user.id, env);
    if (!row) return json({ error: 'La suscripción cambió mientras se procesaba. Actualiza su estado e inténtalo de nuevo.' }, 409);
    return json({ active: hasAccess(row), plan: row.plan_code, status: row.status, nextPaymentAt: row.next_payment_at, paidThroughAt: row.paid_through_at });
  } catch (error) {
    return json({ error: error.message }, 502);
  }
}

function equalSignature(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

async function validWebhookSignature(request, dataId, secret) {
  const signature = request.headers.get('x-signature') || '';
  const requestId = request.headers.get('x-request-id') || '';
  const parts = Object.fromEntries(signature.split(',').map((part) => part.trim().split('=')));
  if (!dataId || !requestId || !parts.ts || !parts.v1) return false;
  const manifest = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(manifest));
  const expected = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return equalSignature(expected, parts.v1.toLowerCase());
}

async function webhook(request, env) {
  if (!env.MP_ACCESS_TOKEN || !env.MP_WEBHOOK_SECRET || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: 'Webhook no configurado.' }, 503);
  }
  const url = new URL(request.url);
  const payload = await request.json().catch(() => null);
  if (!payload) return json({ error: 'Notificación inválida.' }, 400);
  const topic = payload.type || payload.topic || url.searchParams.get('type') || url.searchParams.get('topic');
  if (!['subscription_preapproval', 'subscription_authorized_payment', 'payment'].includes(topic)) return json({ received: true });
  const id = url.searchParams.get('data.id') || String(payload.data?.id || '');
  if (!await validWebhookSignature(request, id, env.MP_WEBHOOK_SECRET)) return json({ error: 'Firma inválida.' }, 401);
  try {
    if (topic === 'subscription_preapproval') {
      const subscription = await mercadoPago(`/preapproval/${encodeURIComponent(id)}`, env);
      const userId = String(subscription.external_reference || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return json({ received: true });
      await savePreapproval(subscription, userId, env);
    } else if (topic === 'subscription_authorized_payment') {
      await syncAuthorizedPayment(id, env);
    } else {
      await syncPayment(id, env);
    }
    return json({ received: true });
  } catch {
    return json({ error: 'No se pudo sincronizar la notificación.' }, 502);
  }
}

export async function onRequest({ request, env }) {
  const headers = corsHeaders(request, env);
  const origin = request.headers.get('Origin');
  if (origin && !headers['Access-Control-Allow-Origin']) return json({ error: 'Origen no permitido.' }, 403);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      ...headers,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
    } });
  }

  const endpoint = new URL(request.url).pathname.split('/').filter(Boolean).at(-1) || '';
  let response;
  if (endpoint === 'webhook' && request.method === 'POST') response = await webhook(request, env);
  else if (endpoint === 'status' && request.method === 'GET') response = await status(request, env);
  else if (endpoint === 'checkout' && request.method === 'POST') response = await checkout(request, env);
  else if (endpoint === 'cancel' && request.method === 'POST') response = await cancel(request, env);
  else response = json({ error: 'Ruta no encontrada.' }, 404);
  const responseHeaders = new Headers(response.headers);
  Object.entries(headers).forEach(([key, value]) => responseHeaders.set(key, value));
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}
