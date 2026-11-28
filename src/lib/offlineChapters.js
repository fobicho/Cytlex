import { createDatabaseOpener } from './indexedDb.js';

const DB_NAME = 'cytlex-offline-chapters';
const CHAPTERS = 'chapters';
const METADATA = 'metadata';
export const OFFLINE_CHAPTERS_CHANGE_EVENT = 'cytlex:offline-chapters-changed';
const openDb = createDatabaseOpener(DB_NAME, 1, (event) => {
  const db = event.target.result;
  if (!db.objectStoreNames.contains(CHAPTERS)) db.createObjectStore(CHAPTERS, { keyPath: 'key' });
  if (!db.objectStoreNames.contains(METADATA)) db.createObjectStore(METADATA, { keyPath: 'key' });
});

function announceChapterChange() {
  window.dispatchEvent(new Event(OFFLINE_CHAPTERS_CHANGE_EVENT));
}

export function offlineChapterKey(sourceId, chapterUrl) {
  try {
    const url = new URL(chapterUrl, window.location.href);
    url.hash = '';
    url.pathname = url.pathname.replace(/\/+$/, '');
    return `${sourceId}|${url.href}`;
  } catch {
    return `${sourceId}|${String(chapterUrl || '').replace(/\/+$/, '')}`;
  }
}

export async function readOfflineChapter(key) {
  try {
    const db = await openDb();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(CHAPTERS, 'readonly');
      const request = tx.objectStore(CHAPTERS).get(key);
      request.onsuccess = () => {
        const entry = request.result;
        if (!entry?.pages?.length || entry.pages.length !== entry.images?.length
          || entry.images.some((blob) => !(blob instanceof Blob))) {
          resolve(null);
          return;
        }
        resolve({ ...entry.chapter, pages: entry.pages, imageReferer: entry.imageReferer || '', fromOfflineDownload: true,
          combinedImages: entry.images.map((blob) => Promise.resolve(blob)) });
      };
      request.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });
  } catch { return null; }
}

export async function listOfflineChapters() {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(METADATA, 'readonly');
    const request = tx.objectStore(METADATA).getAll();
    request.onsuccess = () => resolve(request.result.sort((a, b) => b.savedAt - a.savedAt));
    request.onerror = () => reject(request.error);
  });
}

export async function getOfflineChapterMetadata(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(METADATA, 'readonly');
    const request = tx.objectStore(METADATA).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

export async function getOfflineChapterMetadataMany(keys) {
  const db = await openDb();
  if (!db || !keys.length) return [];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(METADATA, 'readonly');
    const store = tx.objectStore(METADATA);
    const requests = keys.map((key) => store.get(key));
    const results = new Array(requests.length);
    requests.forEach((request, index) => {
      request.onsuccess = () => { results[index] = request.result || null; };
      request.onerror = () => reject(request.error);
    });
    tx.oncomplete = () => resolve(results.filter(Boolean));
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('No se pudieron leer las descargas locales.'));
  });
}

export async function saveOfflineChapter(key, chapter, images, metadata) {
  if (!chapter?.pages?.length || images.length !== chapter.pages.length || images.some((blob) => !(blob instanceof Blob))) {
    throw new Error('No se descargaron todas las páginas del capítulo.');
  }
  const bytes = images.reduce((sum, blob) => sum + blob.size, 0);
  const record = {
    ...metadata,
    key,
    bytes,
    pageCount: images.length,
    savedAt: Date.now(),
    pages: chapter.pages,
    pageFallbacks: chapter.pageFallbacks || [],
    imageReferer: chapter.imageReferer || '',
    chapter: {
      label: chapter.label || metadata.chapterTitle || '',
      number: chapter.number,
      mangaUrl: chapter.mangaUrl || metadata.mangaUrl || '',
      options: chapter.options || [],
      prev: chapter.prev || null,
      next: chapter.next || null,
    },
    images,
  };
  const summary = Object.fromEntries(Object.entries(record).filter(([field]) => (
    !['chapter', 'pages', 'pageFallbacks', 'imageReferer', 'images'].includes(field)
  )));
  const db = await openDb();
  if (!db) throw new Error('El almacenamiento local no está disponible en este navegador.');
  await new Promise((resolve, reject) => {
    const tx = db.transaction([CHAPTERS, METADATA], 'readwrite');
    tx.objectStore(CHAPTERS).put(record);
    tx.objectStore(METADATA).put(summary);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('No se pudo guardar el capítulo en este dispositivo.'));
  });
  announceChapterChange();
  return summary;
}

export async function deleteOfflineChapter(key) {
  const db = await openDb();
  if (!db) return;
  await new Promise((resolve, reject) => {
    const tx = db.transaction([CHAPTERS, METADATA], 'readwrite');
    tx.objectStore(CHAPTERS).delete(key);
    tx.objectStore(METADATA).delete(key);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  announceChapterChange();
}

export async function clearOfflineChapters() {
  const db = await openDb();
  if (!db) return;
  await new Promise((resolve, reject) => {
    const tx = db.transaction([CHAPTERS, METADATA], 'readwrite');
    tx.objectStore(CHAPTERS).clear();
    tx.objectStore(METADATA).clear();
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  announceChapterChange();
}

export async function getOfflineStorageEstimate() {
  try { return await navigator.storage?.estimate?.() || null; } catch { return null; }
}
