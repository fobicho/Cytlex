import { notifyCloudSyncLocalChange } from './cloudSyncEvents.js';

const KEY = 'cytlex:tracking:v1';

let cachedRaw;
let cachedData;
const read = () => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== cachedRaw || !cachedData) {
      cachedData = JSON.parse(raw) || {};
      cachedRaw = raw;
    }
    return cachedData;
  } catch { return {}; }
};
const write = (v) => {
  let saved = false;
  try {
    const raw = JSON.stringify(v);
    localStorage.setItem(KEY, raw);
    cachedRaw = raw;
    cachedData = v;
    saved = true;
  } catch { cachedRaw = undefined; cachedData = undefined; }
  if (saved) notifyCloudSyncLocalChange({ type: 'tracking' });
};

const cap = (url, sourceId = 'leercapitulo') => `${sourceId}|${url}`;

const listeners = new Set();
const notify = () => listeners.forEach((l) => l());

export const tracking = {
  reload() {
    cachedRaw = undefined;
    cachedData = undefined;
    read();
    notify();
  },

  subscribe(l) {
    listeners.add(l);
    return () => listeners.delete(l);
  },

  get(mangaUrl, sourceId) {
    if (!mangaUrl) return null;
    const entry = read()[cap(mangaUrl, sourceId)];
    return entry?.id || entry?.comickId || entry?.kanpaiId ? entry : null;
  },

  link(mangaUrl, sourceId, anilistId, cover, coverLocal) {
    if (!mangaUrl || !anilistId) return;
    const data = read();
    const key = cap(mangaUrl, sourceId);
    const previous = data[key];
    data[key] = {
      ...(previous || {}),
      id: anilistId,
      linkedAt: Math.max(Date.now(), (Number(previous?.unlinkedAt?.anilist) || 0) + 1),
      ...(cover ? { cover } : {}),
      ...(coverLocal ? { coverLocal } : {})
    };
    write(data);
    notify();
  },

  linkComick(mangaUrl, sourceId, comickId, cover) {
    if (!mangaUrl || !comickId) return;
    const data = read();
    const key = cap(mangaUrl, sourceId);
    const previous = data[key];
    data[key] = {
      ...(previous || {}),
      comickId: String(comickId),
      comickLinkedAt: Math.max(Date.now(), (Number(previous?.unlinkedAt?.comick) || 0) + 1),
      ...(cover ? { comickCover: cover } : {})
    };
    if (!cover && previous?.comickId && previous.comickId !== String(comickId)) delete data[key].comickCover;
    write(data);
    notify();
  },

  linkKanpai(mangaUrl, sourceId, kanpaiId, cover) {
    if (!mangaUrl || !kanpaiId) return;
    const data = read();
    const key = cap(mangaUrl, sourceId);
    const previous = data[key];
    data[key] = {
      ...(previous || {}),
      kanpaiId: String(kanpaiId),
      kanpaiLinkedAt: Math.max(Date.now(), (Number(previous?.unlinkedAt?.kanpaiwiki) || 0) + 1),
      ...(cover ? { kanpaiCover: cover } : {})
    };
    if (!cover && previous?.kanpaiId && previous.kanpaiId !== String(kanpaiId)) delete data[key].kanpaiCover;
    write(data);
    notify();
  },

  move(mangaUrl, nextUrl, sourceId, nextSourceId = sourceId) {
    if (!mangaUrl || !nextUrl || (mangaUrl === nextUrl && sourceId === nextSourceId)) return;
    const data = read();
    const currentKey = cap(mangaUrl, sourceId);
    const nextKey = cap(nextUrl, nextSourceId);
    if (!data[currentKey]) return;
    const current = data[currentKey];
    if (!current.id && !current.comickId && !current.kanpaiId) return;
    if (!data[nextKey]) data[nextKey] = current;
    const unlinkedAt = { ...(current.unlinkedAt || {}) };
    if (current.id) unlinkedAt.anilist = Date.now();
    if (current.comickId) unlinkedAt.comick = Date.now();
    if (current.kanpaiId) unlinkedAt.kanpaiwiki = Date.now();
    data[currentKey] = { unlinkedAt };
    write(data);
    notify();
  },

  updateCover(mangaUrl, sourceId, { cover, coverLocal } = {}) {
    if (!mangaUrl) return;
    const data = read();
    const k = cap(mangaUrl, sourceId);
    if (!data[k]) return;
    if (cover) data[k].cover = cover;
    if (coverLocal) data[k].coverLocal = coverLocal;
    if (cover || coverLocal) data[k].linkedAt = Date.now();
    write(data);
    notify();
  },

  updateComickCovers(coversById) {
    if (!(coversById instanceof Map) || !coversById.size) return;
    const data = read();
    let changed = false;
    for (const entry of Object.values(data)) {
      const cover = coversById.get(String(entry?.comickId || ''));
      if (!entry?.comickId || !cover || entry.comickCover === cover) continue;
      entry.comickCover = cover;
      entry.comickLinkedAt = Date.now();
      changed = true;
    }
    if (!changed) return;
    write(data);
    notify();
  },

  updateKanpaiCovers(coversById) {
    if (!(coversById instanceof Map) || !coversById.size) return;
    const data = read();
    let changed = false;
    for (const entry of Object.values(data)) {
      const cover = coversById.get(String(entry?.kanpaiId || ''));
      if (!entry?.kanpaiId || !cover || entry.kanpaiCover === cover) continue;
      entry.kanpaiCover = cover;
      entry.kanpaiLinkedAt = Date.now();
      changed = true;
    }
    if (!changed) return;
    write(data);
    notify();
  },

  unlink(mangaUrl, sourceId, provider) {
    if (!mangaUrl) return;
    const data = read();
    const key = cap(mangaUrl, sourceId);
    const current = data[key];
    if (!current) return;
    const unlinkedAt = { ...(current.unlinkedAt || {}) };
    if (provider === 'comick') {
      if (current.comickId) unlinkedAt.comick = Date.now();
      delete current.comickId;
      delete current.comickLinkedAt;
      delete current.comickCover;
    } else if (provider === 'kanpaiwiki') {
      if (current.kanpaiId) unlinkedAt.kanpaiwiki = Date.now();
      delete current.kanpaiId;
      delete current.kanpaiLinkedAt;
      delete current.kanpaiCover;
    } else if (provider === 'anilist') {
      if (current.id) unlinkedAt.anilist = Date.now();
      delete current.id;
      delete current.linkedAt;
      delete current.cover;
      delete current.coverLocal;
    } else {
      if (current.id) unlinkedAt.anilist = Date.now();
      if (current.comickId) unlinkedAt.comick = Date.now();
      if (current.kanpaiId) unlinkedAt.kanpaiwiki = Date.now();
      delete current.id;
      delete current.linkedAt;
      delete current.cover;
      delete current.coverLocal;
      delete current.comickId;
      delete current.comickLinkedAt;
      delete current.comickCover;
      delete current.kanpaiId;
      delete current.kanpaiLinkedAt;
      delete current.kanpaiCover;
    }
    if (Object.keys(unlinkedAt).length) current.unlinkedAt = unlinkedAt;
    if (!current.id && !current.comickId && !current.kanpaiId && !Object.keys(unlinkedAt).length) delete data[key];
    write(data);
    notify();
  },

  reassignSource(oldId, newId) {
    if (!oldId || !newId || oldId === newId) return;
    const data = read();
    const prefix = `${oldId}|`;
    let changed = false;
    for (const [key, value] of Object.entries(data)) {
      if (!key.startsWith(prefix)) continue;
      const nextKey = `${newId}|${key.slice(prefix.length)}`;
      if (!data[nextKey]) data[nextKey] = value;
      if (value.id || value.comickId || value.kanpaiId) {
        const unlinkedAt = { ...(value.unlinkedAt || {}) };
        if (value.id) unlinkedAt.anilist = Date.now();
        if (value.comickId) unlinkedAt.comick = Date.now();
        if (value.kanpaiId) unlinkedAt.kanpaiwiki = Date.now();
        data[key] = { unlinkedAt };
      } else if (!data[nextKey]) data[nextKey] = value;
      changed = true;
    }
    if (changed) {
      write(data);
      notify();
    }
  },

  linkedCount(provider = 'anilist') {
    return Object.values(read()).filter((entry) => provider === 'comick'
      ? !!entry?.comickId
      : provider === 'kanpaiwiki'
        ? !!entry?.kanpaiId
        : !!entry?.id).length;
  }
};
