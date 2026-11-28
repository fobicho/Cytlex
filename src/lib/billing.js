import { cloudSync } from './cloudSync.js';
import { offlineDownloadQueue } from './offlineDownloadQueue.js';

const API_BASE = String(import.meta.env.VITE_CYTLEX_BILLING_API_URL || '/api/billing').replace(/\/$/, '');
const DOWNLOAD_CONCURRENCY_KEY = 'cytlex:download-concurrency:v1';
const ALLOWED_CONCURRENCY = [5, 10, 30];
const listeners = new Set();
let state = { available: false, active: false, plan: null, status: 'unknown', nextPaymentAt: null, paidThroughAt: null, loading: false, error: '' };
let refreshPromise = null;
let started = false;
let stopCloudSync = null;
let observedEmail = '';
let expiryTimer = null;

function emit() { listeners.forEach((listener) => listener()); }
function update(patch) { state = { ...state, ...patch }; emit(); }

function selectedConcurrency() {
  try {
    const value = Number(localStorage.getItem(DOWNLOAD_CONCURRENCY_KEY));
    return ALLOWED_CONCURRENCY.includes(value) ? value : 5;
  } catch { return 5; }
}

function applyConcurrency() {
  offlineDownloadQueue.setConcurrencyLimit(state.active ? selectedConcurrency() : 1);
}

function scheduleExpiryRefresh() {
  if (expiryTimer) window.clearTimeout(expiryTimer);
  expiryTimer = null;
  if (!state.active || !state.paidThroughAt) return;
  const expiresAt = Date.parse(state.paidThroughAt);
  if (!Number.isFinite(expiresAt)) return;
  expiryTimer = window.setTimeout(() => {
    expiryTimer = null;
    void refresh();
  }, Math.min(Math.max(0, expiresAt - Date.now() + 250), 2_147_000_000));
}

async function request(path, method = 'GET', body) {
  const token = await cloudSync.getAccessToken();
  if (!token) throw new Error('Inicia sesión para administrar tu suscripción.');
  const response = await fetch(`${API_BASE}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'No se pudo conectar con la facturación.');
  return result;
}

async function refresh() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    update({ loading: true, error: '' });
    try {
      const result = await request('status');
      update({ ...result, loading: false, error: '' });
      applyConcurrency();
      scheduleExpiryRefresh();
      if (result.available) await cloudSync.refreshSubscriptionAccess();
      return result;
    } catch (error) {
      update({ available: false, active: false, plan: null, status: 'unavailable', nextPaymentAt: null, paidThroughAt: null, loading: false, error: error.message });
      applyConcurrency();
      scheduleExpiryRefresh();
      return state;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export const billing = {
  getState() { return state; },
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  start() {
    if (started) return () => {};
    started = true;
    observedEmail = cloudSync.getState().email;
    if (observedEmail) void refresh();
    stopCloudSync = cloudSync.subscribe(() => {
      const email = cloudSync.getState().email;
      if (email === observedEmail) return;
      observedEmail = email;
      if (email) void refresh();
      else {
        update({ available: false, active: false, plan: null, status: 'unknown', nextPaymentAt: null, paidThroughAt: null, loading: false, error: '' });
        applyConcurrency();
        scheduleExpiryRefresh();
      }
    });
    return () => {
      stopCloudSync?.();
      stopCloudSync = null;
      if (expiryTimer) window.clearTimeout(expiryTimer);
      expiryTimer = null;
      started = false;
    };
  },
  refresh,
  async checkout(plan) {
    update({ loading: true, error: '' });
    try {
      const result = await request('checkout', 'POST', { plan });
      update({ loading: false });
      return result;
    } catch (error) {
      update({ loading: false, error: error.message });
      throw error;
    }
  },
  async cancel() {
    update({ loading: true, error: '' });
    try {
      await request('cancel', 'POST', {});
      return await refresh();
    } catch (error) {
      update({ loading: false, error: error.message });
      throw error;
    }
  },
  setDownloadConcurrency(value) {
    const concurrency = Number(value);
    if (!ALLOWED_CONCURRENCY.includes(concurrency) || !state.active) return;
    try { localStorage.setItem(DOWNLOAD_CONCURRENCY_KEY, String(concurrency)); } catch {}
    applyConcurrency();
  },
  getDownloadConcurrency() { return state.active ? selectedConcurrency() : 1; },
};
