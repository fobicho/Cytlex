import { anilistList } from './anilist.js';
import { tracking } from './tracking.js';
import { session } from './session.js';
import { comickList } from './comick.js';
import { comickSession } from './comickSession.js';
import { kanpaiSession } from './kanpaiSession.js';

const DEBOUNCE_MS = 2000;
const GONE = 30 * 24 * 60 * 60 * 1000;

const chapterNumber = (chapter) => {
  const explicit = chapter?.number ?? chapter?.chapterNumber;
  if (explicit != null && String(explicit).trim() && Number.isFinite(Number(explicit))) return Number(explicit);
  const m = String(chapter?.title || '').match(/(-?\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const SEED_KEY = 'cytlex:anilistSeeded';

export function seedFromAniList(anilistId) {
  if (!anilistId) return;
  try {
    const data = JSON.parse(localStorage.getItem(SEED_KEY)) || {};
    if (data[anilistId]) return;
    data[anilistId] = true;
    localStorage.setItem(SEED_KEY, JSON.stringify(data));
  } catch {}
}

let timer = null;
let pending = new Map();
let inFlight = false;

async function flush() {
  if (!pending.size || inFlight) return;
  const tasks = [...pending.values()];
  pending.clear();
  inFlight = true;
  try {
    for (const task of tasks) {
      try {
        await task();
      } catch (e) {
        console.warn('[Cytlex] no se pudo sincronizar el seguimiento:', e?.message || e);
      }
    }
  } finally {
    inFlight = false;
    if (pending.size) void flush();
  }
}

const schedule = (key, task) => {
  pending.set(key, task);
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, DEBOUNCE_MS);
};

function completedChapter(chapter) {
  const n = chapterNumber(chapter);
  return n == null ? null : { n, url: chapter.url, title: chapter.title };
}

function comickProgressNumber(entry) {
  const value = entry?.progress?.number;
  if (value == null || String(value).trim() === '') return null;
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

async function pushComickChapter(comickId, best) {
  const st = comickSession.status();
  if (!st.connected || !st.canWrite) return;
  let entry = null;
  try {
    entry = await comickList.entry(comickId);
  } catch (error) {
    if (error?.status !== 404) throw error;
  }
  const current = comickProgressNumber(entry);
  if (current != null && current >= best.n) return;
  await comickList.saveEntry({
    hid: comickId,
    ...(entry ? {} : { status: 1, create: true }),
    progress: { number: String(best.n) }
  });
}

async function pushKanpaiChapter(kanpaiId, best) {
  const st = kanpaiSession.status();
  if (!st.connected || !st.canWrite) return;
  const target = Math.max(0, Math.floor(best.n));
  let entry = null;
  try {
    entry = (await kanpaiSession.request(`/me/list/${encodeURIComponent(kanpaiId)}`)).data || null;
  } catch (error) {
    if (error?.status !== 404) throw error;
  }
  if (entry && Number(entry.progress) >= target) return;
  await kanpaiSession.request(`/me/list/${encodeURIComponent(kanpaiId)}`, {
    method: entry ? 'PATCH' : 'PUT',
    body: { ...(entry ? {} : { status: 'WATCHING' }), progress: target }
  });
}

export const sync = {
  pushChapter({ mangaUrl, sourceId, chapter }) {
    const linked = tracking.get(mangaUrl, sourceId);
    if (!linked?.id && !linked?.comickId && !linked?.kanpaiId) return;

    const best = completedChapter(chapter);
    if (!best) return;

    if (linked.id) schedule(`anilist:${linked.id}`, async () => {
      const st = await session.status();
      if (!st.connected) return;
      const entry = await anilistList.entry(linked.id);
      if (entry && entry.progress >= best.n) return;
      await anilistList.saveEntry({ mediaId: linked.id, entryId: entry?.entryId, progress: best.n });
    });

    if (linked.comickId) schedule(`comick:${linked.comickId}`, () => pushComickChapter(linked.comickId, best));

    if (linked.kanpaiId) schedule(`kanpaiwiki:${linked.kanpaiId}`, () => pushKanpaiChapter(linked.kanpaiId, best));
  },

  async pushNow({ mangaUrl, sourceId, chapter }) {
    const linked = tracking.get(mangaUrl, sourceId);
    if (!linked?.id && !linked?.comickId && !linked?.kanpaiId) return;
    const best = completedChapter(chapter);
    if (!best) return;
    const tasks = [];
    if (linked.id) tasks.push((async () => {
      const st = await session.status();
      if (!st.connected) return;
      const entry = await anilistList.entry(linked.id);
      if (entry && entry.progress >= best.n) return;
      await anilistList.saveEntry({ mediaId: linked.id, entryId: entry?.entryId, progress: best.n });
    })());
    if (linked.comickId) tasks.push(pushComickChapter(linked.comickId, best));
    if (linked.kanpaiId) tasks.push(pushKanpaiChapter(linked.kanpaiId, best));
    await Promise.all(tasks);
  }
};

