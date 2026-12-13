const API = 'https://api.kanpaiwiki.com/api/public/v1';

const clientId = () => {
  if (typeof import.meta === 'undefined' || !import.meta.env) return '';
  return import.meta.env.VITE_KANPAI_CLIENT_ID || '';
};

export class KanpaiError extends Error {
  constructor(message, { status = 0, code = '', retryAfter = '' } = {}) {
    super(message);
    this.name = 'KanpaiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

function queryParams(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

async function request(path, { token, params, method = 'GET', body } = {}) {
  const headers = { accept: 'application/json' };
  const id = clientId();
  if (id) headers['X-Client-Id'] = id;
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${API}${path}${queryParams(params)}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new KanpaiError(payload?.error?.message || `KanpaiWiki respondió HTTP ${response.status}.`, {
      status: response.status,
      code: payload?.error?.code || '',
      retryAfter: response.headers.get('retry-after') || ''
    });
  }
  return payload;
}

export const kanpaiRequest = request;

const includeParam = (include) => (Array.isArray(include) ? include.join(',') : include);

export const kanpai = {
  isConfigured: () => !!clientId(),
  clientId,

  status: () => request('/'),

  media: (id, { include } = {}) =>
    request(`/media/${encodeURIComponent(id)}`, { params: { include: includeParam(include) } }),

  catalog: ({ search, type, format, status, season, year, genre, country, source, sort, cursor, limit } = {}) =>
    request('/media', { params: { search, type, format, status, season, year, genre, country, source, sort, cursor, limit } }),

  lookup: ({ anilistId, malId, type } = {}) =>
    request('/media/lookup', { params: { anilist_id: anilistId, mal_id: malId, type } }),

  myList: (token, { type, status, updatedSince, cursor, limit } = {}) =>
    request('/me/list', { token, params: { type, status, updated_since: updatedSince, cursor, limit } }),

  listEntry: (token, mediaId) =>
    request(`/me/list/${encodeURIComponent(mediaId)}`, { token }),

  updateListEntry: (token, mediaId, patch) =>
    request(`/me/list/${encodeURIComponent(mediaId)}`, { token, method: 'PATCH', body: patch }),

  replaceListEntry: (token, mediaId, entry) =>
    request(`/me/list/${encodeURIComponent(mediaId)}`, { token, method: 'PUT', body: entry }),

  removeListEntry: (token, mediaId) =>
    request(`/me/list/${encodeURIComponent(mediaId)}`, { token, method: 'DELETE' }),

  favorites: (token, { type = 'media' } = {}) =>
    request('/me/favorites', { token, params: { type } }),

  addFavorite: (token, type, id) =>
    request(`/me/favorites/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, { token, method: 'PUT' }),

  removeFavorite: (token, type, id) =>
    request(`/me/favorites/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, { token, method: 'DELETE' })
};
