const electronBridge = () => (typeof window !== 'undefined' ? window.cytlex : null);
let onfCookieJar = '';
const HTTP_GET_CACHE_TTL_MS = 20 * 1000;
const HTTP_GET_CACHE_MAX = 160;
const HTTP_GET_BATCH_WINDOW_MS = 250;
const HTTP_IMPORT_BATCH_WINDOW_MS = 2000;
let importBatchUsers = 0;
export function beginImportRequestBatching() {
  importBatchUsers += 1;
  let released = false;
  return () => {
    if (!released) importBatchUsers -= 1;
    released = true;
  };
}
const HTTP_CATALOG_BATCH_WINDOW_MS = 500;
const HTTP_GET_BATCH_MAX = 50;
const PROXY_IMAGE_BATCH_WINDOW_MS = 30;
const PROXY_IMAGE_BATCH_MAX = 50;
const PROXY_CATALOG_IMAGE_MAX = 50;
const PROXY_IMAGE_ITEM_MAX_BYTES = 8 * 1024 * 1024;
const PROXY_CHAPTER_IMAGE_BATCH_MAX = 50;
const ACHY_CATALOG_MAX_IMAGES = 49;
const ACHY_CATALOG_METADATA_MAX_BYTES = 64 * 1024 * 1024;
const httpGetCache = new Map();
const httpGetRequests = new Map();
const komiwaSearchCache = new Map();
let komiwaImportHints = new Map();
const httpGetBatchQueue = [];
const proxyImageBatchQueue = [];
const mangaDexCatalogImages = new Map();
const catalogRequestSources = new Map();
const catalogSearchBatches = new Map();
let httpGetBatchTimer;
let activeImportProxyBatches = 0;
let proxyImageBatchTimer;
export const catalogImageKey = (value) => {
  try {
    const url = new URL(value);
    if (url.hostname === 'cdn.achymanga.online') url.searchParams.delete('v');
    if ((url.hostname === 'www.leercapitulo.co' || url.hostname === 'leercapitulo.co') && /\/covers\//i.test(url.pathname)) {
      url.hostname = 'www.leercapitulo.co';
      url.search = '';
    }
    if (url.hostname === 'oni.ntr-files.online' && /^\/public\/archivos\/mangas\/.+\/cover\.jpg$/i.test(url.pathname)) url.search = '';
    url.hash = '';
    return url.href;
  } catch { return value; }
};
const batchHeaderNames = new Set([
  'accept', 'content-type', 'x-requested-with', 'user-agent', 'accept-language',
  'x-cytlex-upstream-origin', 'x-cytlex-upstream-referer', 'session-token'
]);

function mergeCookiePairs(...values) {
  const cookies = new Map();
  for (const value of values) {
    for (const part of String(value || '').split(';')) {
      const pair = part.trim();
      const separator = pair.indexOf('=');
      if (separator <= 0 || /[\r\n;]/.test(pair)) continue;
      const name = pair.slice(0, separator).trim();
      if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) continue;
      cookies.set(name, pair);
    }
  }
  return [...cookies.values()].join('; ').slice(0, 4096);
}

function proxyUrl(targetUrl, referer = '') {
  const configuredProxy = import.meta.env.VITE_CYTLEX_PROXY_URL;
  const endpoint = configuredProxy || '/api/proxy';
  const proxy = new URL(endpoint, window.location.href);
  proxy.searchParams.set('url', targetUrl);
  if (referer) proxy.searchParams.set('referer', referer);
  return proxy.href;
}

export function browserImageUrl(url, referer = '') {
  if (electronBridge()?.fetchImage) return url;
  try {
    const image = new URL(url);
    const { hostname } = image;
    const onfCdn = hostname === 'd33y4i2dmzjqjh.cloudfront.net';
    const mangaOniImage = hostname === 'oni.ntr-files.online'
      && /^\/public\/archivos\/(?:mangas|novelas)\//i.test(image.pathname);
    const mangaDexImage = hostname === 'uploads.mangadex.org' || hostname.endsWith('.mangadex.network');
    const sourceImage = hostname === 'images.mangalect.org' || hostname === 'mangalect.org'
      || hostname === 'inmanga.com'
      || hostname === 'cdn.achymanga.online'
      || hostname === 'komiwa.net' || hostname.endsWith('.komiwa.net') || hostname === 'blogger.googleusercontent.com' || hostname === 's.imgfi.com' || hostname === 'media.mangavault.lat'
      || hostname === 'drive.google.com' || hostname === 'drive.usercontent.google.com'
      || hostname === 'cdnlxd.xyz' || hostname.endsWith('.cdnlxd.xyz')
      || hostname === 'imagesolymp.xyz' || hostname === 'media.imagesolymp.xyz'
      || hostname === 'olympusxyz.com' || hostname.endsWith('.olympusxyz.com')
      || hostname === 'ntr-files.online' || hostname.endsWith('.ntr-files.online')
      || hostname === 'www.leercapitulo.co' || hostname === 'leercapitulo.co' || hostname.endsWith('.t34798ndc.com')
      || hostname === 'zonatmo.org' || hostname.endsWith('.zonatmo.org')
      || hostname === 'anzmanga25.com' || hostname === 'www.anzmanga25.com'
      || hostname === 'animebbg.net' || hostname.endsWith('.animebbg.net')
      || hostname === 'jumpg-assets.tokyo-cdn.com' || hostname === 'jumpg-assets3.tokyo-cdn.com';
    if (hostname === 'intomanga.com' || hostname.endsWith('.intomanga.com') || onfCdn || mangaDexImage || sourceImage || (hostname === 'onfmangas.com' && referer)) {
      const proxy = new URL(proxyUrl(url));
      const imageReferer = referer || (onfCdn ? 'https://onfmangas.com/' : mangaOniImage ? 'https://manga-oni.com/' : '');
      if (imageReferer) proxy.searchParams.set('referer', imageReferer);
      return proxy.href;
    }
  } catch {}
  return url;
}

function proxyRequestOptions(url, options, onfCookie = '') {
  const headers = new Headers(options.headers || {});
  const proxyHeaders = new Headers(headers);
  const target = new URL(url);
  const requestedOrigin = headers.get('origin');
  const requestedReferer = headers.get('referer');

  proxyHeaders.delete('origin');
  proxyHeaders.delete('referer');

  if (requestedOrigin && new URL(requestedOrigin).origin === target.origin) {
    proxyHeaders.set('x-cytlex-upstream-origin', target.origin);
  }
  if (requestedReferer && new URL(requestedReferer).origin === target.origin) {
    proxyHeaders.set('x-cytlex-upstream-referer', requestedReferer);
  }
  if (target.origin === 'https://onfmangas.com') {
    const cookie = mergeCookiePairs(onfCookie, options.onfCookie);
    if (cookie) proxyHeaders.set('x-cytlex-onf-cookie', cookie);
  }

  return { ...options, headers: proxyHeaders };
}

function proxyRefererFor(target, onfReferer = '') {
  const isOnf = target.origin === 'https://onfmangas.com';
  const isCdnlxdImage = target.hostname === 'cdnlxd.xyz' || target.hostname.endsWith('.cdnlxd.xyz');
  const isKomiwaImage = target.hostname === 'komiwa.net' || target.hostname.endsWith('.komiwa.net') || ['s.imgfi.com', 'media.mangavault.lat'].includes(target.hostname);
  const isT34798Image = target.hostname === 't34798ndc.com' || target.hostname.endsWith('.t34798ndc.com');
  const isAchyImage = target.hostname === 'cdn.achymanga.online';
  return isOnf || isCdnlxdImage || isKomiwaImage || isT34798Image || isAchyImage
    ? onfReferer || (isAchyImage ? 'https://achymanga.online/' : '')
    : '';
}

function assertProxyResponse(response, target, url, usedProxy, proxyDeniedTarget) {
  if (response.ok) return response;
  const requestOrigin = usedProxy ? response.headers.get('x-cytlex-error-origin')
    : target.origin !== window.location.origin ? 'source' : 'cytlex';
  const reason = usedProxy ? response.headers.get('x-cytlex-upstream-error') : '';
  const retryAfter = response.headers.get('retry-after');
  const resource = target.pathname.startsWith('/reader_image.php/') ? `${target.origin}${target.pathname}` : url;
  const message = reason === 'dns-not-found' ? `DNS ENOTFOUND: Cytlex no pudo resolver ${target.hostname}.`
    : `HTTP ${response.status} al pedir ${resource}${retryAfter ? ` (Retry-After: ${retryAfter})` : ''}`;
  throw Object.assign(new Error(message), {
    status: response.status,
    requestOrigin: proxyDeniedTarget ? 'cytlex' : requestOrigin,
    reason
  });
}

function batchDescriptor({ url, options }) {
  const target = new URL(url);
  const method = (options.method || 'GET').toUpperCase();
  const requestHeaders = new Headers(options.headers || {});
  const forwarded = proxyRequestOptions(url, { ...options, headers: requestHeaders }).headers;
  const headers = Object.fromEntries([...forwarded].filter(([name]) => batchHeaderNames.has(name)));
  const onfCookie = target.hostname === 'onfmangas.com'
    ? mergeCookiePairs(onfCookieJar, options.onfCookie)
    : '';
  return {
    url: target.href,
    method,
    ...(method === 'POST' ? { body: options.body } : {}),
    referer: proxyRefererFor(target, options.onfReferer),
    headers,
    ...(typeof options.sourceId === 'string' ? { sourceId: options.sourceId } : {}),
    ...(options.onfMangaDetail === true ? { detail: 'onf' } : {}),
    ...(options.olympusDetail === true ? { detail: 'olympus' } : {}),
    ...(options.komiwaPrefetch === true ? { komiwaPrefetch: true } : {}),
    ...(typeof options.komiwaFallbackTitle === 'string' ? { komiwaFallbackTitle: options.komiwaFallbackTitle } : {}),
    ...(options.mangaDexDetail !== undefined ? { detail: 'mangadex', includeManga: options.mangaDexDetail } : {}),
    ...(options.catalogCovers === true ? { catalogCovers: true } : {}),
    ...(Array.isArray(options.catalogCoverUrls) && options.catalogCoverUrls.length
      && ['leercapitulo', 'mangaoni', 'onfmangas', 'zonatmo'].includes(options.sourceId)
      ? { catalogCoverUrls: options.catalogCoverUrls.slice(0, PROXY_CATALOG_IMAGE_MAX) } : {}),
    ...(onfCookie ? { onfCookie } : {})
  };
}

export function beginCatalogSearchBatch(batchId, sourceIds) {
  if (!batchId || !Array.isArray(sourceIds) || !sourceIds.length) return;
  catalogSearchBatches.set(batchId, {
    expected: new Set(sourceIds),
    queued: new Set(),
    finished: new Set(),
    startedAt: Date.now()
  });
}

export function finishCatalogSearchBatchSource(batchId, sourceId) {
  const batch = catalogSearchBatches.get(batchId);
  if (!batch || !batch.expected.has(sourceId)) return;
  batch.finished.add(sourceId);
  if ([...batch.expected].every((id) => batch.queued.has(id) || batch.finished.has(id))
    && !httpGetBatchQueue.some((entry) => entry.searchBatchId === batchId)) {
    catalogSearchBatches.delete(batchId);
  }
}

export function beginCatalogRequest(requestId, sourceId, globalSearch = false, searchBatchId = '') {
  if (!requestId || !sourceId) return;
  const active = catalogRequestSources.get(requestId);
  catalogRequestSources.set(requestId, { ...active, sourceId, globalSearch, searchBatchId, count: (active?.count || 0) + 1 });
}

export function setCatalogRequestCoverUrls(requestId, urls) {
  if (!requestId || !Array.isArray(urls)) return;
  const active = catalogRequestSources.get(requestId);
  catalogRequestSources.set(requestId, {
    ...active,
    coverUrls: [...new Set(urls.filter((url) => typeof url === 'string' && /^https:\/\//i.test(url)))].slice(0, PROXY_CATALOG_IMAGE_MAX)
  });
}

export function clearCatalogRequest(requestId) {
  if (requestId) catalogRequestSources.delete(requestId);
}

export function endCatalogRequest(requestId) {
  if (!requestId) return;
  const active = catalogRequestSources.get(requestId);
  if (active?.count > 1) catalogRequestSources.set(requestId, { ...active, count: active.count - 1 });
  else if (active?.coverUrls?.length) catalogRequestSources.set(requestId, { ...active, count: 0 });
  else catalogRequestSources.delete(requestId);
}

function responseFromBatchResult(result) {
  const status = Number(result?.status);
  if (!Number.isInteger(status) || status < 200 || status > 599) return null;
  const headers = new Headers({ 'x-cytlex-proxy': '1' });
  if (result.url) headers.set('x-cytlex-final-url', result.url);
  if (result.contentType) headers.set('content-type', result.contentType);
  if (result.retryAfter) headers.set('retry-after', result.retryAfter);
  if (result.errorOrigin) headers.set('x-cytlex-error-origin', result.errorOrigin);
  if (result.upstreamError) headers.set('x-cytlex-upstream-error', result.upstreamError);
  if (result.proxyDenied) headers.set('x-cytlex-proxy-denied', '1');
  if (result.onfCookie) headers.set('x-cytlex-onf-cookie', result.onfCookie);
  return new Response([204, 205, 304].includes(status) ? null : result.text || '', { status, headers });
}

function preferDirectRequest(target, method) {
  return (method === 'GET' && target.origin === 'https://fobicho.github.io' && target.pathname.startsWith('/Cytlex/'))
    || (method === 'POST' && target.origin === 'https://graphql.anilist.co' && target.pathname === '/');
}

async function runProxyBatch(entries, regroupOnFailure = true) {
  const resolveEntry = (entry, value) => {
    if (entry.settled) return;
    entry.settled = true;
    entry.resolve(value);
  };
  const rejectEntry = (entry, error) => {
    if (entry.settled) return;
    entry.settled = true;
    entry.reject(error);
  };
  const runIndividually = (pending = entries.filter((entry) => !entry.settled)) => Promise.all(pending.map(async (entry) => {
    try {
      const response = entry.catalog
        ? await fetchMangaDexCatalogRequest(entry.url, entry.options)
        : entry.options?.mangaDexDetail !== undefined
          ? new Response(await (entry.options.mangaDexDetail ? fetchMangaDexDetailDirect(entry.url, entry.options) : fetchMangaDexFeedDirect(entry.url, entry.options)))
        : entry.options?.onfMangaDetail === true
          ? new Response(await fetchOnfMangaDetailDirect(entry.url, entry.options))
        : entry.options?.olympusDetail === true
          ? new Response(await fetchOlympusDetailRequest(entry.url, entry.options))
        : await browserRequest(entry.url, entry.options);
      resolveEntry(entry, entry.catalog ? await parseMangaDexCatalogResponse(response) : response);
    }
    catch (error) { rejectEntry(entry, error); }
  }));

  const catalogEntries = entries.filter((entry) => entry.catalog);

  const catalogImageBatches = new Map();
  const fallbackTasks = new Map();
  const requeuedEntries = new Set();
  const fallbackEntry = (entry) => {
    if (entry.importBatch && !entry.importRetried) {
      entry.importRetried = true;
      requeuedEntries.add(entry);
      queueProxyGet(entry);
      return;
    }
    if (!fallbackTasks.has(entry)) fallbackTasks.set(entry, runIndividually([entry]));
  };
  const finishPending = async () => {
    await Promise.all(fallbackTasks.values());
    const pending = entries.filter((entry) => !entry.settled && !requeuedEntries.has(entry));
    if (regroupOnFailure && pending.length > 1) await runProxyBatch(pending, false);
    else if (pending.length) await runIndividually(pending);
  };
  const releasePendingImages = () => catalogImageBatches.forEach((images) => images.forEach((image) => {
    if (!image.done) { image.done = true; image.resolve(null); }
    setTimeout(() => { if (mangaDexCatalogImages.get(image.imageUrl) === image.promise) mangaDexCatalogImages.delete(image.imageUrl); }, 60000);
  }));
  try {
    const response = await fetch(searchBatchProxyUrl(), {
      method: 'POST',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        streamFormat: 'binary-v1',
        requests: entries.filter((entry) => !entry.catalog).map(batchDescriptor),
        ...(catalogEntries.length ? { catalogs: catalogEntries.map((entry) => ({ url: entry.url })) } : {})
      })
    });
    const streamVersion = response.headers.get('x-cytlex-search-batch');
    if (!response.ok || !['1', '2'].includes(streamVersion) || !response.body) throw new Error('Proxy batch unavailable');
    const processMessage = async (message, binaryBody = null) => {
      if (!message || message.type === 'start') return;
      if (message.type === 'result') {
        const entry = entries.filter((item) => !item.catalog)[message.index];
        if (!entry || entry.settled) return;
        if ((entry.options?.komiwaPrefetch || entry.options?.olympusDetail) && Array.isArray(message.result?.prefetched)) {
          for (const item of message.result.prefetched) {
            if (typeof item?.url !== 'string' || typeof item?.text !== 'string' || item.status !== 200) continue;
            if (item.method === 'POST' && entry.options?.komiwaPrefetch && typeof item.body === 'string') {
              komiwaSearchCache.set(JSON.stringify([item.url, item.body]), { at: Date.now(), text: item.text });
              while (komiwaSearchCache.size > HTTP_GET_CACHE_MAX) komiwaSearchCache.delete(komiwaSearchCache.keys().next().value);
              continue;
            }
            const key = item.detail === 'olympus'
              ? `olympus-detail:${item.url}`
              : JSON.stringify([item.url, '', 'follow', []]);
            httpGetCache.set(key, { at: Date.now(), text: item.text, url: item.url });
          }
          while (httpGetCache.size > HTTP_GET_CACHE_MAX) httpGetCache.delete(httpGetCache.keys().next().value);
        }
        if (message.result?.fallback) { fallbackEntry(entry); return; }
        const proxied = responseFromBatchResult(message.result);
        if (!proxied) { fallbackEntry(entry); return; }
        const images = Array.isArray(message.result?.catalogImages) ? message.result.catalogImages : [];
        if (images.length > PROXY_CATALOG_IMAGE_MAX || images.some((imageUrl) => typeof imageUrl !== 'string')) { fallbackEntry(entry); return; }
        const catalogImageEntries = images.map((imageUrl) => {
          let resolve;
          const promise = new Promise((done) => { resolve = done; });
          const key = catalogImageKey(imageUrl);
          const imageEntry = { imageUrl: key, promise, resolve, done: false };
          mangaDexCatalogImages.set(key, promise);
          return imageEntry;
        });
        if (catalogImageEntries.length) catalogImageBatches.set(`request:${message.index}`, catalogImageEntries);
        const receivedCookie = proxied.headers.get('x-cytlex-onf-cookie') || '';
        if (receivedCookie) onfCookieJar = mergeCookiePairs(onfCookieJar, receivedCookie);
        try {
          resolveEntry(entry, assertProxyResponse(proxied, new URL(entry.url), entry.url,
            proxied.headers.get('x-cytlex-proxy') === '1', proxied.headers.get('x-cytlex-proxy-denied') === '1'));
        } catch (error) { rejectEntry(entry, error); }
        return;
      }
      if (message.type === 'catalog') {
        const catalogIndex = Number(message.index) || 0;
        const entry = catalogEntries[catalogIndex];
        if (!entry || entry.settled) return;
        if (message.upstreamError === 'subrequest-limit') { fallbackEntry(entry); return; }
        const headers = new Headers({ 'x-cytlex-proxy': '1', 'content-type': message.contentType || '' });
        if (message.errorOrigin) headers.set('x-cytlex-error-origin', message.errorOrigin);
        if (message.upstreamError) headers.set('x-cytlex-upstream-error', message.upstreamError);
        const response = new Response(null, { status: Number(message.status) || 502, headers });
        try { assertProxyResponse(response, new URL(entry.url), entry.url, true, false); }
        catch (error) { rejectEntry(entry, error); return; }
        if (typeof message.catalog !== 'string' || !Array.isArray(message.images) || message.images.length > 40) {
          rejectEntry(entry, new Error('Respuesta de catálogo no válida.'));
          return;
        }
        const images = message.images.map((imageUrl) => {
          let resolve;
          const promise = new Promise((done) => { resolve = done; });
          const imageEntry = { imageUrl, promise, resolve, done: false };
          mangaDexCatalogImages.set(imageUrl, promise);
          return imageEntry;
        });
        resolveEntry(entry, message.catalog);
        catalogImageBatches.set(catalogIndex, images);
        return;
      }
      if (message.type === 'catalog-image') {
        const batchKey = Number.isInteger(message.catalogIndex) ? Number(message.catalogIndex) : `request:${message.requestIndex}`;
        const images = catalogImageBatches.get(batchKey);
        const image = images?.[message.index];
        if (!image || image.done) return;
        image.done = true;
        try {
          const bytes = binaryBody || Uint8Array.from(atob(message.body || ''), (character) => character.charCodeAt(0));
          image.resolve(message.status === 200 && bytes.length > 0 && bytes.length <= PROXY_IMAGE_ITEM_MAX_BYTES
            ? new Blob([bytes], { type: message.contentType || '' }) : null);
        } catch { image.resolve(null); }
        return;
      }
    };
    if (streamVersion === '2') {
      const read = createStreamReader(response.body, 'La respuesta de búsqueda está incompleta.');
      const decoder = new TextDecoder();
      while (true) {
        const prefix = await read(4, true);
        if (!prefix) break;
        const size = new DataView(prefix.buffer).getUint32(0);
        if (!size || size > 64 * 1024 * 1024) throw new Error('Metadatos de búsqueda no válidos.');
        const message = JSON.parse(decoder.decode(await read(size)));
        let bytes = null;
        if (message.type === 'catalog-image') {
          if (!Number.isInteger(message.length) || message.length < 0 || message.length > PROXY_IMAGE_ITEM_MAX_BYTES) throw new Error('Portada no válida.');
          bytes = await read(message.length);
        }
        await processMessage(message, bytes);
      }
    } else {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pendingText = '';
      while (true) {
        const { value, done: streamDone } = await reader.read();
        pendingText += decoder.decode(value || new Uint8Array(), { stream: !streamDone });
        let newline;
        while ((newline = pendingText.indexOf('\n')) !== -1) {
          const line = pendingText.slice(0, newline);
          pendingText = pendingText.slice(newline + 1);
          if (line) await processMessage(JSON.parse(line));
        }
        if (streamDone) break;
      }
      if (pendingText.trim()) await processMessage(JSON.parse(pendingText));
    }
  } catch {
    // Retry only entries that did not receive a result.
  } finally {
    releasePendingImages();
  }
  await finishPending();
}

function flushProxyGetQueue() {
  httpGetBatchTimer = null;
  if (!httpGetBatchQueue.length) return;
  const oldestWait = Date.now() - (httpGetBatchQueue[0]?.queuedAt || Date.now());
  const queuedSearchBatchIds = new Set(httpGetBatchQueue.map((entry) => entry.searchBatchId).filter(Boolean));
  const waitingForSearchBatch = [...queuedSearchBatchIds].some((batchId) => {
    const batch = catalogSearchBatches.get(batchId);
    return batch && Date.now() - batch.startedAt < 1000 && [...batch.expected].some((id) => !batch.queued.has(id) && !batch.finished.has(id));
  });
  if (waitingForSearchBatch && oldestWait < 1000) {
    httpGetBatchTimer = setTimeout(flushProxyGetQueue, HTTP_GET_BATCH_WINDOW_MS);
    return;
  }
  const catalogCoverRequests = httpGetBatchQueue.filter((item) => item.options?.catalogCovers === true);
  const readySearchBatch = [...queuedSearchBatchIds].some((batchId) => catalogSearchBatches.has(batchId));
  const candidates = oldestWait >= 1000 || readySearchBatch || !catalogCoverRequests.length ? httpGetBatchQueue : catalogCoverRequests;
  let batchSize = 0;
  let nestedDetailCount = 0;
  while (batchSize < Math.min(candidates.length, HTTP_GET_BATCH_MAX)) {
    const nextIsMangaDex = candidates[batchSize].options?.mangaDexDetail === true;
    const nextIsOlympus = candidates[batchSize].options?.olympusDetail === true;
    if (batchSize + 1 + nestedDetailCount + Number(nextIsMangaDex) + Number(nextIsOlympus) > HTTP_GET_BATCH_MAX) break;
    nestedDetailCount += Number(nextIsMangaDex) + Number(nextIsOlympus);
    batchSize += 1;
  }
  const entries = candidates.slice(0, batchSize);
  if (entries.some((entry) => entry.importBatch) && activeImportProxyBatches > 0
    && batchSize + nestedDetailCount < HTTP_GET_BATCH_MAX && batchSize === candidates.length) {
    return;
  }
  if (catalogCoverRequests.length) {
    const selected = new Set(entries);
    for (let index = httpGetBatchQueue.length - 1; index >= 0; index -= 1) {
      if (selected.has(httpGetBatchQueue[index])) httpGetBatchQueue.splice(index, 1);
    }
  } else {
    httpGetBatchQueue.splice(0, batchSize);
  }
  for (const batchId of queuedSearchBatchIds) {
    if (!httpGetBatchQueue.some((entry) => entry.searchBatchId === batchId)) catalogSearchBatches.delete(batchId);
  }
  const isImportBatch = entries.some((entry) => entry.importBatch);
  if (isImportBatch) activeImportProxyBatches += 1;
  void runProxyBatch(entries).finally(() => {
    if (isImportBatch) activeImportProxyBatches -= 1;
    if (httpGetBatchQueue.length && !httpGetBatchTimer) {
      httpGetBatchTimer = setTimeout(flushProxyGetQueue, 0);
    }
  });
  if (httpGetBatchQueue.length) {
    const delay = httpGetBatchQueue.length >= HTTP_GET_BATCH_MAX ? 0 : (importBatchUsers ? HTTP_IMPORT_BATCH_WINDOW_MS : HTTP_GET_BATCH_WINDOW_MS);
    httpGetBatchTimer = setTimeout(flushProxyGetQueue, delay);
  }
}

function queueProxyGet(entry) {
  entry.queuedAt = Date.now();
  entry.importBatch = importBatchUsers > 0;
  const catalogRequest = entry.requestId && catalogRequestSources.get(entry.requestId);
  if (catalogRequest?.searchBatchId) {
    const batch = catalogSearchBatches.get(catalogRequest.searchBatchId);
    if (batch) {
      entry.searchBatchId = catalogRequest.searchBatchId;
      batch.queued.add(catalogRequest.sourceId);
    }
  }
  httpGetBatchQueue.push(entry);
  if (entry.catalog && entry.requestId) {
    const request = catalogRequestSources.get(entry.requestId);
    if (request) catalogRequestSources.set(entry.requestId, { ...request, queued: true });
  }
  if (httpGetBatchQueue.length >= HTTP_GET_BATCH_MAX) {
    clearTimeout(httpGetBatchTimer);
    httpGetBatchTimer = setTimeout(flushProxyGetQueue, 0);
  } else {
    const hasCatalogRequest = httpGetBatchQueue.some((item) => item.catalog || item.options?.catalogCovers === true);
    const delay = Math.max(importBatchUsers ? HTTP_IMPORT_BATCH_WINDOW_MS : HTTP_GET_BATCH_WINDOW_MS, hasCatalogRequest ? HTTP_CATALOG_BATCH_WINDOW_MS : 0);
    if (entry.importBatch) {
      clearTimeout(httpGetBatchTimer);
      httpGetBatchTimer = setTimeout(flushProxyGetQueue, delay);
    } else if (!httpGetBatchTimer) {
      httpGetBatchTimer = setTimeout(flushProxyGetQueue, delay);
    }
  }
}


export function setKomiwaImportHints(mangas) {
  const previous = komiwaImportHints;
  komiwaImportHints = new Map();
  for (const manga of mangas || []) {
    try {
      const url = new URL(manga.url);
      if (url.hostname !== 'www.komiwa.net' && url.hostname !== 'komiwa.net') continue;
      const slug = decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) || '');
      const title = String(manga.title || '').trim();
      if (slug && title) komiwaImportHints.set(slug.replace(/-/g, ' ').toLowerCase(), title);
    } catch {}
  }
  return () => { komiwaImportHints = previous; };
}

function scheduleProxyRequest(url, options, requestId) {
  const target = new URL(url);
  const configuredProxy = import.meta.env.VITE_CYTLEX_PROXY_URL;
  const proxyEndpoint = new URL(configuredProxy || '/api/proxy', window.location.href);
  const method = (options.method || 'GET').toUpperCase();
  if (preferDirectRequest(target, method)) {
    return browserRequest(url, options);
  }
  const supportedOptions = new Set(['headers', 'onfReferer', 'onfCookie', 'method', 'body', 'sourceId', 'search', 'catalogCovers', 'catalogCoverUrls', 'olympusDetail', 'komiwaPrefetch', 'komiwaFallbackTitle']);
  if (target.origin === window.location.origin || proxyEndpoint.origin !== window.location.origin || !['GET', 'POST'].includes(method) || options.signal
    || (method === 'POST' && typeof options.body !== 'string')
    || Object.keys(options).some((key) => !supportedOptions.has(key))
    || target.hostname.endsWith('.onfmangas.com')) {
    return browserRequest(url, options);
  }

  return new Promise((resolve, reject) => {
    queueProxyGet({ url, options, requestId, resolve, reject });
  });
}

function searchBatchProxyUrl() {
  const configuredProxy = import.meta.env.VITE_CYTLEX_PROXY_URL;
  const endpoint = new URL(configuredProxy || '/api/proxy', window.location.href);
  endpoint.searchParams.delete('url');
  endpoint.searchParams.delete('referer');
  endpoint.searchParams.set('batch', 'search');
  return endpoint.href;
}

function batchImageProxyUrl() {
  const configuredProxy = import.meta.env.VITE_CYTLEX_PROXY_URL;
  const endpoint = new URL(configuredProxy || '/api/proxy', window.location.href);
  endpoint.searchParams.delete('url');
  endpoint.searchParams.delete('referer');
  endpoint.searchParams.set('batch', 'images');
  return endpoint.href;
}

function imageBatchEligible(url, referer, onfCookie, allowOnf = false) {
  try {
    const target = new URL(url);
    const proxyEndpoint = new URL(import.meta.env.VITE_CYTLEX_PROXY_URL || '/api/proxy', window.location.href);
    return proxyEndpoint.origin === window.location.origin
      && target.origin !== window.location.origin
      && (allowOnf || (target.origin !== 'https://onfmangas.com' && !target.hostname.endsWith('.onfmangas.com')))
      && (allowOnf || !onfCookie)
      && browserImageUrl(url, referer) !== url;
  } catch {
    return false;
  }
}

function proxyImageReferer(url, referer) {
  const proxiedUrl = new URL(browserImageUrl(url, referer), window.location.href);
  return proxiedUrl.searchParams.get('referer') || proxyRefererFor(new URL(url), referer);
}

function abortError(signal) {
  if (signal?.reason) return signal.reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

function createStreamReader(body, incompleteMessage) {
  const reader = body.getReader();
  const chunks = [];
  let head = 0;
  let offset = 0;
  let available = 0;
  return async (size, allowEnd = false) => {
    while (available < size) {
      const { value, done } = await reader.read();
      if (done) {
        if (allowEnd && available === 0) return null;
        throw new Error(incompleteMessage);
      }
      if (value?.length) { chunks.push(value); available += value.length; }
    }
    const result = new Uint8Array(size);
    let written = 0;
    while (written < size) {
      const chunk = chunks[head];
      const count = Math.min(size - written, chunk.length - offset);
      result.set(chunk.subarray(offset, offset + count), written);
      written += count;
      offset += count;
      available -= count;
      if (offset === chunk.length) { chunks[head++] = null; offset = 0; }
    }
    if (head === chunks.length) { chunks.length = 0; head = 0; }
    return result;
  };
}

function createMangaPlusSessionToken() {
  const random = new Uint8Array(8);
  globalThis.crypto?.getRandomValues?.(random);
  const timestamp = BigInt(Date.now()) * 10000n + 0x01b21dd213814000n;
  const timeLow = Number(timestamp & 0xffffffffn).toString(16).padStart(8, '0');
  const timeMid = Number((timestamp >> 32n) & 0xffffn).toString(16).padStart(4, '0');
  const timeHigh = (Number((timestamp >> 48n) & 0x0fffn) | 0x1000).toString(16).padStart(4, '0');
  const clockSequence = (((random[0] << 8) | random[1]) & 0x3fff) | 0x8000;
  random[2] |= 1;
  const node = Array.from(random.slice(2, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${timeLow}-${timeMid}-${timeHigh}-${clockSequence.toString(16).padStart(4, '0')}-${node}`;
}

function settleProxyImageEntry(entry, method, value) {
  if (entry.settled) return;
  entry.settled = true;
  entry.signal?.removeEventListener('abort', entry.abortListener);
  entry[method](value);
}

function responseFromImageBatchResult(result, payload, dataStart) {
  const status = Number(result?.status);
  const offset = Number(result?.offset);
  const length = Number(result?.length);
  if (!Number.isInteger(status) || status < 200 || status > 599
    || !Number.isSafeInteger(offset) || offset < 0
    || !Number.isSafeInteger(length) || length < 0
    || dataStart + offset + length > payload.size) return null;

  const headers = new Headers({ 'x-cytlex-proxy': '1' });
  if (result.url) headers.set('x-cytlex-final-url', result.url);
  if (result.contentType) headers.set('content-type', result.contentType);
  if (result.retryAfter) headers.set('retry-after', result.retryAfter);
  if (result.errorOrigin) headers.set('x-cytlex-error-origin', result.errorOrigin);
  if (result.upstreamError) headers.set('x-cytlex-upstream-error', result.upstreamError);
  if (result.proxyDenied) headers.set('x-cytlex-proxy-denied', '1');
  if (result.onfCookie) headers.set('x-cytlex-onf-cookie', result.onfCookie.slice(0, 4096));
  const body = [204, 205, 304].includes(status)
    ? null
    : payload.slice(dataStart + offset, dataStart + offset + length, result.contentType || '');
  return new Response(body, { status, headers });
}

export async function fetchImageBlobBatch(entries, signal, onResult, maxRequests = PROXY_CHAPTER_IMAGE_BATCH_MAX) {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > maxRequests) {
    throw new Error(`El lote supera el límite de ${maxRequests} imágenes.`);
  }

  const images = entries.map(({ url, referer = '', cookie = '' }) => {
    const requestCookie = mergeCookiePairs(onfCookieJar, cookie);
    if (!imageBatchEligible(url, referer, requestCookie, true)) throw new Error('La imagen no puede incluirse en el lote del capítulo.');
    return {
      url: new URL(url).href,
      referer: proxyImageReferer(url, referer),
      onfCookie: requestCookie
    };
  });
  const response = await fetch(batchImageProxyUrl(), {
    method: 'POST',
    credentials: 'omit',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ images, stream: true })
  });
  if (!response.ok || response.headers.get('x-cytlex-image-batch') !== 'stream' || !response.body) {
    throw Object.assign(new Error('No se pudo cargar el lote de imágenes del capítulo.'), { status: response.status });
  }

  const readBytes = createStreamReader(response.body, 'La respuesta del lote de imágenes está incompleta.');
  const seen = new Set();
  const processing = new Set();
  let processingError;
  try {
  for (let count = 0; count < entries.length; count++) {
    if (processing.size >= 4) await Promise.race(processing);
    if (processingError) throw processingError;
    const prefix = await readBytes(4);
    const metadataLength = new DataView(prefix.buffer).getUint32(0);
    if (!metadataLength || metadataLength > 512_000) throw new Error('Metadatos de imagen no válidos.');
    const metadata = JSON.parse(new TextDecoder().decode(await readBytes(metadataLength)));
    const { index, length } = metadata;
    if (!Number.isInteger(index) || index < 0 || index >= entries.length || seen.has(index)
      || !Number.isInteger(length) || length < 0 || length > PROXY_IMAGE_ITEM_MAX_BYTES) throw new Error('Respuesta de imagen no válida.');
    seen.add(index);
    const bytes = await readBytes(length);
    const entry = entries[index];
    const target = new URL(entry.url);
    const proxied = responseFromImageBatchResult({ ...metadata, offset: 0 }, new Blob([bytes]), 0);
    if (!proxied) throw new Error('Respuesta de imagen no válida.');
    const denied = proxied.headers.get('x-cytlex-proxy-denied') === '1';
    const receivedCookie = proxied.headers.get('x-cytlex-onf-cookie') || '';
    if (receivedCookie) onfCookieJar = mergeCookiePairs(onfCookieJar, receivedCookie);
    const task = (async () => {
      let result;
      try {
        const checked = assertProxyResponse(proxied, target, entry.url, true, denied);
        const blob = await readImageBlob(checked);
        if (!blob) throw new Error('La fuente no devolvió una imagen válida.');
        result = { blob, error: null };
      } catch (error) { result = { blob: null, error }; }
      await onResult(result, index);
    })().catch((error) => { processingError ||= error; }).finally(() => processing.delete(task));
    processing.add(task);
  }
  } finally {
    await Promise.all(processing);
  }
  if (processingError) throw processingError;
}

export async function fetchSearchCoverBlobBatch(entries, signal, onResult, forceProxyUrls = null) {
  const catalogImages = [];
  const remoteImages = [];
  entries.forEach((entry, index) => {
    const catalogImage = forceProxyUrls?.has(entry.url)
      ? null
      : mangaDexCatalogImages.get(catalogImageKey(entry.url));
    if (catalogImage) catalogImages.push({ promise: catalogImage, index });
    else remoteImages.push({ ...entry, index });
  });

  const catalogTasks = catalogImages.map(async ({ promise, index }) => {
    try {
      const blob = await promise;
      const validBlob = blob ? await readImageBlob(new Response(blob)) : null;
      await onResult(validBlob ? { blob: validBlob, error: null } : { blob: null, error: new Error('No se pudo cargar la portada.') }, index);
    } catch (error) {
      await onResult({ blob: null, error }, index);
    }
  });
  const remoteTask = remoteImages.length
    ? fetchImageBlobBatch(remoteImages, signal, (result, index) => onResult(result, remoteImages[index].index))
    : Promise.resolve();
  await Promise.all([remoteTask, ...catalogTasks]);
}

async function fetchCombinedChapter(url, signal, chapterType, referer = url) {
  const endpoint = new URL(proxyUrl(url, url));
  endpoint.searchParams.set('chapter', chapterType);
  const headers = new Headers();
  if (chapterType === 'onf' && onfCookieJar) headers.set('x-cytlex-onf-cookie', onfCookieJar);
  if (chapterType === 'mangaplus') headers.set('session-token', createMangaPlusSessionToken());
  const response = await fetch(endpoint, { signal, headers, credentials: 'omit' });
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/vnd.cytlex.chapter-stream')) {
    const sourceName = { mangaplus: 'MANGA Plus', onf: 'ONF', inmanga: 'InManga', mangaoni: 'MangaOni', komiwa: 'Komiwa', zonatmo: 'ZonaTMO', olympus: 'Olympus' }[chapterType] || chapterType;
    throw Object.assign(new Error(`No se pudo usar la carga combinada de ${sourceName}.`), {
      status: response.status,
      requestOrigin: response.headers.get('x-cytlex-error-origin') || undefined,
      reason: response.headers.get('x-cytlex-upstream-error') || undefined
    });
  }
  const read = createStreamReader(response.body, 'La respuesta del capítulo está incompleta.');
  const metadata = async () => {
    const prefix = await read(4); const size = new DataView(prefix.buffer).getUint32(0);
    if (!size || size > (chapterType === 'achymanga' ? 3 * 1024 * 1024 : 512_000)) throw new Error('Metadatos del capítulo no válidos.');
    return JSON.parse(new TextDecoder().decode(await read(size)));
  };
  const chapter = await metadata();
  if (!Array.isArray(chapter.pages) || !chapter.pages.length || chapter.pages.length > 1000) throw new Error('Lista de páginas no válida.');
  if (chapter.imageCookie) onfCookieJar = mergeCookiePairs(onfCookieJar, chapter.imageCookie);
  const combinedImageFallback = ['olympus', 'anzmanga'].includes(chapterType)
    ? PROXY_CHAPTER_IMAGE_BATCH_MAX - 1
    : PROXY_CHAPTER_IMAGE_BATCH_MAX;
  const combinedImageLimit = Number.isInteger(chapter.combinedImageCount)
    && chapter.combinedImageCount >= 0
    && chapter.combinedImageCount <= chapter.pages.length
    ? chapter.combinedImageCount
    : combinedImageFallback;
  const entries = chapter.pages.slice(0, combinedImageLimit).map(() => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve, done: false };
  });
  void (async () => {
    try {
      for (let i = 0; i < entries.length; i++) {
        const item = await metadata();
        if (!Number.isInteger(item.index) || !entries[item.index] || entries[item.index].done
          || !Number.isInteger(item.length) || item.length < 0 || item.length > PROXY_IMAGE_ITEM_MAX_BYTES) throw new Error('Panel no válido.');
        const bytes = await read(item.length);
        const entry = entries[item.index]; entry.done = true;
        entry.resolve(item.status === 200 && item.length ? new Blob([bytes], { type: item.contentType }) : null);
      }
    } catch {} finally { entries.forEach((entry) => { if (!entry.done) entry.resolve(null); }); }
  })();
  return {
    ...chapter,
    label: chapter.label || '',
    mangaUrl: chapter.mangaUrl || '',
    imageReferer: chapter.imageReferer || referer,
    combinedImages: entries.map((entry) => entry.promise),
    options: chapter.options || [],
    prev: chapter.prev || null,
    next: chapter.next || null
  };
}

export function fetchAchyChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'achymanga', url);
}

export function fetchOlympusChapter(url, signal) {
  const chapterPage = new URL(url);
  const [, slug, id] = chapterPage.pathname.split('/').filter(Boolean);
  const number = chapterPage.searchParams.get('number') || '';
  if (chapterPage.origin !== 'https://olympusxyz.com' || !slug || !id || !/^-?\d+(?:\.\d+)?$/.test(number)) {
    throw new Error('Olympus no incluyó el número de capítulo.');
  }
  const target = `https://olympusxyz.com/api/capitulo/${slug}/${number}`;
  return fetchCombinedChapter(target, signal, 'olympus', 'https://olympusxyz.com/');
}

export function fetchOnfChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'onf', url);
}

export function fetchZonaTmoChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'zonatmo', 'https://zonatmo.org/');
}

export function fetchInmangaChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'inmanga', 'https://inmanga.com/');
}

export function fetchMangaOniChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'mangaoni', url);
}

export function fetchKomiwaChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'komiwa', url);
}

export function fetchMangaDexChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'mangadex', 'https://mangadex.org/');
}

export function fetchLeerCapituloChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'leercapitulo', url);
}

export function fetchAnzMangaChapter(url, signal) {
  return fetchCombinedChapter(url, signal, 'anzmanga', url);
}

export function fetchMangaPlusChapter(url, signal, sourceId = 'mangaplus') {
  const match = new URL(url).pathname.match(/\/viewer\/(\d+)\/(\d+)/);
  if (!match) throw new Error('No se pudo identificar el capÃ­tulo de MANGA Plus.');
  const [, , chapterId] = match;
  const language = sourceId === 'mangaplus-en' ? 'eng' : 'spa';
  const target = `https://jumpg-webapi.tokyo-cdn.com/api/manga_viewer_v3?chapter_id=${encodeURIComponent(chapterId)}&split=no&img_quality=low&clang=${language}`;
  return fetchCombinedChapter(target, signal, 'mangaplus', 'https://mangaplus.shueisha.co.jp/');
}

export async function fetchMangaLectChapter(url, signal) {
  const endpoint = new URL(proxyUrl(url, url));
  endpoint.searchParams.set('chapter', 'mangalect');
  const response = await fetch(endpoint, { signal, credentials: 'omit' });
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/vnd.cytlex.chapter-stream')) {
    throw new Error('No se pudo usar la carga combinada de MangaLect.');
  }
  const read = createStreamReader(response.body, 'La respuesta del capítulo está incompleta.');
  const metadata = async () => {
    const prefix = await read(4);
    const size = new DataView(prefix.buffer).getUint32(0);
    if (!size || size > 3 * 1024 * 1024) throw new Error('Metadatos del capítulo no válidos.');
    return JSON.parse(new TextDecoder().decode(await read(size)));
  };
  const first = await metadata();
  if (typeof first.html !== 'string' || !Array.isArray(first.pages) || !first.pages.length || first.pages.length > 1000) {
    throw new Error('Lista de páginas de MangaLect no válida.');
  }
  const doc = new DOMParser().parseFromString(first.html, 'text/html');
  const slug = (new URL(url).pathname.match(/\/lectura\/([^/]+)\//) || [])[1] || '';
  const href = (selector) => {
    const value = doc.querySelector(selector)?.getAttribute('href') || '';
    try { return value ? new URL(value, url).href : ''; } catch { return ''; }
  };
  const entries = first.pages.slice(0, PROXY_CHAPTER_IMAGE_BATCH_MAX).map(() => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve, done: false };
  });
  void (async () => {
    try {
      for (let i = 0; i < entries.length; i++) {
        const item = await metadata();
        if (!Number.isInteger(item.index) || !entries[item.index] || entries[item.index].done
          || !Number.isInteger(item.length) || item.length < 0 || item.length > PROXY_IMAGE_ITEM_MAX_BYTES) throw new Error('Panel de MangaLect no válido.');
        const bytes = await read(item.length);
        const entry = entries[item.index];
        entry.done = true;
        entry.resolve(item.status === 200 && item.length ? new Blob([bytes], { type: item.contentType }) : null);
      }
    } catch {} finally { entries.forEach((entry) => { if (!entry.done) entry.resolve(null); }); }
  })();
  const previous = href('a.prev-button');
  const next = href('a.next-button');
  return {
    label: doc.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    mangaUrl: slug ? new URL(`/info/${slug}/`, url).href : '',
    pages: first.pages,
    combinedImages: entries.map((entry) => entry.promise),
    options: [],
    prev: previous ? { title: 'Anterior', url: previous } : null,
    next: next ? { title: 'Siguiente', url: next } : null
  };
}

async function runProxyImageBatch(entries) {
  const fallbackIndividually = async () => Promise.all(entries.map(async (entry) => {
    if (entry.cancelled || entry.settled) return;
    try { settleProxyImageEntry(entry, 'resolve', await browserRequest(entry.url, entry.options)); }
    catch (error) { settleProxyImageEntry(entry, 'reject', error); }
  }));

  const controller = new AbortController();
  const batchState = { controller, entries };
  entries.forEach((entry) => { entry.dispatched = true; entry.batchState = batchState; });
  try {
    await fetchImageBlobBatch(entries, controller.signal, async ({ blob, error }, index) => {
      const entry = entries[index];
      if (entry.cancelled || entry.settled) return;
      if (error) {
        if (error.status && error.status !== 413) {
          settleProxyImageEntry(entry, 'reject', error);
          return;
        }
        try { settleProxyImageEntry(entry, 'resolve', await browserRequest(entry.url, entry.options)); }
        catch (error) { settleProxyImageEntry(entry, 'reject', error); }
        return;
      }
      settleProxyImageEntry(entry, 'resolve', new Response(blob, { status: 200, headers: { 'content-type': blob.type } }));
    });
  } catch {
    await fallbackIndividually();
  }
}

function flushProxyImageQueue() {
  proxyImageBatchTimer = null;
  const entries = proxyImageBatchQueue.splice(0, PROXY_IMAGE_BATCH_MAX).filter((entry) => !entry.cancelled && !entry.settled);
  if (entries.length) void runProxyImageBatch(entries);
  if (proxyImageBatchQueue.length) proxyImageBatchTimer = setTimeout(flushProxyImageQueue, PROXY_IMAGE_BATCH_WINDOW_MS);
}

function scheduleProxyImageRequest(url, signal, referer, onfCookie) {
  if (!imageBatchEligible(url, referer, onfCookie)) return browserRequest(url, { signal, onfReferer: referer, onfCookie });
  return new Promise((resolve, reject) => {
    const entry = { url, signal, referer, options: { signal, onfReferer: referer, onfCookie }, resolve, reject, settled: false, dispatched: false, cancelled: false };
    entry.abortListener = () => {
      entry.cancelled = true;
      if (!entry.dispatched) {
        const index = proxyImageBatchQueue.indexOf(entry);
        if (index !== -1) proxyImageBatchQueue.splice(index, 1);
      }
      settleProxyImageEntry(entry, 'reject', abortError(signal));
      if (entry.batchState?.entries.every((batchEntry) => batchEntry.cancelled || batchEntry.settled)) {
        entry.batchState.controller.abort();
      }
    };
    if (signal?.aborted) {
      entry.abortListener();
      return;
    }
    signal?.addEventListener('abort', entry.abortListener, { once: true });
    proxyImageBatchQueue.push(entry);
    if (proxyImageBatchQueue.length >= PROXY_IMAGE_BATCH_MAX) {
      clearTimeout(proxyImageBatchTimer);
      proxyImageBatchTimer = setTimeout(flushProxyImageQueue, 0);
    } else if (!proxyImageBatchTimer) {
      proxyImageBatchTimer = setTimeout(flushProxyImageQueue, PROXY_IMAGE_BATCH_WINDOW_MS);
    }
  });
}

function requestImage(url, signal, referer = '', onfCookie = '') {
  const catalogImage = mangaDexCatalogImages.get(catalogImageKey(url));
  if (catalogImage) return catalogImage.then((blob) => {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!blob) throw new Error('No se pudo cargar la portada de MangaDex.');
    return new Response(blob, { status: 200, headers: { 'content-type': blob.type } });
  });
  const imageReferer = referer || new URL(browserImageUrl(url), window.location.href).searchParams.get('referer') || '';
  return scheduleProxyImageRequest(url, signal, imageReferer, onfCookie);
}

export function getCatalogImageBlob(url) {
  return mangaDexCatalogImages.get(catalogImageKey(url)) || null;
}

async function fetchMangaDexCatalogRequest(url, options) {
  const endpoint = new URL(proxyUrl(url), window.location.href);
  endpoint.searchParams.set('catalog', 'mangadex');
  const response = await fetch(endpoint.href, proxyRequestOptions(url, { credentials: 'omit', ...options }));
  assertProxyResponse(response, new URL(url), url, true, false);
  return response;
}

async function fetchAchyCatalogRequest(url, options) {
  const endpoint = new URL(proxyUrl(url), window.location.href);
  endpoint.searchParams.set('catalog', 'achymanga');
  const response = await fetch(endpoint.href, proxyRequestOptions(url, { credentials: 'omit', ...options }));
  assertProxyResponse(response, new URL(url), url, true, false);
  return response;
}

async function fetchOlympusDetailRequest(url, options) {
  const endpoint = new URL(proxyUrl(url), window.location.href);
  endpoint.searchParams.set('detail', 'olympus');
  const response = await fetch(endpoint.href, proxyRequestOptions(url, { credentials: 'omit', ...options }));
  assertProxyResponse(response, new URL(url), url, true, false);
  return response.text();
}

async function fetchOnfMangaDetailDirect(url, options) {
  const endpoint = new URL(proxyUrl(url), window.location.href);
  endpoint.searchParams.set('detail', 'onf');
  const response = await fetch(endpoint.href, proxyRequestOptions(url, { credentials: 'omit', ...options }));
  assertProxyResponse(response, new URL(url), url, true, false);
  const payload = await response.json();
  if (typeof payload.html !== 'string') throw new Error('Respuesta de detalle de ONF no válida.');
  if (payload.cover?.url && payload.cover?.base64 && payload.cover?.contentType) {
    try {
      const bytes = Uint8Array.from(atob(payload.cover.base64), (character) => character.charCodeAt(0));
      if (bytes.length <= PROXY_IMAGE_ITEM_MAX_BYTES) {
        const promise = Promise.resolve(new Blob([bytes], { type: payload.cover.contentType }));
        const key = catalogImageKey(payload.cover.url);
        mangaDexCatalogImages.set(key, promise);
        setTimeout(() => { if (mangaDexCatalogImages.get(key) === promise) mangaDexCatalogImages.delete(key); }, 60000);
      }
    } catch {}
  }
  return payload.html;
}

function fetchOnfDetailRequest(url, options) {
  return new Promise((resolve, reject) => {
    queueProxyGet({ url, options, resolve, reject });
  });
}

async function fetchMangaDexFeedRequest(url, options) {
  return fetchMangaDexDetailBatchRequest(url, options, false);
}

async function fetchMangaDexDetailDirect(url, options) {
  const endpoint = new URL(proxyUrl(url), window.location.href);
  endpoint.searchParams.set('detail', 'mangadex-detail');
  const response = await fetch(endpoint.href, proxyRequestOptions(url, { credentials: 'omit', ...options }));
  assertProxyResponse(response, new URL(url), url, true, false);
  return response.text();
}

async function fetchMangaDexFeedDirect(url, options) {
  const endpoint = new URL(proxyUrl(url), window.location.href);
  endpoint.searchParams.set('detail', 'mangadex-feed');
  const response = await fetch(endpoint.href, proxyRequestOptions(url, { credentials: 'omit', ...options }));
  assertProxyResponse(response, new URL(url), url, true, false);
  return response.text();
}

function fetchMangaDexDetailBatchRequest(url, options, includeManga = true) {
  return new Promise((resolve, reject) => {
    queueProxyGet({ url, options: { ...options, mangaDexDetail: includeManga }, resolve, reject });
  }).then((response) => response.text());
}

function fetchMangaDexDetailRequest(url, options) {
  return fetchMangaDexDetailBatchRequest(url, options, true);
}

function mangaDexCatalogRequest(url, options, requestId) {
  return new Promise((resolve, reject) => {
    queueProxyGet({ url, options, requestId, resolve, reject, catalog: true });
  });
}

async function parseMangaDexCatalogResponse(response) {
  if (!response.body || !response.headers.get('content-type')?.includes('application/vnd.cytlex.catalog-stream')) throw new Error('Respuesta de catálogo no válida.');
  const read = createStreamReader(response.body, 'Respuesta de catálogo incompleta.');
  const metadata = async () => {
    const prefix = await read(4);
    const size = new DataView(prefix.buffer).getUint32(0);
    if (!size || size > 3 * 1024 * 1024) throw new Error('Metadatos de catálogo no válidos.');
    return JSON.parse(new TextDecoder().decode(await read(size)));
  };
  const first = await metadata();
  if (typeof first.catalog !== 'string' || !Array.isArray(first.images) || first.images.length > 40) throw new Error('Catálogo no válido.');
  const entries = first.images.map((imageUrl) => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    mangaDexCatalogImages.set(imageUrl, promise);
    return { imageUrl, promise, resolve, done: false };
  });
  void (async () => {
    try {
      for (let i = 0; i < entries.length; i++) {
        const result = await metadata();
        if (!Number.isInteger(result.index) || !entries[result.index] || entries[result.index].done
          || !Number.isInteger(result.length) || result.length < 0 || result.length > PROXY_IMAGE_ITEM_MAX_BYTES) throw new Error('Portada no válida.');
        const bytes = await read(result.length);
        const entry = entries[result.index]; entry.done = true;
        entry.resolve(result.status === 200 && result.length ? new Blob([bytes], { type: result.contentType }) : null);
      }
    } catch {} finally {
      entries.forEach((entry) => {
        if (!entry.done) entry.resolve(null);
        setTimeout(() => { if (mangaDexCatalogImages.get(entry.imageUrl) === entry.promise) mangaDexCatalogImages.delete(entry.imageUrl); }, 60000);
      });
    }
  })();
  return first.catalog;
}

async function parseAchyCatalogResponse(response) {
  if (!response.body || !response.headers.get('content-type')?.includes('application/vnd.cytlex.catalog-stream')) throw new Error('Respuesta de catálogo de AchyManga no válida.');
  const read = createStreamReader(response.body, 'Respuesta de catálogo de AchyManga incompleta.');
  const metadata = async () => {
    const prefix = await read(4);
    const size = new DataView(prefix.buffer).getUint32(0);
    if (!size || size > ACHY_CATALOG_METADATA_MAX_BYTES) throw new Error('Metadatos de catálogo no válidos.');
    return JSON.parse(new TextDecoder().decode(await read(size)));
  };
  const first = await metadata();
  if (typeof first.catalog !== 'string' || !Array.isArray(first.images) || first.images.length > ACHY_CATALOG_MAX_IMAGES) throw new Error('Catálogo no válido.');
  const entries = first.images.map((imageUrl) => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    mangaDexCatalogImages.set(catalogImageKey(imageUrl), promise);
    return { imageUrl, promise, resolve, done: false };
  });
  void (async () => {
    try {
      for (let i = 0; i < entries.length; i++) {
        const result = await metadata();
        if (!Number.isInteger(result.index) || !entries[result.index] || entries[result.index].done
          || !Number.isInteger(result.length) || result.length < 0 || result.length > PROXY_IMAGE_ITEM_MAX_BYTES) throw new Error('Portada no válida.');
        const bytes = await read(result.length);
        const entry = entries[result.index]; entry.done = true;
        entry.resolve(result.status === 200 && result.length ? new Blob([bytes], { type: result.contentType }) : null);
      }
    } catch {} finally {
      entries.forEach((entry) => {
        if (!entry.done) entry.resolve(null);
        setTimeout(() => { if (mangaDexCatalogImages.get(catalogImageKey(entry.imageUrl)) === entry.promise) mangaDexCatalogImages.delete(catalogImageKey(entry.imageUrl)); }, 60000);
      });
    }
  })();
  return first.catalog;
}

async function browserRequest(url, options = {}) {
  const target = new URL(url);
  const { onfCookie = '', onfReferer = '', ...fetchOptions } = options;
  const requestHeaders = new Headers(fetchOptions.headers || {});
  const isOnf = target.origin === 'https://onfmangas.com';
  const proxyReferer = proxyRefererFor(target, onfReferer);
  const requestCookie = isOnf ? mergeCookiePairs(onfCookieJar, onfCookie) : '';
  if (isOnf && requestCookie) requestHeaders.set('x-cytlex-onf-cookie', requestCookie);
  let response;
  let proxyDeniedTarget = false;
  let usedProxy = false;
  const requestOptions = { credentials: 'omit', redirect: 'follow', ...fetchOptions, headers: requestHeaders };
  const directOptions = { ...fetchOptions, headers: new Headers(fetchOptions.headers || {}) };

  if (target.origin === window.location.origin) {
    response = await fetch(url, directOptions);
  } else if ((fetchOptions.method || 'GET').toUpperCase() === 'GET'
    && target.origin === 'https://fobicho.github.io' && target.pathname.startsWith('/Cytlex/')) {
    response = await fetch(url, { credentials: 'omit', ...directOptions });
  } else if (preferDirectRequest(target, (fetchOptions.method || 'GET').toUpperCase())) {
    try {
      response = await fetch(url, { credentials: 'omit', ...directOptions });
    } catch (error) {
      if (requestOptions.signal?.aborted) throw error;
      const proxied = await fetch(proxyUrl(url), proxyRequestOptions(url, requestOptions));
      usedProxy = proxied.headers.get('x-cytlex-proxy') === '1';
      proxyDeniedTarget = proxied.headers.get('x-cytlex-proxy-denied') === '1';
      response = proxied;
    }
  } else {
    try {
      let proxied = await fetch(proxyUrl(url, proxyReferer), proxyRequestOptions(url, requestOptions, requestCookie));
      const proxyIsLive = proxied.headers.get('x-cytlex-proxy') === '1';
      proxyDeniedTarget = proxied.headers.get('x-cytlex-proxy-denied') === '1';
      usedProxy = proxyIsLive && !proxyDeniedTarget;
      response = usedProxy ? proxied : await fetch(url, directOptions);
      if (isOnf && usedProxy) {
        const receivedCookie = proxied.headers.get('x-cytlex-onf-cookie') || '';
        const nextCookie = mergeCookiePairs(requestCookie, receivedCookie);
        if (receivedCookie) onfCookieJar = nextCookie;
        if (nextCookie && nextCookie !== requestCookie && (fetchOptions.method || 'GET').toUpperCase() === 'GET') {
          try { await proxied.body?.cancel(); } catch {}
          proxied = await fetch(proxyUrl(url, proxyReferer), proxyRequestOptions(url, requestOptions, nextCookie));
          const refreshedCookie = proxied.headers.get('x-cytlex-onf-cookie') || '';
          if (refreshedCookie) onfCookieJar = mergeCookiePairs(nextCookie, refreshedCookie);
          response = proxied;
        }
      }
    } catch (error) {
      if (requestOptions.signal?.aborted) throw error;
      throw Object.assign(new Error('No se pudo conectar con la fuente.'), {
        requestOrigin: proxyDeniedTarget ? 'cytlex' : 'connection',
        status: proxyDeniedTarget ? 403 : undefined
      });
    }
  }
  return assertProxyResponse(response, target, url, usedProxy, proxyDeniedTarget);
}

export function sourceErrorMessage(error, name, fallback = '') {
  const message = String(error?.message || error || '');
  const status = error?.status || message.match(/\bHTTP (\d{3})\b/)?.[1];
  const code = status ? ` (HTTP ${status})` : '';
  const sourceName = name || 'La fuente';
  if (error?.reason === 'cloudflare') {
    return `${sourceName} respondió con una verificación de Cloudflare${code}. Cytlex no pudo obtener el contenido.`;
  }
  if (error?.requestOrigin === 'cytlex') {
    if (status === 403) return 'Cytlex bloqueó la solicitud porque la dirección no está permitida (HTTP 403).';
    if (status === 508) return 'Cytlex detuvo la solicitud por demasiadas redirecciones (HTTP 508).';
    return `La solicitud falló dentro de Cytlex${code}.`;
  }
  if (error?.requestOrigin === 'connection') {
    if (error.reason === 'timeout') return `Cytlex no recibió a tiempo una respuesta de ${name || 'la fuente'}${code}.`;
    if (error.reason === 'dns-not-found') return `Cytlex no pudo encontrar el servidor de ${name || 'la fuente'}${code}.`;
    return `Cytlex no pudo conectarse con ${name || 'la fuente'}${code}.`;
  }
  if (error?.requestOrigin === 'source') {
    if (status === 403) return `${sourceName} rechazó la solicitud${code}.`;
    if (status === 404) return `${sourceName} no encontró el contenido solicitado${code}.`;
    if (status === 429) return `${sourceName} limitó temporalmente las solicitudes${code}.`;
    return `${sourceName} devolvió un error${code}.`;
  }
  if (status) return `La solicitud falló${code}. No se pudo determinar el origen del error.`;
  return message || fallback;
}

export async function httpGet(url, requestId, options = {}) {
  const bridge = electronBridge();
  if (bridge?.httpGet) return bridge.httpGet(url, requestId, options);
  const { includeUrl, ...requestOptions } = options;
  const catalogRequest = requestId && catalogRequestSources.get(requestId);
  const catalogSourceId = catalogRequest?.sourceId;
  const target = new URL(url);
  if (requestOptions.sourceId === 'olympusscanlation' && target.pathname === '/api/series/list' && !catalogRequest) {
    delete requestOptions.catalogCovers;
  }
  if (catalogSourceId && catalogSourceId === requestOptions.sourceId
    && (catalogSourceId !== 'leercapitulo' || target.pathname === '/manga/')) {
    requestOptions.catalogCovers = true;
    if (['leercapitulo', 'mangaoni', 'onfmangas', 'zonatmo'].includes(catalogSourceId) && catalogRequest.coverUrls?.length) {
      requestOptions.catalogCoverUrls = catalogRequest.coverUrls;
    }
  }
  if (requestOptions.onfMangaDetail === true && target.origin === 'https://onfmangas.com'
    && /^\/manga\/\d+\/[^/]+\/?$/.test(target.pathname)) {
    const detailOptions = { ...requestOptions };
    delete detailOptions.onfMangaDetail;
    const key = `onf-detail:${target.href}`;
    let request = httpGetRequests.get(key);
    if (!request) {
      request = fetchOnfDetailRequest(url, { ...detailOptions, onfMangaDetail: true });
      httpGetRequests.set(key, request);
    }
    try {
      const response = await request;
      const text = await response.text();
      return includeUrl ? { text, url } : text;
    } finally {
      if (httpGetRequests.get(key) === request) httpGetRequests.delete(key);
    }
  }
  if (requestOptions.mangaDexDetail === true && target.origin === 'https://api.mangadex.org'
    && /^\/manga\/[0-9a-f-]{36}\/feed$/i.test(target.pathname)
    && target.searchParams.get('limit') === '500') {
    const detailOptions = { ...requestOptions };
    delete detailOptions.mangaDexDetail;
    const key = `mangadex-detail:${target.href}`;
    let request = httpGetRequests.get(key);
    if (!request) {
      request = fetchMangaDexDetailRequest(url, detailOptions);
      httpGetRequests.set(key, request);
    }
    try {
      const text = await request;
      return includeUrl ? { text, url } : text;
    } finally {
      if (httpGetRequests.get(key) === request) httpGetRequests.delete(key);
    }
  }
  if (requestOptions.achyCatalog === true && catalogRequest?.globalSearch) delete requestOptions.achyCatalog;
  if (requestOptions.achyCatalog === true && target.origin === 'https://achymanga.online' && target.pathname === '/catalogo') {
    const key = `achymanga-catalog:${target.href}`;
    let request = httpGetRequests.get(key);
    if (!request) {
      const catalogOptions = { ...requestOptions };
      delete catalogOptions.achyCatalog;
      request = fetchAchyCatalogRequest(url, catalogOptions).then(parseAchyCatalogResponse);
      httpGetRequests.set(key, request);
    }
    try {
      const text = await request;
      return includeUrl ? { text, url } : text;
    } finally {
      if (httpGetRequests.get(key) === request) httpGetRequests.delete(key);
    }
  }
  if (requestOptions.olympusDetail === true && target.origin === 'https://olympusxyz.com'
    && /^\/api\/series\/[^/]+$/.test(target.pathname)) {
    const detailOptions = { ...requestOptions };
    delete detailOptions.olympusDetail;
    const key = `olympus-detail:${target.href}`;
    const cached = httpGetCache.get(key);
    if (cached && Date.now() - cached.at < HTTP_GET_CACHE_TTL_MS) {
      return includeUrl ? { text: cached.text, url: cached.url } : cached.text;
    }
    if (cached) httpGetCache.delete(key);
    let request = httpGetRequests.get(key);
    if (!request) {
      request = new Promise((resolve, reject) => {
        queueProxyGet({ url, options: { ...detailOptions, olympusDetail: true }, resolve, reject });
      }).then(async (response) => {
        assertProxyResponse(response, target, url, true, false);
        return response.text();
      });
      httpGetRequests.set(key, request);
    }
    try {
      const text = await request;
      return includeUrl ? { text, url } : text;
    } finally {
      if (httpGetRequests.get(key) === request) httpGetRequests.delete(key);
    }
  }
  if (target.origin === 'https://api.mangadex.org'
    && /^\/manga\/[0-9a-f-]{36}\/feed$/i.test(target.pathname)
    && target.searchParams.get('limit') === '500') {
    const key = `mangadex-feed:${target.href}`;
    let request = httpGetRequests.get(key);
    if (!request) {
      request = fetchMangaDexFeedRequest(url, requestOptions);
      httpGetRequests.set(key, request);
    }
    try {
      const text = await request;
      return includeUrl ? { text, url } : text;
    } finally {
      if (httpGetRequests.get(key) === request) httpGetRequests.delete(key);
    }
  }
  if (target.origin === 'https://api.mangadex.org' && target.pathname === '/manga'
    && target.searchParams.get('limit') === '40' && target.searchParams.getAll('includes[]').includes('cover_art')) {
    const key = `mangadex-catalog:${target.href}`;
    let request = httpGetRequests.get(key);
    if (!request) {
      request = mangaDexCatalogRequest(url, requestOptions, requestId);
      httpGetRequests.set(key, request);
    } else if (requestId) {
      const catalogRequest = catalogRequestSources.get(requestId);
      if (catalogRequest) {
        catalogRequestSources.set(requestId, { ...catalogRequest, queued: true });
        catalogSearchBatches.get(catalogRequest.searchBatchId)?.queued.add(catalogRequest.sourceId);
      }
    }
    try {
      const text = await request;
      return includeUrl ? { text, url } : text;
    } finally {
      if (httpGetRequests.get(key) === request) httpGetRequests.delete(key);
    }
  }
  const headers = new Headers(requestOptions.headers || {});
  const canCache = !requestOptions.signal
    && requestOptions.catalogCovers !== true
    && requestOptions.search !== true
    && requestOptions.cache !== 'no-store'
    && requestOptions.cache !== 'no-cache'
    && (!requestOptions.method || requestOptions.method.toUpperCase() === 'GET')
    && !/\b(?:no-cache|no-store)\b/i.test(headers.get('cache-control') || '')
    && !headers.has('authorization')
    && !headers.has('cookie')
    && target.hostname !== 'onfmangas.com'
    && !target.hostname.endsWith('.onfmangas.com');

  if (!canCache) {
    const response = await scheduleProxyRequest(url, requestOptions, requestId);
    const text = await response.text();
    if (!includeUrl) return text;
    const finalUrl = response.headers.get('x-cytlex-final-url') || response.url || url;
    return { text, url: finalUrl };
  }

  const headerKey = [...headers.entries()].sort(([a], [b]) => a.localeCompare(b));
  const key = JSON.stringify([target.href, requestOptions.onfReferer || '', requestOptions.redirect || 'follow', headerKey]);
  const cached = httpGetCache.get(key);
  if (cached && Date.now() - cached.at < HTTP_GET_CACHE_TTL_MS) {
    httpGetCache.delete(key);
    httpGetCache.set(key, cached);
    return includeUrl ? { text: cached.text, url: cached.url } : cached.text;
  }
  if (cached) httpGetCache.delete(key);

  let request = httpGetRequests.get(key);
  if (!request) {
    request = (async () => {
      const response = await scheduleProxyRequest(url, requestOptions, requestId);
      const text = await response.text();
      const finalUrl = response.headers.get('x-cytlex-final-url') || response.url || url;
      const entry = { at: Date.now(), text, url: finalUrl };
      httpGetCache.set(key, entry);
      while (httpGetCache.size > HTTP_GET_CACHE_MAX) httpGetCache.delete(httpGetCache.keys().next().value);
      return entry;
    })();
    httpGetRequests.set(key, request);
  }

  try {
    const entry = await request;
    return includeUrl ? { text: entry.text, url: entry.url } : entry.text;
  } finally {
    if (httpGetRequests.get(key) === request) httpGetRequests.delete(key);
  }
}

export async function httpHead(url) {
  const bridge = electronBridge();
  if (bridge?.httpHead) return bridge.httpHead(url);
  const response = await browserRequest(url, { method: 'HEAD' });
  return {
    ok: true,
    status: response.status,
    length: Number(response.headers.get('content-length')) || 0,
    type: response.headers.get('content-type') || ''
  };
}

export async function httpPost(payload, requestId) {
  const bridge = electronBridge();
  if (bridge?.httpPost) return bridge.httpPost(payload, requestId);
  const catalogSourceId = requestId && catalogRequestSources.get(requestId)?.sourceId;
  const body = typeof payload.body === 'string' ? payload.body : JSON.stringify(payload.body);
  const komiwaDetail = payload.sourceId === 'komiwa' && !requestId && payload.url === 'https://b78sk.komiwa.net/manga/search';
  const cacheKey = JSON.stringify([payload.url, body]);
  const cached = komiwaDetail && komiwaSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < HTTP_GET_CACHE_TTL_MS) {
    return payload.responseType === 'text' ? cached.text : JSON.parse(cached.text);
  }
  if (cached) komiwaSearchCache.delete(cacheKey);
  let fallbackTitle = '';
  if (komiwaDetail) {
    try { fallbackTitle = komiwaImportHints.get(String(JSON.parse(body)?.q || '').toLowerCase()) || ''; } catch {}
  }
  const response = await scheduleProxyRequest(payload.url, {
    method: 'POST',
    ...(komiwaDetail ? { komiwaPrefetch: true, sourceId: 'komiwa', ...(fallbackTitle ? { komiwaFallbackTitle: fallbackTitle } : {}) } : {}),
    ...(payload.search === true && typeof payload.sourceId === 'string' ? { search: true, sourceId: payload.sourceId } : {}),
    ...(catalogSourceId && catalogSourceId === payload.sourceId ? { catalogCovers: true, sourceId: payload.sourceId } : {}),
    onfReferer: payload.onfReferer,
    onfCookie: payload.onfCookie,
    headers: { 'Content-Type': 'application/json', ...payload.headers },
    body
  }, requestId);
  const text = await response.text();
  return payload.responseType === 'text' ? text : JSON.parse(text);
}

function imageMimeFromBytes(bytes, contentType = '') {
  const ascii = (start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (!bytes.length) return '';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (ascii(4, 4) === 'ftyp' && /(?:avif|avis)/.test(ascii(8, Math.min(bytes.length - 8, 64)))) return 'image/avif';
  if (ascii(0, 2) === 'BM') return 'image/bmp';
  const prefix = new TextDecoder().decode(bytes.subarray(0, 512)).replace(/^\uFEFF/, '').trimStart();
  if (/^(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(prefix)) return 'image/svg+xml';
  // ONF may return an image format with a brand or container not covered by
  // the signatures above. Trust an image content type only after rejecting
  // recognizable HTML/JSON challenge bodies.
  if (/^(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<script[\s>]|\{\s*["']|\[\s*\{)/i.test(prefix)) return '';
  const declaredMime = String(contentType).split(';', 1)[0].trim().toLowerCase();
  if (declaredMime.startsWith('image/')) return declaredMime === 'image/jpg' ? 'image/jpeg' : declaredMime;
  return '';
}

function validImageResult(bytes, contentType = '') {
  const mime = imageMimeFromBytes(bytes, contentType);
  if (!mime) return null;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return { mime, base64: btoa(binary) };
}

export async function fetchCoverBlob(url, signal) {
  const response = await requestImage(url, signal);
  return readImageBlob(response);
}

async function readImageBlob(response) {
  const blob = await response.blob();
  const prefix = new Uint8Array(await blob.slice(0, 512).arrayBuffer());
  const mime = imageMimeFromBytes(prefix, blob.type);
  return mime ? blob.slice(0, blob.size, mime) : null;
}

export async function fetchImageBlob(url, signal, referer = '', onfCookie = '') {
  const bridge = electronBridge();
  for (let attempt = 0; ; attempt += 1) {
    try {
      if (bridge?.fetchImage) {
        const image = await bridge.fetchImage(url, referer, onfCookie);
        if (signal?.aborted || !image?.base64) return null;
        const binary = atob(image.base64);
        const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
        const mime = imageMimeFromBytes(bytes, image.mime);
        return mime ? new Blob([bytes], { type: mime }) : null;
      }
      return readImageBlob(await requestImage(url, signal, referer, onfCookie));
    } catch (error) {
      if (signal?.aborted || error?.status || attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
}

function imageFromBase64(image) {
  if (!image?.base64) return null;
  try {
    const binary = atob(image.base64);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return validImageResult(bytes, image.mime);
  } catch {
    return null;
  }
}

export async function fetchImage(url, signal, referer = '', onfCookie = '') {
  const bridge = electronBridge();
  if (bridge?.fetchImage) {
    const image = await bridge.fetchImage(url, referer, onfCookie);
    return signal?.aborted ? null : imageFromBase64(image);
  }
  const response = await requestImage(url, signal, referer, onfCookie);
  const blob = await response.blob();
  return validImageResult(new Uint8Array(await blob.arrayBuffer()), blob.type || response.headers.get('content-type') || '');
}
