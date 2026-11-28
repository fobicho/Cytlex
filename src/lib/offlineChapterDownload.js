import { extensions, isExtensionAllowed } from './extensions.js';
import { fetchImageBlob } from './browserHttp.js';
import { fetchChapterPages } from './chapterLoader.js';
import { unscramble4x4 } from './imageTransforms.js';
import { offlineChapterKey, saveOfflineChapter } from './offlineChapters.js';
import { settings } from './settings.js';

function throwIfAborted(signal) {
  if (signal?.aborted) throw signal.reason || new DOMException('Descarga cancelada.', 'AbortError');
}

async function loadPage(chapter, index, signal) {
  throwIfAborted(signal);
  const source = chapter.pages[index];
  let blob = null;
  if (chapter.combinedImages?.[index]) {
    try {
      const combined = await chapter.combinedImages[index];
      if (combined instanceof Blob && combined.type.startsWith('image/')) blob = combined;
    } catch (error) {
      throwIfAborted(signal);
    }
  }

  if (!blob) {
    const fallback = chapter.pageFallbacks?.[index];
    const candidates = fallback && fallback !== source ? [source, fallback] : [source];
    let pageError = null;
    for (const candidate of candidates) {
      throwIfAborted(signal);
      try {
        blob = await fetchImageBlob(candidate, signal, chapter.imageReferer || '', chapter.imageCookie || '');
        if (blob) break;
      } catch (error) {
        if (signal?.aborted) throw error;
        pageError = error;
      }
    }
    if (!blob) throw pageError || new Error(`No se pudo descargar la página ${index + 1}.`);
  }

  if (chapter.pageTransforms?.[index] === 'scramble-4x4') blob = await unscramble4x4(blob);
  throwIfAborted(signal);
  if (!(blob instanceof Blob) || !blob.type.startsWith('image/')) {
    throw new Error(`La página ${index + 1} no es una imagen válida.`);
  }
  return blob;
}

export async function downloadOfflineChapter(task, signal, onProgress = () => {}, { pageConcurrency = 4 } = {}) {
  const manifest = extensions.manifest(task.sourceId);
  if (!extensions.isInstalled(task.sourceId)) throw new Error('La extensión de esta fuente ya no está instalada.');
  if (!isExtensionAllowed(manifest, !!settings.get().showAdultExtensions)) {
    throw new Error('Esta extensión está bloqueada en los ajustes de contenido para adultos.');
  }
  throwIfAborted(signal);
  try { await navigator.storage?.persist?.(); } catch {}

  const chapter = await fetchChapterPages(task.chapterUrl, task.sourceId, signal);
  throwIfAborted(signal);
  if (!chapter?.pages?.length) throw new Error('La fuente no encontró páginas para este capítulo.');

  const images = new Array(chapter.pages.length);
  let nextIndex = 0;
  let completed = 0;
  let failure = null;
  onProgress({ completed, total: images.length, phase: 'pages' });
  const worker = async () => {
    while (!signal?.aborted && !failure) {
      const index = nextIndex++;
      if (index >= images.length) return;
      try {
        images[index] = await loadPage(chapter, index, signal);
        completed += 1;
        onProgress({ completed, total: images.length, phase: 'pages' });
      } catch (error) {
        failure ||= error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, Number(pageConcurrency) || 1), images.length) }, worker));
  throwIfAborted(signal);
  if (failure) throw failure;

  const key = offlineChapterKey(task.sourceId, task.chapterUrl);
  await saveOfflineChapter(key, chapter, images, {
    sourceId: task.sourceId,
    sourceName: task.sourceName || task.sourceId,
    chapterUrl: task.chapterUrl,
    chapterTitle: chapter.label || task.chapterTitle || 'Capítulo',
    mangaUrl: task.mangaUrl,
    mangaTitle: task.mangaTitle || 'Manga',
  });
}
