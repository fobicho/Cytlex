import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Download, Maximize, Minimize } from 'lucide-react';
import { api } from '../lib/api.js';
import { extensions, isExtensionAllowed } from '../lib/extensions.js';
import { settings } from '../lib/settings.js';
import { progress } from '../lib/progress.js';
import { lib } from '../lib/library.js';
import { tracking } from '../lib/tracking.js';
import { chapterOrder, detailScroll } from '../lib/searchState.js';
import { sync } from '../lib/sync.js';
import { appWindow } from '../lib/appWindow.js';
import { browserImageUrl, fetchImage, fetchImageBlob, fetchImageBlobBatch, fetchLeerCapituloChapter, fetchMangaDexChapter, sourceErrorMessage } from '../lib/browserHttp.js';
import { readRecentChapter, writeRecentChapter } from '../lib/recentChapters.js';
import { offlineChapterKey, readOfflineChapter } from '../lib/offlineChapters.js';
import { fetchChapterPages } from '../lib/chapterLoader.js';
import { decryptMangaPlusImage, unscramble4x4 } from '../lib/imageTransforms.js';
import { ReaderLoadingAnimation } from '../components/ReaderLoadingAnimation.jsx';
import { Button, buttonVariants } from '../components/ui/button.jsx';
import { Dropdown } from '../components/ui/dropdown.jsx';
import { EmptyState } from '../components/ui/empty-state.jsx';
import { useToast } from '../components/Toast.jsx';
import { cn } from '../lib/utils.js';
import { useScale, px, fontPx } from '../lib/useScale.js';
import { useI18n } from '../lib/i18n.js';
import { toggleReaderFullscreen } from '../lib/readerFullscreen.js';

const chapterUrlKey = (value) => {
  try {
    const url = new URL(value, window.location.href);
    url.hash = '';
    url.pathname = url.pathname.replace(/\/+$/, '');
    const query = [...url.searchParams.entries()]
      .sort(([keyA, valueA], [keyB, valueB]) => keyA.localeCompare(keyB) || valueA.localeCompare(valueB));
    url.search = new URLSearchParams(query).toString();
    return `${url.origin}${url.pathname}${url.search}`;
  } catch {
    return String(value || '').replace(/\/+$/, '');
  }
};
const transformReaderImage = (blob, transform) => transform === 'scramble-4x4'
  ? unscramble4x4(blob)
  : String(transform || '').startsWith('xor:')
    ? decryptMangaPlusImage(blob, transform)
    : Promise.resolve(blob);

const chapterNumberFrom = (value) => {
  const match = String(value || '').match(/\d+(?:[.,]\d+)?/);
  return match ? Number(match[0].replace(',', '.')) : NaN;
};

const chapterOptionNumber = (option) => {
  const explicit = option?.number ?? option?.chapterNumber;
  if (explicit != null && String(explicit).trim() && Number.isFinite(Number(explicit))) return Number(explicit);
  return chapterNumberFrom(option?.title);
};

const chapterOptionLabel = (option) => {
  const title = String(option?.title || '').trim();
  const explicit = option?.number ?? option?.chapterNumber;
  if (explicit == null || !String(explicit).trim() || !Number.isFinite(Number(explicit))) return title || 'Capítulo';
  const number = Number(explicit);
  const titleNumber = chapterNumberFrom(title);
  if (!title || Number.isFinite(titleNumber) && titleNumber !== number) return `Capítulo ${number}`;
  return title;
};

const chapterLabelKey = (value) => String(value || '')
  .normalize('NFKC')
  .normalize('NFD')
  .replace(/\p{M}/gu, '')
  .toLocaleLowerCase()
  .replace(/^(?:capitulo|chapter)\s*/i, '')
  .replace(/\s+/g, '');

const chapterNumberFromUrl = (value) => {
  try {
    const url = new URL(value, window.location.href);
    return url.searchParams.get('number')
      || url.searchParams.get('chapter')
      || url.searchParams.get('chapterNumber')
      || url.searchParams.get('chapter_number')
      || url.pathname.match(/(?:chapter|capitulo)[-/]([\d.,]+)/i)?.[1]
      || url.pathname.match(/(?:^|\/)(-?\d+(?:[.,]\d+)?)(?:\/|$)/)?.[1]
      || '';
  } catch {
    return '';
  }
};

const pageImages = 'img[alt^="Página "]';

function visiblePageBounds(stage) {
  return [...stage.querySelectorAll(pageImages)]
    .filter((img) => img.naturalWidth > 0)
    .map((img) => {
      const rect = img.getBoundingClientRect();
      const scale = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
      const insetX = (rect.width - img.naturalWidth * scale) / 2;
      const insetY = (rect.height - img.naturalHeight * scale) / 2;
      return { left: rect.left + insetX, right: rect.right - insetX, top: rect.top + insetY, bottom: rect.bottom - insetY };
    });
}

function pageBounds(stage) {
  const panels = visiblePageBounds(stage);
  if (!panels.length) return null;
  return {
    left: Math.min(...panels.map((panel) => panel.left)),
    right: Math.max(...panels.map((panel) => panel.right)),
    top: Math.min(...panels.map((panel) => panel.top)),
    bottom: Math.max(...panels.map((panel) => panel.bottom)),
  };
}

async function imageSize(blob) {
  if (typeof createImageBitmap !== 'function') return null;
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
    return { area: bitmap.width * bitmap.height, small: bitmap.width <= 256 && bitmap.height <= 256 };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

function clampPagePan(pan, start, end, viewportStart, viewportEnd) {
  const min = viewportEnd - end;
  const max = viewportStart - start;
  return min <= max ? Math.max(min, Math.min(max, pan)) : (min + max) / 2;
}

function zoomPanAtPointer(stage, content, bounds, targetScale, { clientX, clientY }) {
  const viewport = stage.getBoundingClientRect();
  const rendered = content.getBoundingClientRect();
  if (!bounds || !rendered.width || !viewport.width || !stage.clientWidth) return { x: 0, y: 0 };
  const ratio = targetScale * viewport.width / rendered.width;
  const cssZoom = viewport.width / stage.clientWidth;
  const centerX = (viewport.left + viewport.right) / 2;
  const centerY = (viewport.top + viewport.bottom) / 2;
  const renderedX = (rendered.left + rendered.right) / 2;
  const renderedY = (rendered.top + rendered.bottom) / 2;
  const projectX = (x) => centerX + (x - renderedX) * ratio;
  const projectY = (y) => centerY + (y - renderedY) * ratio;
  return {
    x: clampPagePan(clientX - projectX(clientX), projectX(bounds.left), projectX(bounds.right), viewport.left, viewport.right) / cssZoom,
    y: clampPagePan(clientY - projectY(clientY), projectY(bounds.top), projectY(bounds.bottom), viewport.top, viewport.bottom) / cssZoom,
  };
}

const imageMimeFor = (mime, src, base64) => {
  const normalized = String(mime || '').split(';', 1)[0].trim().toLowerCase();
  if (normalized.startsWith('image/')) return normalized;
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (base64.startsWith('R0lGOD')) return 'image/gif';
  if (base64.startsWith('UklGR')) return 'image/webp';
  if (base64.startsWith('AAAAIGZ0eXBhdmlm')) return 'image/avif';
  try {
    const extension = new URL(src, window.location.href).pathname.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
    return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' })[extension] || 'image/webp';
  } catch {
    return 'image/webp';
  }
};

function OnfChapterLink({ href }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: 'sm', variant: 'secondary' })}>
    Abrir en ONF Mangas
  </a>;
}

function ReaderPanel({ id, src, displaySrc = '', forcePreload = false, imageTransform, combinedImage, preloadFailed, preloadError, sourceName, blockedChapterUrl, alternativeSourcesUrl, fallbackSrc = '', alt, loading = 'eager', imageReferer, imageCookie, imageClassName, wrapperClassName, placeholderStyle, onContextMenu, onLoaded, onRetry }) {
  const { t } = useI18n();
  const [status, setStatus] = useState(() => displaySrc ? 'loaded' : 'loading');
  const [imageError, setImageError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [usingFallback, setUsingFallback] = useState(false);
  const [srcOverride, setSrcOverride] = useState('');
  const [displaySrcFailed, setDisplaySrcFailed] = useState(false);
  const [cachedDisplaySrc, setCachedDisplaySrc] = useState(displaySrc);
  const [nearViewport, setNearViewport] = useState(loading !== 'lazy');
  const [imageRatio, setImageRatio] = useState('');
  const imageFallback = useRef(null);
  const autoRetried = useRef(false);
  const retrying = useRef(false);
  const imageRef = useRef(null);
  const panelRef = useRef(null);
  const proxyObjectUrl = useRef('');
  const [proxyDisplaySrc, setProxyDisplaySrc] = useState('');
  const browserSrc = browserImageUrl(src, imageReferer);
  const directWebImage = !window.cytlex?.fetchImage && !forcePreload;
  const browserProxyImage = !window.cytlex?.fetchImage && browserSrc !== src;
  const usePreload = forcePreload || browserProxyImage || (!directWebImage && browserSrc !== src);
  const imageSrc = usePreload ? (displaySrc || proxyDisplaySrc) : srcOverride || (!usingFallback && !displaySrcFailed ? cachedDisplaySrc : '')
    || (usingFallback ? (directWebImage ? fallbackSrc : browserImageUrl(fallbackSrc, imageReferer)) : (directWebImage ? src : browserSrc));

  useEffect(() => {
    if (loading !== 'lazy' || !panelRef.current || !('IntersectionObserver' in window)) {
      setNearViewport(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      setNearViewport(entries.some((entry) => entry.isIntersecting));
    }, { root: document.getElementById('reader-vertical-scroll'), rootMargin: '1200px 0px' });
    observer.observe(panelRef.current);
    return () => observer.disconnect();
  }, [loading]);

  useEffect(() => () => {
    imageFallback.current?.abort();
    imageFallback.current = null;
  }, []);

  useEffect(() => {
    if ((!browserProxyImage && !forcePreload) || displaySrc) return undefined;
    const controller = new AbortController();
    let alive = true;
    const load = async () => {
      setProxyDisplaySrc('');
      setImageError('');
      setStatus('loading');
      let failure;
      const candidates = combinedImage ? [src] : fallbackSrc && fallbackSrc !== src ? [src, fallbackSrc] : [src];
      for (const candidate of candidates) {
        try {
          const blob = combinedImage
            ? await combinedImage
            : await fetchImageBlob(candidate, controller.signal, imageReferer, imageCookie);
          if (!blob) throw new Error('La fuente no devolvió una imagen válida.');
          if (!alive || controller.signal.aborted) return;
          const image = imageTransform ? await transformReaderImage(blob, imageTransform) : blob;
          if (!alive || controller.signal.aborted) return;
          const objectUrl = URL.createObjectURL(image);
          proxyObjectUrl.current = objectUrl;
          setUsingFallback(candidate !== src);
          setProxyDisplaySrc(objectUrl);
          return;
        } catch (error) {
          if (!alive || controller.signal.aborted) return;
          failure ||= error;
        }
      }
      if (alive && !controller.signal.aborted) {
        setImageError(sourceErrorMessage(failure, sourceName));
        setStatus('error');
      }
    };
    const target = panelRef.current;
    if (loading === 'lazy' && target && 'IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          load();
        }
      }, { root: document.getElementById('reader-vertical-scroll'), rootMargin: '600px 0px' });
      observer.observe(target);
      return () => {
        alive = false;
        observer.disconnect();
        controller.abort();
        if (proxyObjectUrl.current) URL.revokeObjectURL(proxyObjectUrl.current);
        proxyObjectUrl.current = '';
      };
    }
    load();
    return () => {
      alive = false;
      controller.abort();
      if (proxyObjectUrl.current) URL.revokeObjectURL(proxyObjectUrl.current);
      proxyObjectUrl.current = '';
    };
  }, [attempt, browserProxyImage, combinedImage, displaySrc, fallbackSrc, forcePreload, imageCookie, imageReferer, imageTransform, loading, sourceName, src]);

  const finishImageLoad = useCallback(() => {
    imageFallback.current?.abort();
    imageFallback.current = null;
    setStatus('loaded');
    if (imageRef.current?.naturalWidth && imageRef.current?.naturalHeight) {
      setImageRatio(`${imageRef.current.naturalWidth} / ${imageRef.current.naturalHeight}`);
    }
    onLoaded?.();
  }, [onLoaded]);

  useLayoutEffect(() => {
    if (usePreload) {
      if (preloadFailed && !retrying.current) setStatus('error');
      else if (displaySrc !== cachedDisplaySrc) {
        setCachedDisplaySrc(displaySrc);
        const img = imageRef.current;
        if (img?.complete && img.naturalWidth > 0) finishImageLoad();
        else setStatus('loading');
      }
      return;
    }
    if (status === 'loaded') return;
    const img = imageRef.current;
    if (status === 'loading' && img?.complete && img.naturalWidth > 0 && img.currentSrc === img.src) {
      finishImageLoad();
      return;
    }
    if (!displaySrc || displaySrc === cachedDisplaySrc || displaySrcFailed) return;
    imageFallback.current?.abort();
    imageFallback.current = null;
    autoRetried.current = false;
    setSrcOverride('');
    setUsingFallback(false);
    setCachedDisplaySrc(displaySrc);
    setStatus('loading');
  }, [attempt, cachedDisplaySrc, displaySrc, displaySrcFailed, finishImageLoad, imageSrc, preloadFailed, status, usePreload]);

  useEffect(() => {
    if (usePreload || status !== 'loading' || loading !== 'eager') return undefined;
    const timeout = setTimeout(() => {
      if (!autoRetried.current) {
        autoRetried.current = true;
        setAttempt((current) => current + 1);
      } else {
        setStatus('error');
      }
    }, 15_000);
    return () => clearTimeout(timeout);
  }, [attempt, cachedDisplaySrc, loading, src, status, usePreload, usingFallback]);

  return (
    <div ref={panelRef} id={id} className={cn('relative grid place-items-center', wrapperClassName)} style={!nearViewport && imageRatio ? { aspectRatio: imageRatio } : status === 'loaded' ? undefined : placeholderStyle}>
      {status === 'loading' && (
        <div aria-hidden="true" className="absolute inset-0 bg-card/10" />
      )}
      {status === 'error' && (
        <div role="alert" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-background/90 px-3 text-center text-sm text-muted-foreground">
          <span>{preloadError || imageError || `No se pudo cargar ${alt.toLowerCase()}.`}</span>
          <div className="flex flex-wrap justify-center gap-2">
            {blockedChapterUrl && alternativeSourcesUrl && (
              <Link to={alternativeSourcesUrl} className={buttonVariants({ size: 'sm' })}>{t('Buscar otras fuentes')}</Link>
            )}
            {blockedChapterUrl && <OnfChapterLink href={blockedChapterUrl} />}
            <Button size="sm" variant="secondary" onClick={async () => {
              if (retrying.current) return;
              setImageError('');
              autoRetried.current = false;
              imageFallback.current?.abort();
              imageFallback.current = null;
              setStatus('loading');
              if (onRetry) {
                retrying.current = true;
                const recovered = await onRetry();
                retrying.current = false;
                if (recovered) {
                  setSrcOverride('');
                  setDisplaySrcFailed(false);
                  setUsingFallback(false);
                  setAttempt((n) => n + 1);
                } else {
                  setStatus('error');
                }
              } else {
                setAttempt((n) => n + 1);
              }
            }}>
              {t('Reintentar')}
            </Button>
          </div>
        </div>
      )}
      {nearViewport && imageSrc && <img
        key={usePreload ? imageSrc : attempt}
        ref={imageRef}
        src={imageSrc}
        alt={alt}
        loading={loading}
        draggable={false}
        referrerPolicy="no-referrer"
        onDragStart={(e) => e.preventDefault()}
        onContextMenu={(event) => onContextMenu?.(event, usingFallback ? fallbackSrc : src)}
        onLoad={finishImageLoad}
        onError={() => {
          if (usePreload) {
            setStatus('error');
            return;
          }
          if (!usingFallback && !srcOverride && cachedDisplaySrc && !displaySrcFailed) {
            setDisplaySrcFailed(true);
            autoRetried.current = false;
            setStatus('loading');
            return;
          }
          if (!directWebImage && !usingFallback && fallbackSrc && fallbackSrc !== src) {
            autoRetried.current = false;
            setUsingFallback(true);
            setAttempt(0);
            setStatus('loading');
            return;
          }
          if ((!usingFallback || directWebImage) && !srcOverride && !imageFallback.current) {
            const controller = new AbortController();
            imageFallback.current = controller;
            setStatus('loading');
            autoRetried.current = false;
            const targetSrc = usingFallback ? fallbackSrc : src;
            fetchImage(targetSrc, controller.signal, imageReferer, imageCookie).then((img) => {
              if (controller.signal.aborted) return;
              if (img?.base64) {
                setSrcOverride(`data:${imageMimeFor(img.mime, targetSrc, img.base64)};base64,${img.base64}`);
                setAttempt((n) => n + 1);
                setStatus('loading');
              } else if (!usingFallback && fallbackSrc && fallbackSrc !== src) {
                setUsingFallback(true);
              } else {
                setStatus('error');
              }
            }).catch((error) => {
              if (!controller.signal.aborted) {
                if (!usingFallback && fallbackSrc && fallbackSrc !== src) {
                  setUsingFallback(true);
                  return;
                }
                setImageError(sourceErrorMessage(error, sourceName));
                setStatus('error');
              }
            }).finally(() => {
              if (imageFallback.current === controller) imageFallback.current = null;
            });
            return;
          }
          setStatus('error');
        }}
        className={cn('select-none', imageClassName, loading === 'lazy' && 'transition-opacity duration-150', status === 'loaded' ? 'opacity-100' : 'opacity-0')}
      />}
    </div>
  );
}

export default function Reader() {
  const { t } = useI18n();
  const [isReaderFullscreen, setIsReaderFullscreen] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  useEffect(() => {
    const updateFullscreenState = () => setIsReaderFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', updateFullscreenState);
    updateFullscreenState();
    return () => document.removeEventListener('fullscreenchange', updateFullscreenState);
  }, []);
  const loc = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(loc.search);
  const chapterUrl = params.get('u') || '';
  const activeChapterUrlRef = useRef(chapterUrl);
  activeChapterUrlRef.current = chapterUrl;
  const mangaUrl = params.get('m') || '';
  const sourceId = params.get('s') || 'leercapitulo';
  const mangaTitleParam = params.get('t') || '';
  const localChapterKey = offlineChapterKey(sourceId, chapterUrl);
  const recentChapterKey = JSON.stringify(sourceId === 'komiwa'
    ? [sourceId, extensions.manifest(sourceId)?.version || '0', 'complete-page-list-v5', chapterUrl]
    : [sourceId, extensions.manifest(sourceId)?.version || '0', chapterUrl]);
  const sourceName = extensions.manifest(sourceId)?.name;
  const [showAdultExtensions, setShowAdultExtensions] = useState(() => !!settings.get().showAdultExtensions);
  const adultExtensionDisabled = !isExtensionAllowed(extensions.manifest(sourceId), showAdultExtensions);
  const fromParam = params.get('from') || '';
  const fromQS = fromParam ? `&from=${encodeURIComponent(fromParam)}` : '';
  const detailBack = params.get('back') || '';
  const detailBackQS = detailBack.startsWith('/manga?') || detailBack.startsWith('/explorar?')
    ? `&back=${encodeURIComponent(detailBack)}`
    : detailBack === 'settings' ? '&back=settings' : '';
  const backPath = detailBack === 'settings'
    ? '/ajustes?section=lector'
    : `/manga?u=${encodeURIComponent(mangaUrl)}&s=${encodeURIComponent(sourceId)}${fromQS}${detailBackQS}`;
  const goBack = useCallback(() => {
    detailScroll.requestRestore();
    navigate(backPath);
  }, [backPath, navigate]);
  const [ch, setCh] = useState(null);
  const [chUrl, setChUrl] = useState('');
  const [chapterImageReady, setChapterImageReady] = useState(false);
  const [chapterNavigationTarget, setChapterNavigationTarget] = useState('');
  const [chapterTransition, setChapterTransition] = useState(null);
  const [chapterNotice, setChapterNotice] = useState(null);
  const [chapterInterstitial, setChapterInterstitial] = useState(null);
  const chapterTransitionRef = useRef(null);
  const chapterNoticeTimerRef = useRef(null);
  const hasLoadedChapterRef = useRef(false);
  const reduceMotion = useReducedMotion();
  const [mangaDetail, setMangaDetail] = useState(() => {
    const cached = mangaUrl ? api.peekDetail(mangaUrl, sourceId) : null;
    return cached ? { key: `${sourceId}|${mangaUrl}`, value: cached } : null;
  });
  const currentMangaUrl = mangaUrl || ch?.mangaUrl || '';
  const mangaKey = `${sourceId}|${currentMangaUrl}`;
  const detail = mangaDetail?.key === mangaKey ? mangaDetail.value : null;
  const savedTitle = useMemo(() => currentMangaUrl ? lib.fav(currentMangaUrl, sourceId)?.title : '', [currentMangaUrl, sourceId]);
  const knownMangaTitle = detail?.title || savedTitle;
  const mangaTitle = knownMangaTitle || mangaTitleParam || 'Lector';
  const [err, setErr] = useState('');
  const [retryTick, setRetryTick] = useState(0);
  const [mode, setMode] = useState(() => {
    try {
      const map = JSON.parse(localStorage.getItem('cytlex:readerModeByManga') || '{}');
      if (map[mangaUrl]) return map[mangaUrl];
    } catch {}
    return settings.get().readerMode;
  });
  const [doublePage, setDoublePage] = useState(() => !!settings.get().readerDoublePage);
  const paginated = mode === 'paginado' || mode === 'paginado-rtl';
  const rtl = mode === 'paginado-rtl';
  const useDouble = paginated && doublePage;
  const { toast } = useToast();
  const [page, setPage] = useState(0);
  const [verticalEntryPage, setVerticalEntryPage] = useState(null);
  const scale = useScale();
  useEffect(() => settings.subscribe((s) => {
    try {
      const map = JSON.parse(localStorage.getItem('cytlex:readerModeByManga') || '{}');
      if (map[mangaUrl]) return; // per-manga override
    } catch {}
    setMode(s.readerMode);
  }), []);
  useEffect(() => settings.subscribe((s) => setDoublePage(!!s.readerDoublePage)), []);
  useEffect(() => settings.subscribe((s) => setShowAdultExtensions(!!s.showAdultExtensions)), []);
  const [menu, setMenu] = useState(null);
  const [wheelZoom, setWheelZoom] = useState(0);
  const wheelZoomRef = useRef(0);
  const zoomContentRef = useRef(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef(null);
  const didDragRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [instantZoomReset, setInstantZoomReset] = useState(false);
  const zoomResetFrame = useRef(null);
  const verticalClickTimerRef = useRef(null);
  const verticalZoomAnchorRef = useRef(null);
  const [isRead, setIsRead] = useState(() => !!progress.get(chapterUrl, sourceId)?.read);
  const readerCompletedChaptersRef = useRef(new Set());
  const [verticalAtEnd, setVerticalAtEnd] = useState(false);
  const [lastSeen, setLastSeen] = useState(0);
  const verticalScrollFrameRef = useRef(0);
  const pendingScrollRef = useRef(null);
  const verticalScrollAnchorRef = useRef(null);
  const [restoringVerticalPage, setRestoringVerticalPage] = useState(false);
  const pageRef = useRef({ page, useDouble });
  pageRef.current = { page, useDouble };
  const preloadedPagesRef = useRef(new Map());
  const browserPrefetchesRef = useRef(new Map());
  const retryPreloadedPageRef = useRef(null);
  const pumpPreloadedPagesRef = useRef(null);
  const [, setPreloadRevision] = useState(0);
  const areaRef = useRef(null);
  const verticalScrollerRef = useRef(null);

  const scalePct = Math.min(Math.max(settings.get().readerZoom, 20), 200) / 2;

  const toggleZoomAtPointer = (e) => {
    const stage = areaRef.current;
    const content = zoomContentRef.current;
    if (!stage || !content) return;
    e.preventDefault();
    dragRef.current = null;
    setDragging(false);

    const viewportWidth = stage.getBoundingClientRect().width;
    const returningToOriginal = wheelZoomRef.current >= 50;
    const bounds = pageBounds(stage);
    if (!viewportWidth || !bounds || bounds.right <= bounds.left) return;
    const targetScale = returningToOriginal ? 1 : Math.max(1.5, content.getBoundingClientRect().width / (bounds.right - bounds.left));
    const targetZoom = (targetScale - 1) * 100;
    const targetPan = targetZoom ? zoomPanAtPointer(stage, content, bounds, targetScale, e) : { x: 0, y: 0 };

    panRef.current = targetPan;
    setPan(targetPan);
    wheelZoomRef.current = targetZoom;
    setWheelZoom(targetZoom);
  };

  const toggleVerticalZoomAtPointer = (e) => {
    const image = e.target instanceof Element ? e.target.closest('img[alt^="Página "]') : null;
    if (!image) return;
    e.preventDefault();
    const rect = image.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const parent = verticalScrollerRef.current;
    if (!parent) return;
    const anchor = {
      image,
      ratioX: (e.clientX - rect.left) / rect.width,
      ratioY: (e.clientY - rect.top) / rect.height,
      clientX: e.clientX,
      clientY: e.clientY,
      parent
    };
    verticalZoomAnchorRef.current = anchor;
    const nextZoom = wheelZoomRef.current > 0 ? 0 : 50;
    wheelZoomRef.current = nextZoom;
    setWheelZoom(nextZoom);
  };

  useLayoutEffect(() => {
    const anchor = verticalZoomAnchorRef.current;
    if (!anchor) return;
    verticalZoomAnchorRef.current = null;
    const rect = anchor.image.getBoundingClientRect();
    const cssZoom = anchor.parent.offsetWidth ? anchor.parent.getBoundingClientRect().width / anchor.parent.offsetWidth : 1;
    anchor.parent.scrollLeft += (rect.left + rect.width * anchor.ratioX - anchor.clientX) / cssZoom;
    anchor.parent.scrollTop += (rect.top + rect.height * anchor.ratioY - anchor.clientY) / cssZoom;
  }, [wheelZoom]);

  useEffect(() => () => {
    if (zoomResetFrame.current) cancelAnimationFrame(zoomResetFrame.current);
    if (verticalClickTimerRef.current) clearTimeout(verticalClickTimerRef.current);
    if (chapterNoticeTimerRef.current) clearTimeout(chapterNoticeTimerRef.current);
  }, []);

  useLayoutEffect(() => () => {
    const main = document.querySelector('main');
    if (main) main.scrollTop = 0;
    window.scrollTo(0, 0);
  }, []);

  const scrollToTop = () => {
    const main = document.querySelector('main');
    if (main) main.scrollTop = 0;
    window.scrollTo(0, 0);
  };

  const retryChapterImages = useCallback(async () => {
    try {
      if (sourceId.startsWith('mangadex') && extensions.isInstalled(sourceId) && !window.cytlex?.httpGet) {
        const refreshed = await fetchMangaDexChapter(chapterUrl);
        if (!refreshed?.pages?.length) return false;
        preloadedPagesRef.current.clear();
        setCh(refreshed);
        return true;
      }
      if (sourceId === 'leercapitulo' && extensions.isInstalled(sourceId) && !window.cytlex?.httpGet) {
        const refreshed = await fetchLeerCapituloChapter(chapterUrl);
        if (!refreshed?.pages?.length) return false;
        preloadedPagesRef.current.clear();
        setCh(refreshed);
        return true;
      }
      const refreshed = await api.chapter(chapterUrl, sourceId, { fresh: true });
      if (!refreshed?.pages?.length) return false;
      preloadedPagesRef.current.clear();
      setCh(refreshed);
      return true;
    } catch {
      return false;
    }
  }, [chapterUrl, sourceId]);

  useEffect(() => {
    if (!chapterUrl) return;
    let active = true;
    const combinedController = new AbortController();
    setErr('');
    setChapterImageReady(false);
    setVerticalEntryPage(null);
    (async () => {
      try {
        let r = await readOfflineChapter(localChapterKey);
        if (!active) return;
        if (!r && extensions.isInstalled(sourceId) && !adultExtensionDisabled) r = await readRecentChapter(recentChapterKey);
        if (!active) return;
        if (!r) {
          r = adultExtensionDisabled
            ? await api.chapter(chapterUrl, sourceId)
            : await fetchChapterPages(chapterUrl, sourceId, combinedController.signal, { retryFresh: false });
        }
        if (!r?.pages?.length) r = await api.chapter(chapterUrl, sourceId, { fresh: true });
        if (!active) return;
        if (!r?.pages?.length) {
          setChapterNavigationTarget('');
          setErr('La extensión no encontró páginas para este capítulo.');
          return;
        }
        wheelZoomRef.current = 0;
        setWheelZoom(0);
        panRef.current = { x: 0, y: 0 };
        setPan(panRef.current);
        dragRef.current = null;
        setDragging(false);
        setLastSeen(0);
        setVerticalAtEnd(false);
        preloadedPagesRef.current.clear();
        setPreloadRevision((revision) => revision + 1);
        pendingScrollRef.current = null;
        verticalScrollAnchorRef.current = null;
        setRestoringVerticalPage(false);
        setIsRead(!!progress.get(chapterUrl, sourceId)?.read);
        hasLoadedChapterRef.current = true;
        setCh(r);
        setChUrl(chapterUrl);
        if (sourceId === 'mangaoni') {
          if (r.options?.length) {
            setMangaDetail({ key: `${sourceId}|${mangaUrl || r.mangaUrl || ''}`, value: { title: r.title || '', chapters: r.options } });
          } else if (mangaUrl || r.mangaUrl) {
            api.detail(mangaUrl || r.mangaUrl, sourceId)
              .then((value) => setMangaDetail({ key: `${sourceId}|${mangaUrl || r.mangaUrl}`, value }))
              .catch(() => {});
          }
        }
        const total = r.pages?.length || 1;
        const saved = progress.get(chapterUrl, sourceId);
        const sp0 = saved && !saved.read ? Math.min(Math.max(saved.page ?? 0, 0), total - 1) : 0;
        const sp = useDouble ? sp0 - (sp0 % 2) : sp0;
        setPage(sp);
        setVerticalEntryPage(sp);
        scrollToTop();
        if (sp > 0) {
          pendingScrollRef.current = sp;
          if (mode === 'vertical') verticalScrollAnchorRef.current = sp;
          setRestoringVerticalPage(mode === 'vertical');
          toast({ title: `Continuando desde la página ${sp + 1}`, variant: 'info', duration: 2600 });
        }
      } catch (e) {
        if (active) {
          setChapterNavigationTarget('');
          setErr(sourceErrorMessage(e, sourceName, 'No se pudo obtener la lista de páginas.'));
        }
      }
    })();
    return () => { active = false; combinedController.abort(); };
  }, [chapterUrl, localChapterKey, sourceId, sourceName, showAdultExtensions, retryTick, recentChapterKey, toast]);

  const updateVerticalEnd = useCallback(() => {
    const mainEl = verticalScrollerRef.current;
    const lastPage = document.getElementById(`pg-${(ch?.pages?.length || 1) - 1}`);
    const lastImage = lastPage?.querySelector('img');
    setVerticalAtEnd(!!mainEl && !!lastImage?.naturalWidth
      && lastPage.getBoundingClientRect().bottom <= mainEl.getBoundingClientRect().bottom + 24);
  }, [ch]);

  const handleVerticalScroll = useCallback(() => {
    const mainEl = verticalScrollerRef.current;
    if (!mainEl || !ch?.pages?.length || chUrl !== chapterUrl) return undefined;
    cancelAnimationFrame(verticalScrollFrameRef.current);
    verticalScrollFrameRef.current = requestAnimationFrame(() => {
      if (pendingScrollRef.current != null) return;
      const anchor = verticalScrollAnchorRef.current;
      if (anchor != null) {
        const anchoredPanel = document.getElementById(`pg-${anchor}`);
        if (anchoredPanel && Math.abs(anchoredPanel.getBoundingClientRect().top - mainEl.getBoundingClientRect().top) > 40) {
          verticalScrollAnchorRef.current = null;
        }
      }
      updateVerticalEnd();
      let best = 0;
      const line = mainEl.getBoundingClientRect().top;
      let low = 0;
      let high = ch.pages.length - 1;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const el = document.getElementById(`pg-${middle}`);
        if (el && el.getBoundingClientRect().top <= line + 24) {
          best = middle;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
      setLastSeen(best);
      setPage(best);
      progress.savePage(chapterUrl, sourceId, best, ch.pages.length);
    });
  }, [ch, chUrl, chapterUrl, sourceId, mode, updateVerticalEnd]);

  useEffect(() => {
    if (mode !== 'vertical') return undefined;
    handleVerticalScroll();
    return () => cancelAnimationFrame(verticalScrollFrameRef.current);
  }, [handleVerticalScroll, mode]);

  useEffect(() => {
    if (!ch || mode !== 'paginado' && mode !== 'paginado-rtl') return;
    if (chUrl !== chapterUrl) return;
    const lastDisplayed = useDouble ? Math.min(page + (page + 1 < ch.pages.length ? 1 : 0), ch.pages.length - 1) : page;
    setLastSeen(page);
    progress.savePage(chapterUrl, sourceId, lastDisplayed, ch.pages.length);
  }, [page, mode, ch, chUrl, chapterUrl, sourceId, useDouble]);

  useEffect(() => {
    if (!ch || chUrl !== chapterUrl) return;
    const total = ch.pages?.length || 0;
    if (!total) return;
    const lastDisplayed = (mode === 'paginado' || mode === 'paginado-rtl') && useDouble
      ? Math.min(page + (page + 1 < total ? 1 : 0), total - 1)
      : (mode === 'paginado' || mode === 'paginado-rtl' ? page : lastSeen);
    const done = mode === 'vertical' ? verticalAtEnd : lastDisplayed >= total - 1;
    if (done) {
      if (!isRead) {
        progress.markRead(chapterUrl, sourceId, total, mangaUrl);
        setIsRead(true);
      }
      if (readerCompletedChaptersRef.current.has(chapterUrl)) return;
      readerCompletedChaptersRef.current.add(chapterUrl);
      const manga = tracking.get(mangaUrl, sourceId);
      if (manga) {
        api.detail(mangaUrl, sourceId).then((d) => {
          const chapter = d?.chapters?.find((item) => item.url === chapterUrl);
          if (chapter) sync.pushChapter({ mangaUrl, sourceId, chapter });
        }).catch(() => {});
      }
    }
  }, [lastSeen, page, mode, verticalAtEnd, ch, chUrl, chapterUrl, sourceId, isRead, mangaUrl]);

  useLayoutEffect(() => {
    if (!ch || pendingScrollRef.current == null) return undefined;
    const target = pendingScrollRef.current;
    if (mode !== 'vertical') return undefined;
    const scroller = verticalScrollerRef.current;
    const content = scroller?.firstElementChild;
    if (!scroller || !content) return undefined;
    let settleTimer = 0;
    let disposed = false;

    const restorePosition = () => {
      if (disposed || (pendingScrollRef.current !== target && verticalScrollAnchorRef.current !== target)) return;
      const panel = document.getElementById(`pg-${target}`);
      if (!panel) return;
      const panelTop = scroller.scrollTop + panel.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      scroller.scrollTop = Math.min(panelTop, maxScroll);
      const previousPagesReady = Array.from({ length: target + 1 }, (_, index) => {
        const previousPanel = document.getElementById(`pg-${index}`);
        return previousPanel?.querySelector('img')?.naturalWidth > 0 || !!previousPanel?.querySelector('[role="alert"]');
      }).every(Boolean);
      const targetAligned = Math.abs(panel.getBoundingClientRect().top - scroller.getBoundingClientRect().top) < 40;
      if (!previousPagesReady || (!targetAligned && scroller.scrollTop < maxScroll - 1)) {
        clearTimeout(settleTimer);
        settleTimer = window.setTimeout(restorePosition, 100);
        return;
      }
      clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        if (pendingScrollRef.current === target) pendingScrollRef.current = null;
        setRestoringVerticalPage(false);
      }, 220);
    };

    restorePosition();
    const observer = new ResizeObserver(restorePosition);
    observer.observe(content);
    return () => {
      disposed = true;
      clearTimeout(settleTimer);
      observer.disconnect();
    };
  }, [ch, mode]);

  const pageSources = ch?.pages;
  const pageFallbacks = ch?.pageFallbacks;
  const pageTransforms = ch?.pageTransforms;
  const imageReferer = ch?.imageReferer;
  const imageCookie = ch?.imageCookie || '';
  const onfChapterUrl = sourceId === 'onfmangas' && chapterUrl.startsWith('https://onfmangas.com/lector/') ? chapterUrl : '';
  const alternativeSourcesUrl = onfChapterUrl && knownMangaTitle
    ? `/explorar?${new URLSearchParams({ tab: 'mangas', q: knownMangaTitle, excludeSource: sourceId })}`
    : '';
  useEffect(() => {
    if (!pageSources?.length || chUrl !== chapterUrl) return;
    if (mode === 'vertical') return;
    if (!window.cytlex?.fetchImage) {
      let cancelled = false;
      const controller = new AbortController();
      const results = new Map();
      const cachedImages = new Array(pageSources.length);
      let cachedImageCount = 0;
      let cacheWritten = false;
      const prepareImage = async (src, blob) => {
        const objectUrl = URL.createObjectURL(blob);
        try {
          const image = new Image();
          image.src = objectUrl;
          await image.decode();
          if (cancelled || controller.signal.aborted) {
            URL.revokeObjectURL(objectUrl);
            return false;
          }
          saveResult(src, objectUrl);
          pageSources.forEach((pageSrc, index) => {
            if (pageSrc === src && !cachedImages[index]) { cachedImages[index] = blob; cachedImageCount += 1; }
          });
          if (!ch?.fromRecentCache && !ch?.fromOfflineDownload && !cacheWritten && cachedImageCount === pageSources.length) {
            cacheWritten = true;
            void writeRecentChapter(recentChapterKey, ch, cachedImages);
          }
          return true;
        } catch (error) {
          URL.revokeObjectURL(objectUrl);
          throw error;
        }
      };
      const saveResult = (src, value) => {
        const previous = results.get(src);
        if (typeof previous === 'string') URL.revokeObjectURL(previous);
        results.set(src, value);
        preloadedPagesRef.current.set(src, value);
      };
      const loadOne = async (src) => {
        const index = pageSources.indexOf(src);
        const transform = pageTransforms?.[index];
        const fallback = pageFallbacks?.[index];
        let failure;
        for (const candidate of fallback && fallback !== src ? [src, fallback] : [src]) {
          try {
            const blob = await fetchImageBlob(candidate, controller.signal, imageReferer, imageCookie);
            if (!blob || cancelled || controller.signal.aborted) return false;
            const image = await transformReaderImage(blob, transform);
            if (cancelled || controller.signal.aborted) return false;
            if (!await prepareImage(src, image)) return false;
            setPreloadRevision((revision) => revision + 1);
            return true;
          } catch (error) {
            if (cancelled || controller.signal.aborted) return false;
            failure = error;
          }
        }
        if (!cancelled) {
          saveResult(src, {
            failure,
            accessRejected: sourceId === 'onfmangas' && src.startsWith('https://onfmangas.com/') && failure?.status === 403
          });
          setPreloadRevision((revision) => revision + 1);
        }
        return false;
      };
      retryPreloadedPageRef.current = loadOne;

      const batchedPages = [];
      const seen = new Set();
      pageSources.forEach((src, index) => {
        if (!src || seen.has(src) || (!ch?.combinedImages && browserImageUrl(src, imageReferer) === src)) return;
        seen.add(src);
        batchedPages.push({ src, index, url: src, referer: imageReferer, cookie: imageCookie });
      });
      const directTransformPages = pageSources.filter((src, index) =>
        src && pageTransforms?.[index] && browserImageUrl(src, imageReferer) === src
      );

      if (batchedPages.length) {
        const loadBatches = async () => {
          const batches = [];
          const addBatches = (entries) => {
            for (let offset = 0; offset < entries.length; offset += 50) batches.push(entries.slice(offset, offset + 50));
          };
          if (ch?.combinedImages?.length) {
            addBatches(batchedPages.filter((entry) => entry.index < ch.combinedImages.length));
            addBatches(batchedPages.filter((entry) => entry.index >= ch.combinedImages.length));
          } else {
            addBatches(batchedPages);
          }
          const start = batches.findIndex((batch) => batch.some((entry) => entry.index >= pageRef.current.page));
          if (start > 0) batches.push(...batches.splice(0, start));
          let nextBatch = 0;
          const loadBatch = async (batch) => {
            const receiveImage = async ({ blob, error: failure }, resultIndex) => {
              const { src, index } = batch[resultIndex];
              if (cancelled || controller.signal.aborted) return;
              if (blob) {
                try {
                  const image = await transformReaderImage(blob, pageTransforms?.[index]);
                  if (!cancelled && !controller.signal.aborted) await prepareImage(src, image);
                } catch (error) {
                  saveResult(src, { failure: error });
                }
              } else {
                saveResult(src, {
                  failure,
                  accessRejected: sourceId === 'onfmangas' && src.startsWith('https://onfmangas.com/') && failure?.status === 403
                });
              }
              if (!cancelled) setPreloadRevision((revision) => revision + 1);
            };
            try {
              if (ch?.combinedImages?.length) {
                const remaining = [];
                await Promise.all(batch.map(async (entry, resultIndex) => {
                  if (entry.index >= ch.combinedImages.length) { remaining.push({ ...entry, resultIndex }); return; }
                  const blob = await ch.combinedImages[entry.index];
                  await receiveImage({ blob, error: blob ? null : new Error('No se pudo cargar el panel.') }, resultIndex);
                }));
                if (remaining.length) await fetchImageBlobBatch(remaining, controller.signal, (result, index) => receiveImage(result, remaining[index].resultIndex));
              } else {
                await fetchImageBlobBatch(batch, controller.signal, receiveImage);
              }
            } catch (error) {
              if (cancelled || controller.signal.aborted) return;
              for (const { src } of batch) if (!results.has(src)) saveResult(src, { failure: error });
            }
            for (let attempt = 1; attempt <= 2 && !cancelled; attempt += 1) {
              const failed = batch.flatMap((entry, resultIndex) => {
                const result = results.get(entry.src);
                return typeof result !== 'string' && ![400, 401, 403, 404].includes(result?.failure?.status)
                  ? [{ ...entry, resultIndex }] : [];
              });
              if (!failed.length) break;
              await new Promise((resolve) => setTimeout(resolve, attempt * 600));
              if (cancelled || controller.signal.aborted) return;
              try {
                const direct = failed.filter(({ url }) => browserImageUrl(url, imageReferer) === url);
                const proxied = failed.filter(({ url }) => browserImageUrl(url, imageReferer) !== url);
                await Promise.all(direct.map(({ src }) => loadOne(src)));
                if (proxied.length) await fetchImageBlobBatch(proxied, controller.signal, (result, index) => receiveImage(result, proxied[index].resultIndex));
              } catch (error) {
                if (cancelled || controller.signal.aborted) return;
                failed.forEach(({ src }) => { if (typeof results.get(src) !== 'string') saveResult(src, { failure: error }); });
              }
            }
            if (!cancelled) setPreloadRevision((revision) => revision + 1);
          };
          await Promise.all(Array.from({ length: Math.min(2, batches.length) }, async () => {
            while (!cancelled && nextBatch < batches.length) {
              const batch = batches[nextBatch++];
              await loadBatch(batch);
            }
          }));
        };
        void loadBatches();
      }
      for (const src of directTransformPages) void loadOne(src);

      return () => {
        cancelled = true;
        retryPreloadedPageRef.current = null;
        controller.abort();
        for (const [src, objectUrl] of results) {
          if (preloadedPagesRef.current.get(src) === objectUrl) preloadedPagesRef.current.delete(src);
          if (typeof objectUrl === 'string') URL.revokeObjectURL(objectUrl);
        }
      };
    }

    const start = Math.min(Math.max(pageRef.current.page, 0), pageSources.length - 1);
    const orderedPages = [...pageSources.slice(start), ...pageSources.slice(0, start)];
    const queue = [...new Set(orderedPages)].filter((src) => src && !preloadedPagesRef.current.has(src)
      && (window.cytlex?.fetchImage || pageTransforms?.[pageSources.indexOf(src)]));
    if (!queue.length) return;
    let cancelled = false;
    const controllers = new Set();
    const results = new Map();
    let checkOnfAccess = !!onfChapterUrl && queue[0].startsWith('https://onfmangas.com/')
      && browserImageUrl(queue[0], imageReferer) !== queue[0];
    let onfAccessRejected = false;
    const saveResult = (src, value) => {
      const previous = results.get(src);
      if (typeof previous === 'string') URL.revokeObjectURL(previous);
      results.set(src, value);
      preloadedPagesRef.current.set(src, value);
      setPreloadRevision((revision) => revision + 1);
    };
    const load = async (src) => {
      const pageIndex = pageSources.indexOf(src);
      const transform = pageTransforms?.[pageIndex];
      const usePreload = !!transform || browserImageUrl(src, imageReferer) !== src;
      const fallback = pageFallbacks?.[pageSources.indexOf(src)];
      const candidates = usePreload && fallback && fallback !== src ? [src, fallback] : [src];
      let accessRejected = false;
      let failure;
      let bestImage = null;
      let bestArea = -1;
      for (const candidate of candidates) {
        const isOnfImage = usePreload && !!onfChapterUrl && candidate.startsWith('https://onfmangas.com/');
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 14_000);
        controllers.add(controller);
        try {
          const image = await fetchImageBlob(candidate, controller.signal, imageReferer, imageCookie);
          if (cancelled) return false;
          if (image) {
            const displayImage = await transformReaderImage(image, transform);
            const size = candidates.length > 1 ? await imageSize(displayImage) : null;
            if (size === null || !size.small) {
              saveResult(src, URL.createObjectURL(displayImage));
              return true;
            }
            if (size.area > bestArea) {
              bestImage = displayImage;
              bestArea = size.area;
            }
          }
        } catch (error) {
          if (cancelled) return false;
          if (!accessRejected) failure = controller.signal.aborted
            ? new Error('La imagen no terminó de cargar a tiempo.')
            : error;
          if (isOnfImage && error?.status === 403) {
            accessRejected = true;
            failure = error;
          }
        } finally {
          clearTimeout(timeout);
          controllers.delete(controller);
        }
        if (cancelled) return false;
      }
      if (bestImage) {
        saveResult(src, URL.createObjectURL(bestImage));
        return true;
      }
      if (accessRejected) onfAccessRejected = true;
      if (usePreload) saveResult(src, { failure, accessRejected });
      return false;
    };
    retryPreloadedPageRef.current = load;

    let active = 0;
    const pump = () => {
      while (!cancelled && active < (checkOnfAccess ? 1 : 3) && queue.length) {
        const { page: currentPage, useDouble: showTwoPages } = pageRef.current;
        let nextIndex = queue.indexOf(pageSources[currentPage]);
        if (nextIndex === -1 && showTwoPages) nextIndex = queue.indexOf(pageSources[currentPage + 1]);
        if (nextIndex === -1 && onfAccessRejected) {
          nextIndex = queue.findIndex((src) => !src.startsWith('https://onfmangas.com/'));
          if (nextIndex === -1) break;
        }
        const [src] = queue.splice(Math.max(nextIndex, 0), 1);
        active += 1;
        load(src).finally(() => {
          checkOnfAccess = false;
          active -= 1;
          pump();
        });
      }
    };
    pumpPreloadedPagesRef.current = pump;
    pump();

    return () => {
      cancelled = true;
      retryPreloadedPageRef.current = null;
      pumpPreloadedPagesRef.current = null;
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
      for (const [src, objectUrl] of results) {
        if (preloadedPagesRef.current.get(src) === objectUrl) preloadedPagesRef.current.delete(src);
        if (typeof objectUrl === 'string') URL.revokeObjectURL(objectUrl);
      }
    };
  }, [pageSources, pageFallbacks, pageTransforms, imageReferer, imageCookie, chUrl, chapterUrl, onfChapterUrl, mode, mode === 'vertical' ? Math.floor(page / 4) : null]);

  useEffect(() => {
    pumpPreloadedPagesRef.current?.();
  }, [page, useDouble]);

  const panelImageProps = (src, index) => {
    const result = preloadedPagesRef.current.get(src);
    const verticalMode = mode === 'vertical';
    const forcePreload = !!ch?.combinedImages?.[index] || !!pageTransforms?.[index]
      || (!verticalMode && !window.cytlex?.fetchImage && browserImageUrl(src, imageReferer) !== src);
    return {
      forcePreload,
      imageTransform: pageTransforms?.[index],
      combinedImage: ch?.combinedImages?.[index],
      displaySrc: !verticalMode && typeof result === 'string' ? result : '',
      preloadFailed: !verticalMode && !!result && typeof result !== 'string',
      preloadError: !verticalMode && result?.failure ? sourceErrorMessage(result.failure, sourceName) : '',
      blockedChapterUrl: !verticalMode && result?.accessRejected ? onfChapterUrl : '',
      sourceName,
      alternativeSourcesUrl,
      fallbackSrc: pageFallbacks?.[index],
      imageReferer,
      imageCookie,
      onRetry: sourceId.startsWith('mangadex') || sourceId === 'onfmangas'
        ? retryChapterImages
        : mode !== 'vertical' && (forcePreload || browserImageUrl(src, imageReferer) !== src)
          ? () => retryPreloadedPageRef.current?.(src)
          : undefined
    };
  };
  const prefetchBrowserPage = (index) => {
    if (!paginated || window.cytlex?.fetchImage || pageTransforms?.[index]) return;
    const src = pageSources?.[index];
    if (!src || preloadedPagesRef.current.has(src) || browserImageUrl(src, imageReferer) !== src
      || browserPrefetchesRef.current.has(src)) return;

    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => browserPrefetchesRef.current.delete(src);
    browserPrefetchesRef.current.set(src, image);
    image.src = src;
    void image.decode().catch(() => {});
  };
  const markChapterImageReady = (index) => {
    if (chapterUrlKey(chUrl) !== chapterUrlKey(activeChapterUrlRef.current)) return;
    if (index === pageRef.current.page || (useDouble && index === pageRef.current.page + 1)) {
      setChapterImageReady(true);
      setChapterNavigationTarget((target) => (
        target && chapterUrlKey(target) === chapterUrlKey(activeChapterUrlRef.current) ? '' : target
      ));
    }
    const lastDisplayed = pageRef.current.page + (pageRef.current.useDouble && pageRef.current.page + 1 < pageSources.length ? 1 : 0);
    if (paginated && index === lastDisplayed) {
      const displayedCount = pageRef.current.useDouble ? 2 : 1;
      for (let shown = pageRef.current.page; shown < Math.min(pageSources.length, pageRef.current.page + displayedCount); shown += 1) {
        browserPrefetchesRef.current.delete(pageSources[shown]);
      }
      const count = pageRef.current.useDouble ? 2 : 1;
      for (let next = lastDisplayed + 1; next < Math.min(pageSources.length, lastDisplayed + 1 + count); next += 1) {
        prefetchBrowserPage(next);
      }
    }
  };

  useEffect(() => {
    if (detailBack === 'settings') return;
    if (!currentMangaUrl || adultExtensionDisabled) return;
    if (sourceId.startsWith('mangadex') && extensions.isInstalled(sourceId) && !window.cytlex?.httpGet) return;
    if (sourceId === 'leercapitulo' && (mangaTitleParam || api.peekDetail(currentMangaUrl, sourceId)?.title)) return;
    if (sourceId === 'mangaoni' && extensions.isInstalled(sourceId) && !window.cytlex?.httpGet) return;
    if (sourceId === 'komiwa' && extensions.isInstalled(sourceId) && !window.cytlex?.httpGet && mangaTitleParam) return;
    let alive = true;
    api.detail(currentMangaUrl, sourceId).then((value) => {
      if (alive) setMangaDetail({ key: mangaKey, value });
    }).catch(() => {});
    return () => { alive = false; };
  }, [adultExtensionDisabled, currentMangaUrl, detailBack, mangaKey, mangaTitleParam, sourceId]);

  const goPage = (p) => {
    if (useDouble) p = p - (p % 2);
    if (p < 0) p = 0;
    if (p > ch.pages.length - 1) p = ch.pages.length - 1;
    if (mode === 'vertical') {
      setVerticalEntryPage(p);
      verticalScrollAnchorRef.current = null;
      pendingScrollRef.current = null;
      setRestoringVerticalPage(false);
    }
    setPage(p);
    if (p !== page) {
      setInstantZoomReset(true);
      if (zoomResetFrame.current) cancelAnimationFrame(zoomResetFrame.current);
      zoomResetFrame.current = requestAnimationFrame(() => {
        zoomResetFrame.current = requestAnimationFrame(() => {
          setInstantZoomReset(false);
          zoomResetFrame.current = null;
        });
      });
      wheelZoomRef.current = 0;
      setWheelZoom(0);
      panRef.current = { x: 0, y: 0 };
      setPan(panRef.current);
    }
    if (mode === 'vertical') {
      requestAnimationFrame(() => document.getElementById(`pg-${p}`)?.scrollIntoView({ block: 'start' }));
    } else {
      scrollToTop();
    }
  };

  useEffect(() => {
    const scrollable = (el) => {
      if (!(el instanceof Element)) return false;
      if (el.closest('[data-scrollable]')) return true;
      const s = getComputedStyle(el);
      return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight;
    };
    const onWheel = (e) => {
      if (e.deltaY === 0) return;
      if (e.ctrlKey) {
        e.preventDefault();
        return;
      }
      const zoomable = mode === 'paginado' || mode === 'paginado-rtl';
      if (!zoomable) return;
      const stage = areaRef.current;
      const content = zoomContentRef.current;
      if (!stage || !content || !(e.target instanceof Element) || !stage.contains(e.target)) return;
      const zoomIn = e.deltaY < 0;
      const image = e.target.closest(pageImages);
      if (zoomIn) {
        if (scrollable(e.target)) return;
        if (!image) return;
      }
      const currentZoom = wheelZoomRef.current;
      const nextZoom = zoomIn
        ? Math.min(currentZoom + 10, Math.max(currentZoom, 150))
        : Math.max(currentZoom - 10, 0);
      if (nextZoom === currentZoom) return;
      const bounds = pageBounds(stage);
      if (!bounds) return;
      e.preventDefault();
      wheelZoomRef.current = nextZoom;
      panRef.current = nextZoom ? zoomPanAtPointer(stage, content, bounds, 1 + nextZoom / 100, e) : { x: 0, y: 0 };
      setPan(panRef.current);
      setWheelZoom(nextZoom);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [mode, ch]);

  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    const onKey = (e) => { if (e.key === 'Escape') setMenu(null); };
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const go = (url) => `/leer?u=${encodeURIComponent(url)}&m=${encodeURIComponent(currentMangaUrl)}&s=${encodeURIComponent(sourceId)}&t=${encodeURIComponent(mangaTitle)}${fromQS}${detailBackQS}`;

  const openPanelMenu = (e, url, label) => {
    e.preventDefault();
    if (!appWindow.canDownload()) return;
    setMenu({ x: e.clientX, y: e.clientY, url, label, displayedUrl: e.currentTarget.currentSrc });
  };

  const downloadPanel = async () => {
    const target = menu;
    setMenu(null);
    if (!target?.url) return;
    const result = await appWindow.downloadImage(target.url, `${ch.label} - ${target.label}`, async () => {
      const displayed = new URL(target.displayedUrl || target.url, window.location.href);
      if (displayed.protocol === 'blob:' || displayed.protocol === 'data:' || displayed.origin === window.location.origin) {
        const response = await fetch(displayed).catch(() => null);
        if (response?.ok) {
          const blob = await response.blob();
          if (blob.type.startsWith('image/')) return blob;
        }
      }
      return fetchImageBlob(target.url, undefined, ch.imageReferer, ch.imageCookie);
    });
    if (!result?.ok && !result?.canceled) toast({ title: result?.error || 'No se pudo descargar', variant: 'error' });
  };

  const allPages = useMemo(() => [...Array(ch?.pages?.length || 0).keys()], [ch?.pages?.length]);
  const pageOptions = useMemo(() => allPages
    .filter((index) => !useDouble || index % 2 === 0)
    .map((index) => ({
      value: index,
      label: useDouble && index + 1 < allPages.length ? `Páginas ${index + 1}-${index + 2}` : `Página ${index + 1}`
    })), [allPages, useDouble]);
  const chapterList = ch?.options?.length ? ch.options : detail?.chapters;
  const chapterOptions = useMemo(() => chapterList?.length ? chapterList : [{ title: ch?.label || 'Capítulo', url: chapterUrl }], [chapterList, ch?.label, chapterUrl]);
  const oldestFirst = useMemo(() => chapterOrder.get(mangaUrl), [mangaUrl]);
  const ascendingChapterOptions = useMemo(() => chapterOptions
    .map((option, index) => ({ option, index, number: chapterOptionNumber(option) }))
    .sort((a, b) => {
      const aMissing = Number.isNaN(a.number);
      const bMissing = Number.isNaN(b.number);
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
      if (!aMissing && a.number !== b.number) return a.number - b.number;
      return a.index - b.index;
    })
    .map(({ option }) => option), [chapterOptions]);
  const chapterDropdownOptions = useMemo(() => ascendingChapterOptions.map((option) => ({
    value: option.url,
    label: chapterOptionLabel(option),
    buttonLabel: chapterOptionLabel(option).replace(/^Capítulo\s+/i, 'Cap. ')
  })), [ascendingChapterOptions]);
  const orderedChapterOptions = useMemo(() => chapterOptions
    .map((option, index) => ({ option, index, number: chapterOptionNumber(option) }))
    .sort((a, b) => {
      const aMissing = Number.isNaN(a.number);
      const bMissing = Number.isNaN(b.number);
      if (aMissing !== bMissing) return (aMissing ? 1 : -1) * (oldestFirst ? 1 : -1);
      if (!aMissing && a.number !== b.number) return (a.number - b.number) * (oldestFirst ? 1 : -1);
      return a.index - b.index;
    })
    .map(({ option }) => option), [chapterOptions, oldestFirst]);
  const routeChapterText = chapterNumberFromUrl(chapterUrl);
  const routeChapterNumber = chapterNumberFrom(routeChapterText);
  const exactChapterIndex = useMemo(() => orderedChapterOptions.findIndex((option) => chapterUrlKey(option.url) === chapterUrlKey(chapterUrl)), [orderedChapterOptions, chapterUrl]);
  const routeNumberIndex = useMemo(() => Number.isFinite(routeChapterNumber)
    ? orderedChapterOptions.findIndex((option) => chapterOptionNumber(option) === routeChapterNumber)
    : -1, [orderedChapterOptions, routeChapterNumber]);
  const currentChapterNumbers = useMemo(() => [
    routeChapterNumber,
    chapterNumberFrom(ch?.label),
    chapterNumberFrom(ch?.number),
  ].filter(Number.isFinite), [routeChapterNumber, ch?.label, ch?.number]);
  const currentChapterLabel = chapterLabelKey(ch?.label);
  const chapterIndex = useMemo(() => exactChapterIndex >= 0
    ? exactChapterIndex
    : routeNumberIndex >= 0
      ? routeNumberIndex
    : orderedChapterOptions.findIndex((option) => {
      if (currentChapterLabel && chapterLabelKey(option.title) === currentChapterLabel) return true;
      const optionNumber = chapterOptionNumber(option);
      return currentChapterNumbers.includes(optionNumber);
    }), [routeNumberIndex, exactChapterIndex, orderedChapterOptions, currentChapterLabel, currentChapterNumbers]);
  const selectedChapterUrl = chapterIndex >= 0 ? orderedChapterOptions[chapterIndex].url : chapterUrl;
  const chapterPlaceholder = Number.isFinite(routeChapterNumber)
    ? `${t('Capítulo')} ${routeChapterText}`
    : ch?.label && !/&[a-zd#]+;/i.test(ch.label) ? ch.label : t('Capítulo');
  const olderChapterIndex = oldestFirst ? chapterIndex - 1 : chapterIndex + 1;
  const newerChapterIndex = oldestFirst ? chapterIndex + 1 : chapterIndex - 1;
  const previousOption = chapterIndex >= 0 ? orderedChapterOptions[olderChapterIndex] : null;
  const nextOption = chapterIndex >= 0 ? orderedChapterOptions[newerChapterIndex] : null;
  const chapterPositionUnknown = chapterIndex < 0 || !chapterList?.length;
  const previousChapter = chapterPositionUnknown || previousOption ? (ch?.prev?.url ? ch.prev : previousOption) : null;
  const nextChapter = chapterPositionUnknown || nextOption ? (ch?.next?.url ? ch.next : nextOption) : null;
  const navigateToChapter = (url, forward, showNotice = true) => {
    const target = orderedChapterOptions.find((option) => chapterUrlKey(option.url) === chapterUrlKey(url));
    const currentLabel = (chapterIndex >= 0 ? chapterOptionLabel(orderedChapterOptions[chapterIndex]) : '') || ch?.label || t('Capítulo actual');
    const targetLabel = target ? chapterOptionLabel(target) : t('Capítulo');
    const axis = mode === 'vertical' ? 'y' : 'x';
    const direction = axis === 'y' ? (forward ? 1 : -1) : (forward ? (rtl ? -1 : 1) : (rtl ? 1 : -1));
    const transition = { from: currentLabel, to: targetLabel, axis, direction, enabled: false };
    if (chapterNoticeTimerRef.current) clearTimeout(chapterNoticeTimerRef.current);
    setChapterNavigationTarget(url);
    setChapterInterstitial(null);
    setChapterNotice(showNotice ? transition : null);
    chapterTransitionRef.current = { ...transition, url };
    setChapterTransition(transition);
    navigate(go(url));
  };

  const requestChapterChange = (url, forward, target) => {
    if (!url) return;
    if (chapterInterstitial) {
      if (forward === chapterInterstitial.forward) continueChapterInterstitial();
      else cancelChapterInterstitial();
      return;
    }
    const lastPageIndex = (ch?.pages?.length || 1) - 1;
    const displayedPage = useDouble ? Math.min(page + 1, lastPageIndex) : page;
    const atBoundary = !!ch && chUrl === chapterUrl && !err && (paginated
      ? forward
        ? displayedPage >= lastPageIndex
        : page <= 0
      : forward
        ? verticalAtEnd
        : (verticalScrollerRef.current?.scrollTop || 0) <= 1);
    if (!atBoundary) {
      navigateToChapter(url, forward);
      return;
    }
    const from = (chapterIndex >= 0 ? chapterOptionLabel(orderedChapterOptions[chapterIndex]) : '') || ch?.label || t('Capítulo actual');
    const option = orderedChapterOptions.find((item) => chapterUrlKey(item.url) === chapterUrlKey(url));
    setChapterInterstitial({ from, to: option ? chapterOptionLabel(option) : chapterOptionLabel(target) || t('Capítulo'), url, forward });
  };

  const continueChapterInterstitial = () => {
    if (!chapterInterstitial) return;
    navigateToChapter(chapterInterstitial.url, chapterInterstitial.forward, false);
  };

  const cancelChapterInterstitial = () => setChapterInterstitial(null);

  const handleChapterArrow = (forward) => {
    const chapter = forward ? nextChapter : previousChapter;
    if (chapter?.url) requestChapterChange(chapter.url, forward, chapter);
  };

  useEffect(() => {
    if (!hasLoadedChapterRef.current || !chUrl || chapterUrlKey(chUrl) === chapterUrlKey(chapterUrl)) return;
    if (chapterTransitionRef.current?.url && chapterUrlKey(chapterTransitionRef.current.url) === chapterUrlKey(chapterUrl)) return;
    const fromIndex = orderedChapterOptions.findIndex((option) => chapterUrlKey(option.url) === chapterUrlKey(chUrl));
    const toIndex = orderedChapterOptions.findIndex((option) => chapterUrlKey(option.url) === chapterUrlKey(chapterUrl));
    const forward = fromIndex >= 0 && toIndex >= 0
      ? (toIndex - fromIndex) * (oldestFirst ? 1 : -1) > 0
      : true;
    const axis = mode === 'vertical' ? 'y' : 'x';
    const direction = axis === 'y' ? (forward ? 1 : -1) : (forward ? (rtl ? -1 : 1) : (rtl ? 1 : -1));
    const transition = {
      from: chapterOptionLabel(orderedChapterOptions[fromIndex]) || ch?.label || t('Capítulo actual'),
      to: chapterOptionLabel(orderedChapterOptions[toIndex]) || t('Capítulo'),
      axis,
      direction,
      enabled: false,
    };
    if (chapterNoticeTimerRef.current) clearTimeout(chapterNoticeTimerRef.current);
    setChapterNotice(transition);
    chapterTransitionRef.current = { ...transition, url: chapterUrl };
    setChapterTransition(transition);
  }, [chapterUrl, ch?.label, chUrl, mode, oldestFirst, orderedChapterOptions, rtl, t]);

  const chapterMotionVariants = {
    initial: ({ axis, direction, enabled }) => !enabled
      ? { transform: 'translate3d(0, 0, 0)', opacity: 1 }
      : reduceMotion
      ? { transform: 'translate3d(0, 0, 0)', opacity: 0.55 }
      : { transform: axis === 'x' ? `translate3d(${direction * 100}%, 0, 0)` : `translate3d(0, ${direction * 100}%, 0)`, opacity: 0.86 },
    animate: ({ enabled }) => ({
      transform: 'translate3d(0, 0, 0)',
      opacity: 1,
      transition: { duration: enabled ? (reduceMotion ? 0.12 : 0.26) : 0, ease: [0.77, 0, 0.175, 1] },
    }),
    exit: ({ axis, direction, enabled }) => !enabled
      ? { transform: 'translate3d(0, 0, 0)', opacity: 1, transition: { duration: 0 } }
      : reduceMotion
      ? { transform: 'translate3d(0, 0, 0)', opacity: 0 }
      : { transform: axis === 'x' ? `translate3d(${-direction * 100}%, 0, 0)` : `translate3d(0, ${-direction * 100}%, 0)`, opacity: 0.86, transition: { duration: 0.26, ease: [0.77, 0, 0.175, 1] } },
  };

  const navigateReading = (direction, allowChapterChange) => {
    const forward = rtl ? direction < 0 : direction > 0;
    if (chapterInterstitial) {
      if (forward === chapterInterstitial.forward) continueChapterInterstitial();
      else cancelChapterInterstitial();
      return;
    }
    const chapter = forward ? nextChapter : previousChapter;
    if (paginated) {
      const nextPage = page + (forward ? 1 : -1) * (useDouble ? 2 : 1);
      if (nextPage >= 0 && nextPage < ch.pages.length) {
        goPage(nextPage);
        return;
      }
    } else {
      const scroller = verticalScrollerRef.current;
      if (scroller && (forward ? !verticalAtEnd : scroller.scrollTop > 1)) {
        scroller.scrollBy({ top: direction * 600 });
        return;
      }
    }
    if (allowChapterChange && chapter?.url) requestChapterChange(chapter.url, forward, chapter);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || menu || document.querySelector('[aria-haspopup="listbox"][aria-expanded="true"]')) return;
      if (e.key === 'Escape' && chapterUrl) {
        e.preventDefault();
        if (chapterInterstitial) {
          cancelChapterInterstitial();
          return;
        }
        goBack();
        return;
      }
      if (!ch || chUrl !== chapterUrl || err || adultExtensionDisabled) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateReading(e.key === 'ArrowRight' ? 1 : -1, true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (adultExtensionDisabled) {
    return (
      <EmptyState
        face="（・_・）"
        tone="prompt"
        title="Extensión desactivada"
        description={t('Activa «Mostrar extensiones +18» en Ajustes > Extensiones para volver a usarla.')}
        action={<Button onClick={() => navigate('/ajustes')}>{t('Ir a Ajustes')}</Button>}
      />
    );
  }
  if (!chapterUrl)
    return <EmptyState face="¯\\_(ツ)_/¯" title="Sin capítulo seleccionado." />;
  const chapterReady = !!ch && chUrl === chapterUrl && !err;
  const lastDisplayedPage = ch ? (useDouble ? Math.min(page + 1, ch.pages.length - 1) : page) : 0;
  const showPreviousChapterArrow = paginated && chapterReady && !chapterTransition && !chapterInterstitial && page <= 0 && !!previousChapter?.url;
  const showNextChapterArrow = paginated && chapterReady && !chapterTransition && !chapterInterstitial && !!ch && lastDisplayedPage >= ch.pages.length - 1 && !!nextChapter?.url;
  const verticalZoom = 1 + wheelZoom / 100;
  const detailInset = Math.max(12, Math.round(16 * scale));
  const readerBackOffsetY = Math.round((Number.parseFloat(px(38, scale, 34)) - Number.parseFloat(px(36, scale, 30))) / 2 - 4);
  const selectorStyle = { height: 'var(--reader-control-height)', gap: 4, paddingInline: '14px' };
  const selectorClass = 'rounded-xl bg-[color:var(--reader-control-bg)] font-medium tabular-nums hover:bg-[color:var(--reader-control-active)] aria-expanded:bg-[color:var(--reader-control-active)]';
  const selectorMenuClass = 'inset-x-0 top-full w-full rounded-xl shadow-lg';
  const chapterArrowClass = 'h-full w-7 shrink-0 rounded-none bg-[color:var(--reader-arrow-bg)] text-foreground transition-colors hover:bg-[color:var(--reader-control-hover)] disabled:opacity-30 focus-visible:z-10 focus-visible:ring-inset active:scale-100';

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 select-none flex-col overflow-hidden">
      <header
        className="relative z-20 grid shrink-0 grid-cols-1 items-center gap-x-3 gap-y-0 border-b border-border bg-card px-2 py-1 [--reader-control-height:2.5rem] md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:px-3 md:py-0 md:[--reader-control-height:var(--reader-control-height-desktop)]"
        style={{
          '--reader-control-height-desktop': px(34, scale, 28),
          minHeight: px(38, scale, 34),
          '--reader-control-bg': 'color-mix(in srgb, hsl(var(--secondary)), hsl(var(--card)) 25%)',
          '--reader-control-active': 'color-mix(in srgb, hsl(var(--secondary)), hsl(var(--primary)) 8%)',
          '--reader-arrow-bg': 'color-mix(in srgb, var(--reader-control-active), black 8%)',
          '--reader-control-hover': 'color-mix(in srgb, var(--reader-control-active), black 13%)',
        }}
      >
        <h1
          className="reader-back-title relative col-start-1 row-start-1 flex min-w-0 items-center justify-between gap-1 pr-10 md:pr-0"
          title={mangaTitle}
          style={{ '--reader-detail-inset': `${detailInset}px`, '--reader-back-offset-y': `${readerBackOffsetY}px` }}
        >
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3 min-w-0 w-fit max-w-full justify-start hover:bg-transparent hover:text-foreground"
            title={t('Volver al detalle')}
            aria-label={`Volver al detalle de ${mangaTitle}`}
            onClick={goBack}
            style={{
              height: px(36, scale, 30),
              fontSize: fontPx(14, scale, 12),
              paddingLeft: px(8, scale, 6),
              paddingRight: px(8, scale, 6)
            }}
          >
            <span className="flex min-w-0 items-center gap-1">
              <ChevronLeft className="shrink-0" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
              <span className="min-w-0 truncate font-display font-semibold tracking-tight">{mangaTitle}</span>
            </span>
          </Button>
        </h1>

        <fieldset
          aria-label={t('Controles de lectura')}
          disabled={!chapterReady || !!chapterTransition || chUrl !== chapterUrl}
          className="col-start-1 row-start-2 mx-auto grid w-full min-w-0 max-w-[31rem] grid-cols-2 gap-1.5 disabled:opacity-60 min-[420px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1.55fr)_minmax(0,1fr)] md:col-start-2 md:row-start-1 md:w-[31rem] md:gap-2"
        >
          <Dropdown
            className="col-start-1 row-start-2 min-[420px]:col-span-1 min-[420px]:row-start-1"
            menuClassName={selectorMenuClass}
            buttonClassName={selectorClass}
            buttonStyle={selectorStyle}
            value={mode}
            onChange={(m) => {
              if (m === mode) return;
              if (m === 'vertical' || mode === 'vertical') {
                wheelZoomRef.current = 0;
                setWheelZoom(0);
                panRef.current = { x: 0, y: 0 };
                setPan(panRef.current);
              }
              if (m === 'vertical') {
                setVerticalEntryPage(page);
                pendingScrollRef.current = page;
                verticalScrollAnchorRef.current = page;
                setRestoringVerticalPage(true);
              } else {
                pendingScrollRef.current = null;
                verticalScrollAnchorRef.current = null;
                setRestoringVerticalPage(false);
                if (doublePage) setPage(page - (page % 2));
              }
              setMode(m);
              try {
                const map = JSON.parse(localStorage.getItem('cytlex:readerModeByManga') || '{}');
                map[currentMangaUrl] = m;
                localStorage.setItem('cytlex:readerModeByManga', JSON.stringify(map));
              } catch {}
            }}
            ariaLabel="Tipo de lectura"
            options={[
              { value: 'vertical', label: 'Vertical' },
              { value: 'paginado', label: 'Paginado (ID)' },
              { value: 'paginado-rtl', label: 'Paginado (DI)' }
            ]}
          />
          <div className="col-span-2 col-start-1 row-start-1 flex h-[var(--reader-control-height)] min-w-0 items-center rounded-xl border border-border bg-[color:var(--reader-control-bg)] min-[420px]:col-span-1 min-[420px]:col-start-2 min-[420px]:row-start-1">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className={cn(chapterArrowClass, 'rounded-l-xl border-r border-border/70')}
              title={t('Capítulo anterior')}
              aria-label={t('Capítulo anterior')}
              disabled={!previousChapter?.url}
              onClick={() => { if (previousChapter?.url) requestChapterChange(previousChapter.url, false, previousChapter); }}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Dropdown
              className="min-w-0 flex-1"
              menuClassName={selectorMenuClass}
              buttonClassName="rounded-none border-0 bg-transparent font-medium tabular-nums hover:bg-[color:var(--reader-control-active)] aria-expanded:bg-[color:var(--reader-control-active)] focus-visible:ring-inset"
              buttonStyle={{ ...selectorStyle, height: 'calc(var(--reader-control-height) - 2px)' }}
              value={selectedChapterUrl}
              placeholder={chapterIndex < 0 ? chapterPlaceholder : ''}
              onChange={(url) => {
                if (url === selectedChapterUrl) return;
                const targetIndex = orderedChapterOptions.findIndex((option) => chapterUrlKey(option.url) === chapterUrlKey(url));
                const forward = targetIndex >= 0 && chapterIndex >= 0
                  ? (targetIndex - chapterIndex) * (oldestFirst ? 1 : -1) > 0
                  : true;
                navigateToChapter(url, forward);
              }}
              ariaLabel="Capítulo"
              options={chapterDropdownOptions}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className={cn(chapterArrowClass, 'rounded-r-xl border-l border-border/70')}
              title={t('Capítulo siguiente')}
              aria-label={t('Capítulo siguiente')}
              disabled={!nextChapter?.url}
              onClick={() => { if (nextChapter?.url) requestChapterChange(nextChapter.url, true, nextChapter); }}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Dropdown
            className="col-start-2 row-start-2 min-[420px]:col-start-3 min-[420px]:row-start-1"
            menuClassName={selectorMenuClass}
            buttonClassName={selectorClass}
            buttonStyle={selectorStyle}
            value={page}
            placeholder="Página"
            onChange={goPage}
            ariaLabel="Página"
            options={pageOptions}
          />
        </fieldset>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="absolute right-2 top-1 z-10 size-9 shrink-0 hover:bg-transparent hover:text-foreground md:static md:col-start-3 md:row-start-1 md:justify-self-end"
          title={isReaderFullscreen ? t('Salir de pantalla completa') : t('Entrar en pantalla completa')}
          aria-label={isReaderFullscreen ? t('Salir de pantalla completa') : t('Entrar en pantalla completa')}
          aria-pressed={isReaderFullscreen}
          onClick={toggleReaderFullscreen}
        >
          {isReaderFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
        </Button>
      </header>

      <div className={cn('relative min-h-0 min-w-0 flex-1 overflow-hidden', (chapterTransition || chUrl !== chapterUrl) && 'pointer-events-none')}>
      <AnimatePresence initial={false} mode="wait" custom={chapterTransition || { axis: mode === 'vertical' ? 'y' : 'x', direction: 1, enabled: false }}>
      <motion.div
        key={err ? `error:${chapterUrl}` : ch ? chUrl : 'loading-chapter'}
        custom={chapterTransition || { axis: mode === 'vertical' ? 'y' : 'x', direction: 1, enabled: false }}
        variants={chapterMotionVariants}
        initial={chapterTransition ? 'initial' : false}
        animate="animate"
        exit="exit"
        onAnimationComplete={() => {
          if (!chapterTransition || chapterUrlKey(chUrl) !== chapterUrlKey(chapterTransitionRef.current?.url)) return;
          chapterTransitionRef.current = null;
          setChapterTransition(null);
          if (chapterNoticeTimerRef.current) clearTimeout(chapterNoticeTimerRef.current);
          chapterNoticeTimerRef.current = setTimeout(() => {
            setChapterNotice(null);
            chapterNoticeTimerRef.current = null;
          }, 2000);
        }}
        className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
      >
      {err ? (
        <EmptyState
          face="（╯°□°）╯︵ ┻━┻"
          tone="error"
          title={t('No se pudo cargar el capítulo')}
          description={err}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {alternativeSourcesUrl && (
                <Link to={alternativeSourcesUrl} className={buttonVariants()}>{t('Buscar otras fuentes')}</Link>
              )}
              {onfChapterUrl && <OnfChapterLink href={onfChapterUrl} />}
              <Button onClick={() => { setErr(''); setRetryTick((t) => t + 1); }}>{t('Reintentar')}</Button>
              <Button variant="secondary" onClick={goBack}>{t('Volver al detalle')}</Button>
            </div>
          }
        />
      ) : !ch || chUrl !== chapterUrl ? (
        <div className="min-h-0 flex-1" />
      ) : mode === 'vertical' ? (
        <div
          id="reader-vertical-scroll"
          ref={verticalScrollerRef}
          className="min-h-0 flex-1 overflow-auto overscroll-contain md:p-3"
          onScroll={handleVerticalScroll}
          onClick={(e) => {
            if (e.detail > 1) {
              clearTimeout(verticalClickTimerRef.current);
              verticalClickTimerRef.current = null;
              return;
            }
            if (menu) return;
            const { left, width } = e.currentTarget.getBoundingClientRect();
            const direction = e.clientX < left + width / 2 ? -1 : 1;
            clearTimeout(verticalClickTimerRef.current);
            verticalClickTimerRef.current = setTimeout(() => {
              verticalClickTimerRef.current = null;
              navigateReading(direction, true);
            }, 250);
          }}
          onWheel={() => {
            verticalScrollAnchorRef.current = null;
            pendingScrollRef.current = null;
            setRestoringVerticalPage(false);
          }}
          onTouchStart={() => {
            verticalScrollAnchorRef.current = null;
            pendingScrollRef.current = null;
            setRestoringVerticalPage(false);
          }}
          onPointerDown={() => {
            verticalScrollAnchorRef.current = null;
            pendingScrollRef.current = null;
            setRestoringVerticalPage(false);
          }}
          onKeyDown={(event) => {
            if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) {
              verticalScrollAnchorRef.current = null;
              pendingScrollRef.current = null;
              setRestoringVerticalPage(false);
            }
          }}
        >
          <div
            className="mx-auto w-[var(--vertical-mobile-width)] md:w-[var(--vertical-desktop-width)]"
            onDoubleClick={(e) => {
              clearTimeout(verticalClickTimerRef.current);
              verticalClickTimerRef.current = null;
              toggleVerticalZoomAtPointer(e);
            }}
            style={{
              '--vertical-mobile-width': `${100 * verticalZoom}%`,
              '--vertical-desktop-width': `${scalePct * verticalZoom}%`,
            }}
          >
            {ch.pages.map((src, i) => (
              <ReaderPanel
                key={`${i}:${src}`}
                id={`pg-${i}`}
                src={src}
                {...panelImageProps(src, i)}
                alt={`Página ${i + 1}`}
                loading={i === verticalEntryPage || restoringVerticalPage && i < verticalEntryPage ? 'eager' : 'lazy'}
                onContextMenu={(e, url) => openPanelMenu(e, url, `Página ${i + 1}`)}
                onLoaded={() => {
                  markChapterImageReady(i);
                  if (pendingScrollRef.current === i) {
                    requestAnimationFrame(() => {
                      const scroller = verticalScrollerRef.current;
                      const panel = document.getElementById(`pg-${i}`);
                      if (!scroller || !panel || pendingScrollRef.current !== i) return;
                      scroller.scrollTop += panel.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
                    });
                  }
                  if (i === ch.pages.length - 1) requestAnimationFrame(updateVerticalEnd);
                }}
                wrapperClassName="w-full md:mb-2.5"
                placeholderStyle={{ minHeight: px(120, scale, 100) }}
                imageClassName="w-full block mx-auto"
              />
            ))}
          </div>
        </div>
      ) : (
        <div
          ref={areaRef}
          className="relative min-h-0 w-full flex-1 touch-manipulation overflow-hidden"
          onClick={(e) => {
            if (didDragRef.current || menu) return;
            if (e.target instanceof Element && e.target.closest('button, a, [role="alert"]')) return;
            if (e.shiftKey) {
              if (e.target instanceof Element && e.target.closest(pageImages)) toggleZoomAtPointer(e);
              return;
            }
            const { left, width } = e.currentTarget.getBoundingClientRect();
            const direction = e.clientX < left + width / 2 ? -1 : 1;
            navigateReading(direction, true);
          }}
          onPointerDown={(e) => {
            didDragRef.current = false;
            if (wheelZoomRef.current <= 0 || e.pointerType !== 'mouse' || e.button !== 0 || e.shiftKey) return;
            if (!(e.target instanceof Element) || !e.target.closest(pageImages)) return;
            const content = zoomContentRef.current;
            if (content) {
              const style = getComputedStyle(content);
              const matrix = new DOMMatrixReadOnly(style.transform);
              const visibleZoom = Math.max(0, (matrix.a - 1) * 100);
              wheelZoomRef.current = visibleZoom;
              setWheelZoom(visibleZoom);
              panRef.current = { x: matrix.e, y: matrix.f };
              setPan(panRef.current);
            }
            dragRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, pan: panRef.current };
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
          }}
          onPointerMove={(e) => {
            const drag = dragRef.current;
            const stage = areaRef.current;
            const content = zoomContentRef.current;
            if (!drag || drag.pointerId !== e.pointerId || !stage || !content) return;
            if (!didDragRef.current && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
            didDragRef.current = true;
            const bounds = pageBounds(stage);
            if (!bounds || !stage.clientWidth) return;
            const viewport = stage.getBoundingClientRect();
            const cssZoom = viewport.width / stage.clientWidth;
            if (!cssZoom) return;
            const rendered = content.getBoundingClientRect();
            const currentX = (rendered.left + rendered.right - viewport.left - viewport.right) / 2;
            const currentY = (rendered.top + rendered.bottom - viewport.top - viewport.bottom) / 2;
            const deltaX = drag.pan.x * cssZoom + e.clientX - drag.x - currentX;
            const deltaY = drag.pan.y * cssZoom + e.clientY - drag.y - currentY;
            panRef.current = {
              x: (currentX + clampPagePan(deltaX, bounds.left, bounds.right, viewport.left, viewport.right)) / cssZoom,
              y: (currentY + clampPagePan(deltaY, bounds.top, bounds.bottom, viewport.top, viewport.bottom)) / cssZoom,
            };
            setPan(panRef.current);
          }}
          onPointerUp={(e) => {
            if (dragRef.current?.pointerId !== e.pointerId) return;
            dragRef.current = null;
            setDragging(false);
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          }}
          onPointerCancel={() => { dragRef.current = null; setDragging(false); }}
        >
          <div
            ref={zoomContentRef}
            className="absolute inset-0 flex items-center justify-center"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${1 + wheelZoom / 100})`,
              transition: dragging || instantZoomReset ? 'none' : 'transform 140ms ease-out',
              willChange: wheelZoom ? 'transform' : 'auto'
            }}
          >
           {useDouble ? (
             <div className="flex h-full min-h-0 w-full items-center justify-center overflow-hidden">
               {(() => {
                 const hasSecond = page + 1 < ch.pages.length;
                 const indices = hasSecond ? (rtl ? [page + 1, page] : [page, page + 1]) : [page];
                 return indices.map((idx) => {
                   const src = ch.pages[idx];
                   if (!src) return null;
                   return (
                     <ReaderPanel
                       key={`${idx}:${src}`}
                       src={src}
                       {...panelImageProps(src, idx)}
                       alt={`Página ${idx + 1}`}
                       onLoaded={() => markChapterImageReady(idx)}
                       onContextMenu={(e, url) => openPanelMenu(e, url, `Página ${idx + 1}`)}
                       wrapperClassName="grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] h-full min-h-0 min-w-0 flex-1"
                       imageClassName={cn('block max-h-full max-w-full object-contain', wheelZoom > 0 && (dragging ? 'cursor-grabbing' : 'cursor-grab'))}
                     />
                   );
                 });
               })()}
             </div>
           ) : (
              <ReaderPanel
                key={`${page}:${ch.pages[page]}`}
                src={ch.pages[page]}
                {...panelImageProps(ch.pages[page], page)}
                alt={`Página ${page + 1}`}
                onLoaded={() => markChapterImageReady(page)}
                onContextMenu={(e, url) => openPanelMenu(e, url, `Página ${page + 1}`)}
                wrapperClassName="grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] h-full min-h-0 w-full"
                imageClassName={cn('block max-h-full max-w-full object-contain', wheelZoom > 0 && (dragging ? 'cursor-grabbing' : 'cursor-grab'))}
               />
           )}
          </div>
        </div>
      )}
      </motion.div>
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {chapterInterstitial && (
          <motion.div
            key="chapter-interstitial-page"
            initial={{
              opacity: 0,
              transform: reduceMotion ? 'translate3d(0, 0, 0)' : 'translate3d(0, 12px, 0)'
            }}
            animate={{
              opacity: 1,
              transform: 'translate3d(0, 0, 0)',
              transition: { duration: reduceMotion ? 0.12 : 0.22, ease: [0.23, 1, 0.32, 1] }
            }}
            exit={{
              opacity: 0,
              transform: reduceMotion ? 'translate3d(0, 0, 0)' : 'translate3d(0, 12px, 0)',
              transition: { duration: reduceMotion ? 0.12 : 0.22, ease: [0.23, 1, 0.32, 1] }
            }}
            className="absolute inset-0 z-10 grid place-items-center bg-background px-5"
            aria-live="polite"
          >
            <button
              type="button"
              aria-label={t('Volver al panel actual')}
              onClick={cancelChapterInterstitial}
              className={cn(
                'absolute inset-y-0 z-0 w-1/2 cursor-default bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                chapterInterstitial.forward ? 'left-0' : 'right-0'
              )}
            />
            <button
              type="button"
              aria-label={t(chapterInterstitial.forward ? 'Capítulo siguiente' : 'Capítulo anterior')}
              onClick={continueChapterInterstitial}
              className={cn(
                'absolute inset-y-0 z-0 w-1/2 cursor-default bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                chapterInterstitial.forward ? 'right-0' : 'left-0'
              )}
            />
            <div className="pointer-events-none relative z-10 flex w-full max-w-2xl flex-col items-center gap-5 px-2 text-center md:gap-7">
              <p className="text-sm font-medium text-muted-foreground">
                {t(chapterInterstitial.forward ? 'Avanzando al siguiente capítulo' : 'Volviendo al capítulo anterior')}
              </p>
              <div className="flex w-full items-center justify-center gap-2 md:gap-4">
                <motion.p
                  initial={{ opacity: 0, transform: reduceMotion ? 'translate3d(0, 0, 0)' : 'translate3d(-8px, 0, 0)' }}
                  animate={{ opacity: 1, transform: 'translate3d(0, 0, 0)', transition: { duration: 0.2, delay: reduceMotion ? 0 : 0.04, ease: [0.23, 1, 0.32, 1] } }}
                  className={cn(
                    'min-w-0 flex-1 break-words text-right text-xl font-semibold md:text-3xl',
                    chapterInterstitial.forward ? 'text-muted-foreground' : 'text-foreground'
                  )}
                >
                  {chapterInterstitial.forward ? chapterInterstitial.from : chapterInterstitial.to}
                </motion.p>
                <motion.div
                  initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.85 }}
                  animate={{ opacity: 1, scale: 1, transition: { duration: 0.16, delay: reduceMotion ? 0 : 0.08, ease: [0.23, 1, 0.32, 1] } }}
                  className="shrink-0 text-muted-foreground/70"
                >
                  {chapterInterstitial.forward
                    ? <ChevronRight aria-hidden="true" className="h-5 w-5 md:h-6 md:w-6" />
                    : <ChevronLeft aria-hidden="true" className="h-5 w-5 md:h-6 md:w-6" />}
                </motion.div>
                <motion.p
                  initial={{ opacity: 0, transform: reduceMotion ? 'translate3d(0, 0, 0)' : 'translate3d(8px, 0, 0)' }}
                  animate={{ opacity: 1, transform: 'translate3d(0, 0, 0)', transition: { duration: 0.2, delay: reduceMotion ? 0 : 0.12, ease: [0.23, 1, 0.32, 1] } }}
                  className={cn(
                    'min-w-0 flex-1 break-words text-left text-xl font-bold md:text-3xl',
                    chapterInterstitial.forward ? 'text-foreground' : 'text-muted-foreground'
                  )}
                >
                  {chapterInterstitial.forward ? chapterInterstitial.to : chapterInterstitial.from}
                </motion.p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {(!ch || chUrl !== chapterUrl || !chapterImageReady || chapterNavigationTarget) && !err && (
        <div role="status" aria-label={t('Cargando capítulo')} className="absolute inset-0 z-10 grid place-items-center bg-background">
          <ReaderLoadingAnimation />
        </div>
      )}
      <AnimatePresence initial={false}>
        {chapterNotice && !err && ch && (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-3">
            <motion.div
              key="chapter-transition-notice"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.18 } }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.24 } }}
              className="flex max-w-full items-center gap-2 rounded-full border border-border/80 bg-card/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-lg backdrop-blur-sm"
              aria-live="polite"
            >
              <span className="min-w-0 truncate opacity-75">{chapterNotice.from}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
              <span className="min-w-0 truncate">{chapterNotice.to}</span>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {showPreviousChapterArrow && (
        <div className="pointer-events-none absolute inset-y-0 left-2 z-30 flex items-center md:left-0">
          <div className="relative z-10 flex items-center">
            <button
              type="button"
              onClick={() => handleChapterArrow(false)}
              aria-label={t('Capítulo anterior')}
              title={t('Capítulo anterior')}
              className="reader-chapter-arrow pointer-events-auto grid h-11 w-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-white shadow-none transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 [touch-action:manipulation] md:h-10 md:w-9 md:rounded-none"
            >
              <ChevronLeft
                aria-hidden="true"
                stroke="white"
                strokeWidth={2.5}
                className="reader-chapter-arrow-icon h-5 w-5"
                style={{ '--reader-arrow-shift': '-2.5px', filter: 'drop-shadow(0 0 1.25px rgba(0,0,0,1)) drop-shadow(0 1px 1.5px rgba(0,0,0,.9))' }}
              />
            </button>
          </div>
        </div>
      )}
      {showNextChapterArrow && (
        <div className="pointer-events-none absolute inset-y-0 right-2 z-30 flex items-center md:right-0">
          <div className="relative z-10 flex items-center">
            <button
              type="button"
              onClick={() => handleChapterArrow(true)}
              aria-label={t('Capítulo siguiente')}
              title={t('Capítulo siguiente')}
              className="reader-chapter-arrow pointer-events-auto grid h-11 w-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-white shadow-none transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 [touch-action:manipulation] md:h-10 md:w-9 md:rounded-none"
            >
              <ChevronRight
                aria-hidden="true"
                stroke="white"
                strokeWidth={2.5}
                className="reader-chapter-arrow-icon reader-chapter-arrow-icon--next h-5 w-5"
                style={{ '--reader-arrow-shift': '2.5px', filter: 'drop-shadow(0 0 1.25px rgba(0,0,0,1)) drop-shadow(0 1px 1.5px rgba(0,0,0,.9))' }}
              />
            </button>
          </div>
        </div>
      )}
      </div>

       {menu && (
         <div
           className="fixed z-50"
          style={{
            left: Math.min(menu.x, window.innerWidth - Number.parseInt(px(196, scale, 160), 10)),
            top: Math.min(menu.y, window.innerHeight - Number.parseInt(px(56, scale, 46), 10))
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="rounded-lg border border-border bg-card p-1 shadow-2xl" style={{ minWidth: px(188, scale, 154) }}>
            <button
              type="button"
              onClick={downloadPanel}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent"
            >
              <Download className="w-4 h-4" />
              Descargar panel
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

