import { kanpaiRequest } from './kanpai.js';

const AUTH_URL = 'https://kanpaiwiki.com/oauth/authorize';
const TOKEN_URL = 'https://api.kanpaiwiki.com/oauth/token';
const REVOKE_URL = 'https://api.kanpaiwiki.com/oauth/revoke';
const TOKEN_KEY = 'cytlex:kanpai:session:v1';
const ATTEMPT_KEY = 'cytlex:kanpai:oauth-attempt:v1';
const ERROR_KEY = 'cytlex:kanpai:oauth-error:v1';
const REQUESTED_SCOPE = 'profile:read lists:read lists:write favorites:read favorites:write';
const DEFAULT_CLIENT_ID = '01a26cb4-41e1-7d89-8a6c-895f815b9ec8';

const listeners = new Set();
let refreshPromise = null;

function emit() {
  for (const listener of listeners) listener();
}

function clientId() {
  return String(import.meta.env.VITE_KANPAI_CLIENT_ID || DEFAULT_CLIENT_ID).trim();
}

function browserStorage() {
  try {
    return window.sessionStorage;
  } catch {
    throw new Error('El navegador no permite iniciar la conexión segura con KanpaiWiki.');
  }
}

function tokenStorage() {
  try {
    return window.localStorage;
  } catch {
    throw new Error('El navegador no permite guardar la sesión de KanpaiWiki.');
  }
}

function storedTokens() {
  try {
    const persistent = tokenStorage();
    let raw = persistent.getItem(TOKEN_KEY);
    if (!raw) {
      raw = browserStorage().getItem(TOKEN_KEY);
      if (raw) persistent.setItem(TOKEN_KEY, raw);
      browserStorage().removeItem(TOKEN_KEY);
    }
    const value = JSON.parse(raw || 'null');
    return value?.accessToken ? value : null;
  } catch {
    return null;
  }
}

function storeTokens(value) {
  const storage = tokenStorage();
  if (value) storage.setItem(TOKEN_KEY, JSON.stringify(value));
  else storage.removeItem(TOKEN_KEY);
  browserStorage().removeItem(TOKEN_KEY);
  emit();
  return value;
}

function callbackUri() {
  const configured = String(import.meta.env.VITE_KANPAI_REDIRECT_URI || '').trim();
  if (configured) return new URL(configured).toString();
  if (typeof window === 'undefined' || !/^https?:$/.test(window.location.protocol)) {
    throw new Error('KanpaiWiki solo puede conectarse desde la web; configura VITE_KANPAI_REDIRECT_URI si usas otra URL.');
  }
  return new URL('/', window.location.origin).toString();
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function randomValue() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

function safeReturnPath(value) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')
    ? value
    : '/ajustes?section=seguimiento';
}

function storeAuthError(message) {
  try {
    browserStorage().setItem(ERROR_KEY, String(message || 'No se pudo conectar con KanpaiWiki.'));
  } catch {}
}

function parseError(body, status) {
  return body?.error_description || body?.message || body?.error?.message || body?.error || `KanpaiWiki respondió HTTP ${status}.`;
}

async function readBody(response) {
  return response.json().catch(() => null);
}

function setTokens(body, fallbackScope = '') {
  if (!body?.access_token) throw new Error('KanpaiWiki no devolvió un token de acceso.');
  return storeTokens({
    accessToken: body.access_token,
    refreshToken: body.refresh_token || null,
    expiresAt: Date.now() + Math.max(1, Number(body.expires_in) || 3600) * 1000,
    scope: String(body.scope || fallbackScope || '')
  });
}

async function refreshAccessToken() {
  if (refreshPromise) return refreshPromise;
  const current = storedTokens();
  if (!current?.refreshToken) {
    storeTokens(null);
    throw new Error('La sesión de KanpaiWiki caducó. Vuelve a conectar tu cuenta.');
  }
  refreshPromise = (async () => {
    try {
      const response = await fetch(TOKEN_URL, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId(),
          refresh_token: current.refreshToken
        })
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(parseError(body, response.status));
      return setTokens(body, current.scope);
    } catch (error) {
      storeTokens(null);
      throw new Error(`No se pudo renovar la sesión de KanpaiWiki. Vuelve a conectar tu cuenta. ${error?.message || ''}`.trim());
    }
  })().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

async function accessToken() {
  const current = storedTokens();
  if (!current?.accessToken) throw new Error('Conecta tu cuenta de KanpaiWiki para continuar.');
  if (Date.now() + 30_000 < current.expiresAt) return current.accessToken;
  return (await refreshAccessToken()).accessToken;
}

export async function consumeKanpaiOAuthCallback() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (!params.has('code') && !params.has('error')) return false;

  const storage = browserStorage();
  let attempt = null;
  try {
    attempt = JSON.parse(storage.getItem(ATTEMPT_KEY) || 'null');
  } catch {}
  if (!attempt || params.getAll('state').length !== 1 || params.get('state') !== attempt.state) return false;
  storage.removeItem(ATTEMPT_KEY);

  const returnPath = safeReturnPath(attempt?.returnPath);
  try {
    if (Date.now() - Number(attempt.createdAt) > 10 * 60_000) {
      throw new Error('La autorización de KanpaiWiki no es válida o ha caducado. Inténtalo de nuevo.');
    }
    if (params.has('error')) {
      throw new Error(params.get('error_description') || 'KanpaiWiki rechazó la conexión.');
    }
    if (params.getAll('code').length !== 1 || !params.get('code')) {
      throw new Error('KanpaiWiki no devolvió un código de autorización válido.');
    }

    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId(),
        code: params.get('code'),
        redirect_uri: attempt.redirectUri,
        code_verifier: attempt.verifier
      })
    });
    const body = await readBody(response);
    if (!response.ok) throw new Error(parseError(body, response.status));
    const connected = setTokens(body, REQUESTED_SCOPE);
    try {
      await kanpaiRequest('/me/list', { token: connected.accessToken, params: { limit: 1 } });
    } catch (listError) {
      if (listError?.status === 403 || listError?.status === 401) {
        storeTokens(null);
        throw new Error('KanpaiWiki no concedió el permiso para leer tu lista.');
      }
    }
    storage.removeItem(ERROR_KEY);
  } catch (error) {
    storeAuthError(error?.message || 'No se pudo conectar con KanpaiWiki.');
    storeTokens(null);
  } finally {
    window.history.replaceState(window.history.state, '', returnPath);
  }
  return true;
}

export function consumeKanpaiAuthError() {
  try {
    const storage = browserStorage();
    const error = storage.getItem(ERROR_KEY) || '';
    storage.removeItem(ERROR_KEY);
    return error;
  } catch {
    return '';
  }
}

export const kanpaiSession = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  status() {
    const current = storedTokens();
    const scopes = current?.scope.split(/\s+/).filter(Boolean) || [];
    return {
      connected: !!current?.accessToken,
      canWrite: scopes.includes('lists:write'),
      scopes,
      expiresAt: current?.expiresAt || null,
      hasRefreshToken: !!current?.refreshToken
    };
  },

  async login(returnPath = '/ajustes?section=seguimiento') {
    const id = clientId();
    if (!id) throw new Error('Falta configurar VITE_KANPAI_CLIENT_ID.');
    if (!window.isSecureContext) throw new Error('KanpaiWiki requiere una conexión HTTPS o localhost para iniciar sesión.');
    if (!crypto?.subtle) throw new Error('Este navegador no permite generar una conexión PKCE segura.');

    const verifier = randomValue();
    const state = randomValue();
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const redirectUri = callbackUri();
    browserStorage().setItem(ATTEMPT_KEY, JSON.stringify({
      state,
      verifier,
      redirectUri,
      returnPath: safeReturnPath(returnPath),
      createdAt: Date.now()
    }));

    const authorize = new URL(AUTH_URL);
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: id,
      redirect_uri: redirectUri,
      scope: REQUESTED_SCOPE,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    }).toString();
    window.location.assign(authorize.toString());
    return { redirecting: true };
  },

  async request(path, options = {}) {
    let access = await accessToken();
    try {
      return await kanpaiRequest(path, { ...options, token: access });
    } catch (error) {
      if (error?.status !== 401 || !storedTokens()?.refreshToken) throw error;
      access = (await refreshAccessToken()).accessToken;
      return kanpaiRequest(path, { ...options, token: access });
    }
  },

  async profile() {
    return this.request('/me');
  },

  async logout() {
    const old = storedTokens();
    storeTokens(null);
    emit();
    const id = clientId();
    if (old && id) {
      const credentials = [
        ...(old.refreshToken ? [[old.refreshToken, 'refresh_token']] : []),
        ...(old.accessToken ? [[old.accessToken, 'access_token']] : [])
      ];
      await Promise.allSettled(credentials.map(([token, hint]) => fetch(REVOKE_URL, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: id, token, token_type_hint: hint })
      })));
    }
    return this.status();
  }
};
