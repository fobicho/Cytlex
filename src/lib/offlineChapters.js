import { createDatabaseOpener } from './indexedDb.js';

const DB_NAME = 'cytlex-offline-chapters';
const CHAPTERS = 'chapters';
const METADATA = 'metadata';
const openDb = createDatabaseOpener(DB_NAME, 1, (event) => {
  const db = event.target.result;
  if (!db.objectStoreNames.contains(CHAPTERS)) db.createObjectStore(CHAPTERS, { keyPath: 'key' });
  if (!db.objectStoreNames.contains(METADATA)) db.createObjectStore(METADATA, { keyPath: 'key' });
});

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
}
