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
  try {
    const raw = JSON.stringify(v);
    localStorage.setItem(KEY, raw);
    cachedRaw = raw;
    cachedData = v;
  } catch { cachedRaw = undefined; cachedData = undefined; }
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
    return read()[cap(mangaUrl, sourceId)] || null;
  },

  link(mangaUrl, sourceId, anilistId, cover, coverLocal) {
    if (!mangaUrl || !anilistId) return;
    const data = read();
    const key = cap(mangaUrl, sourceId);
    data[key] = {
      ...(data[key] || {}),
      id: anilistId,
      linkedAt: Date.now(),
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
      comickLinkedAt: Date.now(),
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
      kanpaiLinkedAt: Date.now(),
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
    if (!data[nextKey]) data[nextKey] = data[currentKey];
    delete data[currentKey];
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
    if (provider === 'comick') {
      delete current.comickId;
      delete current.comickLinkedAt;
      delete current.comickCover;
    } else if (provider === 'kanpaiwiki') {
      delete current.kanpaiId;
      delete current.kanpaiLinkedAt;
      delete current.kanpaiCover;
    } else if (provider === 'anilist') {
      delete current.id;
      delete current.linkedAt;
      delete current.cover;
      delete current.coverLocal;
    } else delete data[key];
    if (!current.id && !current.comickId && !current.kanpaiId) delete data[key];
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
      delete data[key];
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
