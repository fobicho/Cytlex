import { api } from './api.js';
import { extensions } from './extensions.js';
import { fetchAchyChapter, fetchAnzMangaChapter, fetchInmangaChapter, fetchKomiwaChapter, fetchLeerCapituloChapter, fetchMangaDexChapter, fetchMangaLectChapter, fetchMangaOniChapter, fetchMangaPlusChapter, fetchOlympusChapter, fetchOnfChapter, fetchZonaTmoChapter } from './browserHttp.js';

export async function fetchChapterPages(chapterUrl, sourceId, signal, { retryFresh = true } = {}) {
  let chapter = null;
  let optimizedError = null;
  const canUseOptimizedLoader = extensions.isInstalled(sourceId) && !window.cytlex?.httpGet;

  if (canUseOptimizedLoader && sourceId.startsWith('mangadex')) {
    return fetchMangaDexChapter(chapterUrl, signal);
  }
  if (canUseOptimizedLoader && (sourceId === 'mangaplus' || sourceId === 'mangaplus-en')) {
    return fetchMangaPlusChapter(chapterUrl, signal, sourceId);
  }
  if (canUseOptimizedLoader && sourceId === 'achymanga') {
    try { chapter = await fetchAchyChapter(chapterUrl, signal); } catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }
  if (canUseOptimizedLoader && sourceId === 'anzmanga') {
    try { chapter = await fetchAnzMangaChapter(chapterUrl, signal); } catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }
  if (canUseOptimizedLoader && sourceId === 'olympusscanlation') {
    try { chapter = await fetchOlympusChapter(chapterUrl, signal); } catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }
  if (canUseOptimizedLoader && sourceId === 'onfmangas') {
    try { chapter = await fetchOnfChapter(chapterUrl, signal); } catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }
  if (canUseOptimizedLoader && sourceId === 'zonatmo') {
    try { chapter = await fetchZonaTmoChapter(chapterUrl, signal); } catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }
  if (canUseOptimizedLoader && sourceId === 'inmanga') {
    try { chapter = await fetchInmangaChapter(chapterUrl, signal); } catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }
  if (canUseOptimizedLoader && sourceId === 'mangalect') {
    try { chapter = await fetchMangaLectChapter(chapterUrl, signal); } catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }
  if (canUseOptimizedLoader && sourceId === 'leercapitulo') {
    try { chapter = await fetchLeerCapituloChapter(chapterUrl, signal); }
    catch (error) {
      if (signal?.aborted || ![404, 405].includes(error?.status)) throw error;
    }
  }
  if (canUseOptimizedLoader && sourceId === 'mangaoni') {
    try { chapter = await fetchMangaOniChapter(chapterUrl, signal); } catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }
  if (canUseOptimizedLoader && sourceId === 'komiwa') {
    try { chapter = await fetchKomiwaChapter(chapterUrl, signal); }
    catch (error) { if (signal?.aborted) throw error; optimizedError = error; }
  }

  if (!chapter) chapter = await api.chapter(chapterUrl, sourceId);
  if (!chapter?.pages?.length && retryFresh) chapter = await api.chapter(chapterUrl, sourceId, { fresh: true });
  if (!chapter?.pages?.length && optimizedError) throw optimizedError;
  return chapter;
}
