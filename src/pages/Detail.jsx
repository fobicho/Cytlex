import { MigrationSources } from '../components/MigrationSources.jsx';
import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, Play, Star, ChevronDown, ChevronsDown, ChevronsUp, ArrowUp, ArrowDown, AlertTriangle, BookOpen, Check, CheckCheck, Puzzle, Link2, ArrowRightLeft, Crosshair, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';
import { isMangaCover, lib, mangaSourceUrl, storedCoverThumbnail } from '../lib/library.js';
import { progress } from '../lib/progress.js';
import { reconcileMihonProgress } from '../lib/mihonProgress.js';
import { extensions, isExtensionAllowed, isSourceConfigured, isUnavailableMangaSource } from '../lib/extensions.js';
import { getLibraryCover, getSearchCover, hasLibraryCoverLoaded, markLibraryCoverLoaded, persistAvailableLibraryCover, preloadLibraryCover } from '../lib/covers.js';
import { chapterOrder, detailScroll, recallCover, recallMangaPreview, sourceCatalogState } from '../lib/searchState.js';
import { chapterIndex } from '../lib/chapterIndex.js';
import { reconcileChapterProgress } from '../lib/mangaMigration.js';
import { cn } from '../lib/utils.js';
import { useScale, px, fontPx } from '../lib/useScale.js';
import { useResponsiveCoverSize } from '../lib/useResponsiveCoverSize.js';
import { useLibraryCover } from '../lib/useLibraryCover.js';
import { getSourceIconResult, preloadSourceIcon } from '../components/SourceBadge.jsx';
import { Button } from '../components/ui/button.jsx';
import { Badge } from '../components/ui/badge.jsx';
import { EmptyState } from '../components/ui/empty-state.jsx';
import { Dialog } from '../components/ui/dialog.jsx';
import { Skeleton } from '../components/ui/skeleton.jsx';
import { Dropdown } from '../components/ui/dropdown.jsx';
import { useToast } from '../components/Toast.jsx';
import AniListPanel from '../components/AniListPanel.jsx';
import ComickPanel from '../components/ComickPanel.jsx';
import KanpaiPanel from '../components/KanpaiPanel.jsx';
import { TrackingProviderLogo } from '../components/TrackingProviderLogo.jsx';
import { settings } from '../lib/settings.js';
import { consumeBrowserAuthError, session } from '../lib/session.js';
import { comickSession, consumeComickAuthError } from '../lib/comickSession.js';
import { consumeKanpaiAuthError, kanpaiSession } from '../lib/kanpaiSession.js';
import { tracking } from '../lib/tracking.js';
import { browserImageUrl, sourceErrorMessage } from '../lib/browserHttp.js';
import Catalog from './Catalog.jsx';
import { useI18n } from '../lib/i18n.js';
import { enterReaderFullscreen } from '../lib/readerFullscreen.js';

const SYNOPSIS_CONTROL_SIZE = 24;
const SYNOPSIS_CONTROL_GAP = 4;
const COVER_BASE = 160;
const FIRST_CHAPTERS = 48;
const ACTIVE_DETAIL_CACHE_PREFIX = 'cytlex:active-detail:v2:';
const ACTIVE_DETAIL_CACHE_INDEX = 'cytlex:active-detail-index:v2';
const LEGACY_ACTIVE_DETAIL_CACHE = 'cytlex:active-detail:v1';
const ACTIVE_DETAIL_CACHE_TTL = 24 * 60 * 60 * 1000;
const ACTIVE_DETAIL_CACHE_LIMIT = 1_500_000;
const ACTIVE_DETAIL_CACHE_TOTAL_LIMIT = 1_800_000;
const ACTIVE_DETAIL_CACHE_COUNT = 10;
const TRACKING_PICKER_RETURN_KEY = 'cytlex:tracking-picker-return:v1';
const DETAIL_STATUS_ES = {
  ongoing: 'En curso',
  releasing: 'En publicación',
  completed: 'Finalizado',
  finished: 'Finalizado',
  hiatus: 'En pausa',
  'on hiatus': 'En pausa',
  'not yet released': 'Sin publicar',
  cancelled: 'Cancelado',
  canceled: 'Cancelado',
};
const DETAIL_GENRE_ES = {
  action: 'Acción',
  adventure: 'Aventura',
  comedy: 'Comedia',
  drama: 'Drama',
  fantasy: 'Fantasía',
  horror: 'Terror',
  'mahou shoujo': 'Chica mágica',
  music: 'Música',
  mystery: 'Misterio',
  psychological: 'Psicológico',
  'sci-fi': 'Ciencia ficción',
  'slice of life': 'Recuentos de la vida',
  sports: 'Deportes',
  supernatural: 'Sobrenatural',
  thriller: 'Suspenso',
  tragedy: 'Tragedia',
};

function localizeDetailLabel(value, translations, language, t) {
  const label = String(value || '').trim();
  const translated = translations[label.toLocaleLowerCase('en')] || label;
  return language === 'es' ? translated : t(translated);
}

async function readTrackingServices() {
  const [aniListStatus, comickStatus, kanpaiStatus] = await Promise.all([
    session.status().catch(() => ({ connected: false })),
    Promise.resolve(comickSession.status()),
    Promise.resolve(kanpaiSession.status())
  ]);
  return { anilist: !!aniListStatus.connected, comick: !!comickStatus.connected, kanpaiwiki: !!kanpaiStatus.connected };
}

function readLinkedTrackingProviders(mangaUrl, sourceId) {
  const link = tracking.get(mangaUrl, sourceId) || {};
  return [
    link.id && 'anilist',
    link.comickId && 'comick',
    link.kanpaiId && 'kanpaiwiki'
  ].filter(Boolean);
}

const activeDetailStorageKey = (key) => `${ACTIVE_DETAIL_CACHE_PREFIX}${encodeURIComponent(key)}`;
const activeDetailCacheIndex = () => {
  try {
    const index = JSON.parse(sessionStorage.getItem(ACTIVE_DETAIL_CACHE_INDEX) || '[]');
    return Array.isArray(index) ? index.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
};

function readActiveDetail(key) {
  try {
    const storageKey = activeDetailStorageKey(key);
    let raw = sessionStorage.getItem(storageKey);
    if (!raw) {
      const legacy = JSON.parse(sessionStorage.getItem(LEGACY_ACTIVE_DETAIL_CACHE) || 'null');
      if (legacy?.key === key) {
        raw = JSON.stringify(legacy);
        sessionStorage.setItem(storageKey, raw);
        sessionStorage.removeItem(LEGACY_ACTIVE_DETAIL_CACHE);
      }
    }
    const cached = JSON.parse(raw || 'null');
    if (cached?.key !== key || Date.now() - cached.at < 0 || Date.now() - cached.at > ACTIVE_DETAIL_CACHE_TTL || !cached.value?.chapters?.length) {
      sessionStorage.removeItem(storageKey);
      return null;
    }
    const index = activeDetailCacheIndex().filter((entry) => entry !== key && sessionStorage.getItem(activeDetailStorageKey(entry)));
    index.push(key);
    while (index.length > ACTIVE_DETAIL_CACHE_COUNT) sessionStorage.removeItem(activeDetailStorageKey(index.shift()));
    sessionStorage.setItem(ACTIVE_DETAIL_CACHE_INDEX, JSON.stringify(index));
    return cached.value;
  } catch {
    return null;
  }
}

function writeActiveDetail(key, value) {
  if (!value?.chapters?.length) return;
  try {
    const cached = JSON.stringify({ key, at: Date.now(), value });
    if (cached.length > ACTIVE_DETAIL_CACHE_LIMIT) return;
    const legacyRaw = sessionStorage.getItem(LEGACY_ACTIVE_DETAIL_CACHE);
    const legacy = JSON.parse(legacyRaw || 'null');
    const index = activeDetailCacheIndex()
      .filter((entry) => entry !== key && sessionStorage.getItem(activeDetailStorageKey(entry)));
    if (legacy?.key !== key && Date.now() - legacy?.at >= 0 && Date.now() - legacy?.at <= ACTIVE_DETAIL_CACHE_TTL && legacy.value?.chapters?.length && legacyRaw.length <= ACTIVE_DETAIL_CACHE_LIMIT) {
      sessionStorage.setItem(activeDetailStorageKey(legacy.key), legacyRaw);
      if (!index.includes(legacy.key)) index.push(legacy.key);
    }
    sessionStorage.removeItem(LEGACY_ACTIVE_DETAIL_CACHE);
    index.push(key);
    let total = index.reduce((size, entry) => size + (entry === key
      ? cached.length
      : sessionStorage.getItem(activeDetailStorageKey(entry))?.length || 0), 0);
    while (index.length > 1 && (index.length > ACTIVE_DETAIL_CACHE_COUNT
      || total + JSON.stringify(index).length > ACTIVE_DETAIL_CACHE_TOTAL_LIMIT)) {
      const removed = index.shift();
      total -= removed === key ? cached.length : sessionStorage.getItem(activeDetailStorageKey(removed))?.length || 0;
      sessionStorage.removeItem(activeDetailStorageKey(removed));
    }
    sessionStorage.setItem(activeDetailStorageKey(key), cached);
    sessionStorage.setItem(ACTIVE_DETAIL_CACHE_INDEX, JSON.stringify(index));
  } catch {}
}

function DetailBackBar({ onBack, scale }) {
  const { t } = useI18n();
  const inset = px(16, scale, 12);
  return (
    <div className="sticky top-0 z-20 flex shrink-0 items-center border-b border-border/70 bg-sidebar" style={{ minHeight: px(38, scale, 34), marginLeft: `-${inset}`, marginRight: 'calc(-1 * var(--detail-right-padding, 15px))', paddingLeft: inset, paddingRight: inset, marginBottom: px(12, scale, 10) }}>
      <Button size="sm" variant="ghost" className="subroute-back-button -ml-3 text-muted-foreground hover:bg-transparent hover:text-foreground" onClick={(event) => { event.currentTarget.blur(); onBack(); }} style={{ height: px(36, scale, 30), fontSize: fontPx(14, scale, 12), paddingLeft: px(8, scale, 6), paddingRight: px(8, scale, 6) }}>
        <ChevronLeft className="mr-1" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} /> {t('Volver')}
      </Button>
    </div>
  );
}
const CHAPTER_ACTION_HOVER = 'chapter-action-hover rounded-none hover:bg-transparent hover:text-foreground active:font-bold transition-[opacity,color]';
const compareChapterGroups = new Intl.Collator('es', { sensitivity: 'base', numeric: true }).compare;
const compareChapterDates = new Intl.Collator('es', { numeric: true }).compare;

function saveDetailScroll(mangaUrl) {
  const main = document.querySelector('main');
  if (main) detailScroll.set(mangaUrl, main.scrollTop);
}

function formatChapterDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

const norm = (value) => String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
const chapterNum = (chapter) => {
  const explicitNumber = chapter?.number ?? chapter?.chapterNumber;
  if (explicitNumber != null && String(explicitNumber).trim() !== '' && Number.isFinite(Number(explicitNumber))) {
    return Number(explicitNumber);
  }
  const match = String(chapter?.title || '').match(/-?\d+(?:[.,]\d+)?/);
  return match ? Number(match[0].replace(',', '.')) : NaN;
};
const chapterButtonTitle = (chapter) => {
  const title = String(chapter?.title || '').trim();
  if (/^(?:tomo|volumen|volume)\b/i.test(title)) return title;
  const explicitNumber = chapter?.number ?? chapter?.chapterNumber;
  const match = title.match(/(?:cap[ií]tulo|chapter)\s*#?\s*(-?\d+(?:[.,]\d+)?)/i)
    || title.match(/-?\d+(?:[.,]\d+)?/);
  const number = explicitNumber != null && String(explicitNumber).trim() !== '' && Number.isFinite(Number(explicitNumber))
    ? String(explicitNumber)
    : match?.[1] || match?.[0];
  return number ? `Capítulo ${number}` : title;
};
const byNumber = (a, b, direction = 1) => {
  const na = chapterNum(a);
  const nb = chapterNum(b);
  if (Number.isNaN(na) !== Number.isNaN(nb)) return (Number.isNaN(na) ? 1 : -1) * direction;
  if (!Number.isNaN(na) && na !== nb) return (na - nb) * direction;
  const groupOrder = compareChapterGroups(a.group || '', b.group || '');
  if (groupOrder) return groupOrder * direction;
  return compareChapterDates(a.date, b.date) * direction;
};

function SourceLine({ sourceId, manifest, scale, iconFailed = false }) {
  const m = manifest || extensions.manifest(sourceId);
  const [failed, setFailed] = useState(iconFailed);
  const [loaded, setLoaded] = useState(false);
  return (
    <span className="inline-flex max-w-full min-w-0 items-center leading-none text-muted-foreground" style={{ gap: px(6, scale, 4), fontSize: fontPx(12, scale, 10) }}>
      <span aria-hidden="true" className="relative grid place-items-center overflow-hidden shrink-0 bg-secondary text-secondary-foreground" style={{ width: px(20, scale, 16), height: px(20, scale, 16), borderRadius: px(12, scale, 9) }}>
        <span className={cn('font-bold', loaded && !failed && m.icon && 'opacity-0')} style={{ fontSize: fontPx(9, scale, 8) }}>
          {(m.name?.[0] || '?').toUpperCase()}
        </span>
        {m.icon && !failed && (
          <img
            src={m.icon}
            alt=""
            loading="eager"
            fetchPriority="high"
            decoding="sync"
            className="absolute inset-0 w-full h-full object-cover"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        )}
      </span>
      <span className="min-w-0 truncate flex items-center self-stretch">{m.name}</span>
    </span>
  );
}

function DuplicateRow({ cover, fallbackCover = '', mangaUrl, title, author, sourceId, scale, coverScale = 1, selected, selectable, onSelect }) {
  const validCover = isMangaCover(cover, mangaUrl) ? cover : '';
  const validFallbackCover = isMangaCover(fallbackCover, mangaUrl) ? fallbackCover : '';
  const [coverFailed, setCoverFailed] = useState(false);
  const displayedCover = coverFailed ? validFallbackCover : validCover || validFallbackCover;
  const coverImage = useLibraryCover(displayedCover, { eager: true });
  return (
    <div className={cn('flex items-start', selected && selectable && 'rounded-lg bg-accent/50')} style={{ gap: px(12, scale, 9) }}>
      {selectable && (
        <input
          type="radio"
          name="duplicate-entry"
          checked={selected}
          onChange={onSelect}
          aria-label={`Reemplazar ${title}`}
          style={{ accentColor: 'hsl(var(--primary))', flexShrink: 0 }}
        />
      )}
      <div ref={coverImage.ref} aria-hidden="true" className="manga-cover-corners aspect-[5/7] shrink-0 overflow-hidden rounded-sm border border-border/50 bg-muted/50" style={{ width: px(128 * coverScale, scale, 80) }}>
        {coverImage.src && (
          <img
            src={coverImage.src}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
            onLoad={coverImage.onLoad}
            onError={() => {
              if (!coverFailed && validCover && validFallbackCover && validCover !== validFallbackCover) setCoverFailed(true);
              else coverImage.onError();
            }}
          />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-semibold leading-snug line-clamp-2" style={{ fontSize: fontPx(18, scale, 15) }}>{title}</div>
        {author && <div className="text-muted-foreground truncate" style={{ marginTop: px(3, scale, 2), fontSize: fontPx(12, scale, 10) }}>{author}</div>}
        <div style={{ marginTop: px(6, scale, 4) }}>
          <SourceLine key={sourceId} sourceId={sourceId} scale={scale} />
        </div>
      </div>
    </div>
  );
}

function queryUrl(loc) {
  return new URLSearchParams(loc.search).get('u') || '';
}

function querySourceId(loc) {
  return new URLSearchParams(loc.search).get('s') || 'leercapitulo';
}

function backToFor(loc) {
  const params = new URLSearchParams(loc.search);
  const back = params.get('back');
  if (back?.startsWith('/explorar?') || back?.startsWith('/manga?')) return back;
  const from = params.get('from');
  if (from === 'resultados') return `/resultados?s=${encodeURIComponent(params.get('s') || 'leercapitulo')}`;
  if (from === 'fuentes') return `/explorar?tab=fuentes&source=${encodeURIComponent(params.get('s') || '')}`;
  return from === 'explorar' ? '/explorar' : '/biblioteca';
}

const ChapterRow = memo(function ChapterRow({
  chapter, sourceId, mangaUrl, mangaTitle, fromParam, readerBackParam,
  chapterIndex, highlighted, chapterJumping, scale, language, t, chapterRefs, setMarkBefore, onProgressChange
}) {
  const [cap, setCap] = useState(() => progress.get(chapter.url, sourceId));
  useEffect(() => progress.subscribeEntry(chapter.url, sourceId, () => {
    setCap(progress.get(chapter.url, sourceId));
  }), [chapter.url, sourceId]);

  const read = !!cap?.read;
  const inCourse = !read && cap && Number.isInteger(cap.page) && cap.page > 0;
  const markRead = () => {
    progress.markRead(chapter.url, sourceId, cap?.total || 0, mangaUrl);
    onProgressChange(chapterIndex, true);
  };
  const markUnread = () => {
    progress.markUnread(chapter.url, sourceId, mangaUrl);
    onProgressChange(chapterIndex, false);
  };

  return (
    <Link
      ref={(element) => {
        if (element) chapterRefs.current.set(chapter.url, element);
        else chapterRefs.current.delete(chapter.url);
      }}
      className={cn(
        'group relative flex items-center gap-2 rounded-md border border-border/50 bg-card px-3 pr-1 py-1.5 hover:bg-accent/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        highlighted && 'cx-chapter-pulse',
        read && 'opacity-45 hover:opacity-70'
      )}
      style={{ contentVisibility: chapterJumping ? 'visible' : 'auto', containIntrinsicBlockSize: `auto ${Math.round(64 * scale)}px`, minHeight: `${Math.round(52 * scale)}px` }}
      onClick={(e) => {
        e.currentTarget.blur();
        saveDetailScroll(mangaUrl);
        if (settings.get().readerFullscreenOnChapter && !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          enterReaderFullscreen();
        }
      }}
      to={`/leer?u=${encodeURIComponent(chapter.url)}&m=${encodeURIComponent(mangaUrl)}&s=${encodeURIComponent(sourceId)}&t=${encodeURIComponent(mangaTitle)}&from=${fromParam}${readerBackParam}`}
    >
      <span className="flex-1 min-w-0">
        <span className="block font-semibold truncate" style={{ fontSize: fontPx(15, scale) }}>
          {chapter.title}
        </span>
        <span
          className="chapter-date block text-muted-foreground"
          style={{ fontSize: fontPx(13, scale), lineHeight: `${Math.round(20 * scale)}px`, minHeight: `${Math.round(20 * scale)}px` }}
        >
          {formatChapterDate(chapter.date)}
          {chapter.group ? ` · ${chapter.group}` : ''}
          {inCourse && Number.isInteger(cap.total) && cap.total > 0
            ? ` · ${language === 'en' ? 'p.' : 'pág.'} ${cap.page + 1}/${cap.total}`
            : ''}
        </span>
      </span>
      <span className="shrink-0 grid grid-cols-[auto_auto] items-center gap-0.5">
        <span className="relative">
          <button
            type="button"
            title={t('Marcar todos los anteriores como leídos')}
            aria-label={t('Marcar anteriores a {title} como leídos', { title: chapter.title })}
            className={cn('flex size-8 shrink-0 items-center justify-center gap-0 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:size-11 max-md:opacity-100', CHAPTER_ACTION_HOVER)}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMarkBefore({ chapter }); }}
          >
            <CheckCheck className="w-4 h-4" />
            <ChevronDown className="w-3.5 h-3.5 ml-0.5" />
          </button>
        </span>
        {read ? (
          <span
            role="button"
            tabIndex={0}
            title={t('Marcar como no leído')}
            aria-label={t('Marcar {title} como no leído', { title: chapter.title })}
            className={cn('flex size-8 shrink-0 items-center justify-center text-primary max-md:size-11', CHAPTER_ACTION_HOVER)}
            style={{ fontSize: fontPx(13, scale) }}
            onClick={(e) => { e.preventDefault(); markUnread(); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); markUnread(); }
            }}
          >
            <span className="relative inline-grid h-4 w-4 place-items-center">
              <CheckCheck className="h-4 w-4" />
              <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px rotate-45 bg-current" />
            </span>
          </span>
        ) : (
          <span
            role="button"
            tabIndex={0}
            title={t('Marcar como leído')}
            aria-label={t('Marcar {title} como leído', { title: chapter.title })}
            className={cn('flex size-8 shrink-0 items-center justify-center text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:size-11 max-md:opacity-100', CHAPTER_ACTION_HOVER)}
            style={{ fontSize: fontPx(13, scale) }}
            onClick={(e) => { e.preventDefault(); markRead(); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); markRead(); }
            }}
          >
            <CheckCheck className="w-4 h-4" />
          </span>
        )}
      </span>
    </Link>
  );
});

const ChapterList = memo(function ChapterList({
  chapters, renderedChapterCount, chaptersPerRow, highlightedChapter, scale,
  sourceId, mangaUrl, mangaTitle, fromParam, readerBackParam, language, t,
  chapterOrderIndex, chapterRefs, chapterJumping, setMarkBefore, onProgressChange
}) {
  return (
    <div
      className={cn('chapter-list', chaptersPerRow > 1 ? 'grid gap-2 max-md:flex max-md:flex-col' : 'flex flex-col gap-2', chaptersPerRow === 3 && 'chapter-grid-three')}
      style={chaptersPerRow > 1 ? { gridTemplateColumns: `repeat(${chaptersPerRow}, minmax(0, 1fr))` } : undefined}
    >
      {chapters.slice(0, renderedChapterCount).map((chapter) => (
        <ChapterRow
          key={chapter.url}
          chapter={chapter}
          chapterIndex={chapterOrderIndex.get(chapter.url) ?? -1}
          chapterJumping={chapterJumping}
          sourceId={sourceId}
          mangaUrl={mangaUrl}
          mangaTitle={mangaTitle}
          fromParam={fromParam}
          readerBackParam={readerBackParam}
          highlighted={highlightedChapter === chapter.url}
          scale={scale}
          language={language}
          t={t}
          chapterRefs={chapterRefs}
          setMarkBefore={setMarkBefore}
          onProgressChange={onProgressChange}
        />
      ))}
    </div>
  );
});

const Detail = memo(function Detail({ locationOverride, active, activeRef }) {
  const { language, t } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const loc = locationOverride;
  const mangaUrl = queryUrl(loc);
  const sourceId = querySourceId(loc);
  const sourceManifest = extensions.manifest(sourceId);
  const sourceName = sourceManifest?.name;
  const backTo = backToFor(loc);
  const fromParam = new URLSearchParams(loc.search).get('from') || 'biblioteca';
  const routeParams = new URLSearchParams(loc.search);
  const readerBackParam = routeParams.get('back') ? `&back=${encodeURIComponent(backTo)}` : '';
  const migrationSearchMode = routeParams.get('migrationSearch') === '1';
  const migrationSearchTargets = (routeParams.get('migrationTargets') || '').split(',').filter(Boolean);
  const migrationSearchQuery = routeParams.get('migrationQuery') || '';
  const migrationSearchId = routeParams.get('migrationSearchId') || '';
  const migrationSearchRoute = `${loc.pathname}${loc.search}`;
  const migrationReturnParams = new URLSearchParams(loc.search);
  migrationReturnParams.delete('migrationSearch');
  migrationReturnParams.delete('migrationTargets');
  migrationReturnParams.delete('migrationQuery');
  migrationReturnParams.delete('migrationSearchId');
  const migrationReturnTo = `${loc.pathname}?${migrationReturnParams}`;
  const migrationCatalogParams = new URLSearchParams({
    tab: 'mangas',
    q: migrationSearchQuery,
    migrationFrom: mangaUrl,
    migrationSource: sourceId,
    migrationTargets: migrationSearchTargets.join(','),
    migrationSearchId
  });
  useEffect(() => {
    if (fromParam === 'fuentes') sourceCatalogState.requestRestore();
  }, [fromParam]);
  const sourceAvailable = extensions.isInstalled(sourceId);
  const [showAdultExtensions, setShowAdultExtensions] = useState(() => !!settings.get().showAdultExtensions);
  const [coverSetting, setCoverSetting] = useState(() => settings.get().coverSize);
  const duplicateCoverScale = useResponsiveCoverSize(coverSetting) / 160;
  const adultExtensionDisabled = !isExtensionAllowed(extensions.manifest(sourceId), showAdultExtensions);
  const detailKey = `${sourceId}|${mangaUrl}`;
  const activeDetailKey = `${sourceId}|${sourceManifest?.version || '0'}|${mangaUrl}`;
  const [detailState, setDetailState] = useState(() => ({
    key: detailKey,
    data: api.peekDetail(mangaUrl, sourceId)
      || api.peekStaleDetail(mangaUrl, sourceId)
      || readActiveDetail(activeDetailKey)
  }));
  const sourceIconKey = `${detailKey}|${sourceManifest?.icon || ''}`;
  const [sourceIconState, setSourceIconState] = useState({ key: '', failed: false });
  const preloadedSourceIcon = getSourceIconResult(sourceManifest?.icon);
  const sourceIconFailed = preloadedSourceIcon === false
    || (sourceIconState.key === sourceIconKey && sourceIconState.failed);
  useEffect(() => {
    if (!active || !sourceManifest?.icon) return undefined;
    let cancelled = false;
    preloadSourceIcon(sourceManifest.icon).then((loaded) => {
      if (!cancelled) setSourceIconState({ key: sourceIconKey, failed: !loaded });
    });
    return () => { cancelled = true; };
  }, [active, sourceIconKey, sourceManifest?.icon]);
  const d = detailState.key === detailKey ? detailState.data : api.peekStaleDetail(mangaUrl, sourceId);
  const [err, setErr] = useState('');
  const [detailRetry, setDetailRetry] = useState(0);
  const [fav, setFav] = useState(false);
  const [refreshingDetail, setRefreshingDetail] = useState(false);
  const [asc, setAsc] = useState(() => chapterOrder.get(mangaUrl));
  const [groupFilter, setGroupFilter] = useState(() => {
    try {
      const map = JSON.parse(localStorage.getItem('cytlex:groupFilterByManga') || '{}');
      return map[`${sourceId}|${mangaUrl}`] || 'all';
    } catch { return 'all'; }
  });
  const [chapterSort, setChapterSort] = useState('chapter');
  const [chaptersPerRow, setChaptersPerRow] = useState(() => {
    try {
      const map = JSON.parse(localStorage.getItem('cytlex:chaptersPerRowByManga') || '{}');
      if (map[mangaUrl]) return map[mangaUrl];
    } catch {}
    const v = settings.get().chaptersPerRow;
    return [1, 2, 3].includes(v) ? v : 1;
  });
  const chapterWindowKey = [detailKey, groupFilter, chapterSort, asc, chaptersPerRow].join('|');
  const [chapterWindow, setChapterWindow] = useState({ key: '', count: 0 });
  const initialChapterCount = (d?.chapters?.length || 0) >= 500
    ? Math.ceil(d.chapters.length / 2)
    : (d?.chapters?.length || 0);
  const visibleChapterCount = chapterWindow.key === chapterWindowKey ? chapterWindow.count : initialChapterCount;
  const [chapterListReadyKey, setChapterListReadyKey] = useState('');
  const renderedChapterCount = chapterListReadyKey === detailKey
    ? visibleChapterCount : Math.min(visibleChapterCount, FIRST_CHAPTERS);
  const [dup, setDup] = useState(null);
  const [replacingDuplicate, setReplacingDuplicate] = useState(false);
  const [duplicateReplaceError, setDuplicateReplaceError] = useState('');
  const [migration, setMigration] = useState(null);
  const [catPick, setCatPick] = useState(null);
  const catMenuRef = useRef(null);
  const catPopupRef = useRef(null);
  const categoryListRef = useRef(null);
  const [categoryScroll, setCategoryScroll] = useState({ above: false, below: false });
  const coverRef = useRef(null);
  const synRef = useRef(null);
  const metadataRef = useRef(null);
  const [synopsisSize, setSynopsisSize] = useState(null);
  const [animate, setAnimate] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [progressTick, setProgressTick] = useState(0);
  const progressRevision = progress.revision();
  const [coverTick, setCoverTick] = useState(0);
  const [markBefore, setMarkBefore] = useState(null);
  const [pendingChapterJump, setPendingChapterJump] = useState('');
  const [highlightedChapter, setHighlightedChapter] = useState('');
  const chapterRefs = useRef(new Map());
  const chapterHighlightTimer = useRef(null);
  const chapterScrollFrame = useRef(null);
  const chapterScrollCleanup = useRef(null);
  const chapterJumpContext = useRef(null);
  const [trackingPickerOpen, setTrackingPickerOpen] = useState(false);
  const [trackingServices, setTrackingServices] = useState(null);
  const [linkedTrackingProviders, setLinkedTrackingProviders] = useState(() => readLinkedTrackingProviders(mangaUrl, sourceId));
  const [trackingFlowBusy, setTrackingFlowBusy] = useState(false);
  const [trackingConnectBusy, setTrackingConnectBusy] = useState('');
  const [trackingConnectError, setTrackingConnectError] = useState('');
  const [aniListOpen, setAniListOpen] = useState(false);
  const [comickOpen, setComickOpen] = useState(false);
  const [kanpaiOpen, setKanpaiOpen] = useState(false);
  const [anilistCover, setAnilistCover] = useState(() => !!settings.get().anilistCover);
  const [comickCover, setComickCover] = useState(() => !!settings.get().comickCover);
  const [kanpaiCover, setKanpaiCover] = useState(() => !!settings.get().kanpaiCover);


  const applyTrackingServices = useCallback((services, forcePicker = false) => {
    setTrackingServices(services);
    const connected = Object.keys(services).filter((provider) => services[provider]);
    if (!forcePicker && connected.length === 1) {
      setTrackingPickerOpen(false);
      setAniListOpen(connected[0] === 'anilist');
      setComickOpen(connected[0] === 'comick');
      setKanpaiOpen(connected[0] === 'kanpaiwiki');
      return;
    }
    setAniListOpen(false);
    setComickOpen(false);
    setKanpaiOpen(false);
    setTrackingPickerOpen(true);
  }, []);

  const openTrackingFlow = useCallback(async () => {
    setTrackingFlowBusy(true);
    setTrackingConnectError('');
    const linkedProviders = readLinkedTrackingProviders(mangaUrl, sourceId);
    setLinkedTrackingProviders(linkedProviders);
    try {
      if (linkedProviders.length === 1) {
        const [provider] = linkedProviders;
        setTrackingPickerOpen(false);
        setAniListOpen(provider === 'anilist');
        setComickOpen(provider === 'comick');
        setKanpaiOpen(provider === 'kanpaiwiki');
        return;
      }
      applyTrackingServices(await readTrackingServices(), linkedProviders.length > 1);
    } catch (error) {
      applyTrackingServices({ anilist: false, comick: false, kanpaiwiki: false }, linkedProviders.length > 1);
      setTrackingConnectError(String(error?.message || error));
    } finally {
      setTrackingFlowBusy(false);
    }
  }, [applyTrackingServices, mangaUrl, sourceId]);

  useEffect(() => {
    let pending;
    try {
      pending = JSON.parse(window.sessionStorage.getItem(TRACKING_PICKER_RETURN_KEY) || 'null');
      if (pending) window.sessionStorage.removeItem(TRACKING_PICKER_RETURN_KEY);
    } catch {
      return;
    }
    const currentPath = `${window.location.pathname}${window.location.search}`;
    const pendingAge = Date.now() - Number(pending?.createdAt);
    if (!pending || pending.path !== currentPath || !Number.isFinite(pendingAge) || pendingAge < 0 || pendingAge > 30 * 60_000) return;
    setTrackingConnectError(pending.provider === 'anilist'
      ? consumeBrowserAuthError()
      : pending.provider === 'kanpaiwiki'
        ? consumeKanpaiAuthError()
        : consumeComickAuthError());
    let alive = true;
    readTrackingServices()
      .then((services) => { if (alive) applyTrackingServices(services); })
      .catch((error) => {
        if (!alive) return;
        applyTrackingServices({ anilist: false, comick: false, kanpaiwiki: false });
        setTrackingConnectError(String(error?.message || error));
      });
    return () => { alive = false; };
  }, [applyTrackingServices]);

  const connectTrackingService = async (provider) => {
    const returnPath = `${window.location.pathname}${window.location.search}`;
    let redirecting = false;
    setTrackingConnectBusy(provider);
    setTrackingConnectError('');
    try {
      try {
        window.sessionStorage.setItem(TRACKING_PICKER_RETURN_KEY, JSON.stringify({ provider, path: returnPath, createdAt: Date.now() }));
      } catch {}
      const result = provider === 'anilist'
        ? await session.login('seguimiento')
        : provider === 'kanpaiwiki'
          ? await kanpaiSession.login(returnPath)
          : await comickSession.login(returnPath);
      redirecting = !!result?.redirecting;
      if (redirecting) return;
      try { window.sessionStorage.removeItem(TRACKING_PICKER_RETURN_KEY); } catch {}
      if (result?.cancelled) return;
      applyTrackingServices(await readTrackingServices());
    } catch (error) {
      try { window.sessionStorage.removeItem(TRACKING_PICKER_RETURN_KEY); } catch {}
      setTrackingConnectError(String(error?.message || error));
    } finally {
      if (!redirecting) setTrackingConnectBusy('');
    }
  };

  const scale = useScale();
  const coverSize = Math.round(COVER_BASE * scale);
  const installedExtensions = extensions.sources()
    .map(({ manifest }) => manifest)
    .filter(isSourceConfigured)
    .filter((manifest, index, sources) => sources.findIndex((source) => source.id === manifest.id) === index);
  const migrationTargets = installedExtensions.filter((manifest) => manifest.id !== sourceId);

  const savedManga = useMemo(() => lib.fav(mangaUrl, sourceId), [mangaUrl, sourceId, coverTick, fav]);
  useEffect(() => {
    if (!active || !savedManga || !d?.title || savedManga.title === d.title) return;
    lib.updateFav(mangaUrl, { title: d.title }, sourceId);
  }, [active, mangaUrl, sourceId, d?.title, savedManga]);

  const preview = recallMangaPreview(mangaUrl, sourceId);
  const previewTitle = preview?.title || savedManga?.title;
  const author = d?.facts?.autor || d?.author || d?.artist || d?.facts?.author || d?.facts?.artist || savedManga?.author || preview?.author || '';
  const synopsis = d?.sinopsis?.trim() || savedManga?.description?.trim() || '';
  const knownCover = useMemo(() => {
    const valid = isMangaCover(savedManga?.cover, mangaUrl);
    const local = valid ? storedCoverThumbnail(savedManga) : '';
    const t = tracking.get(mangaUrl, sourceId);
    const tLocal = t?.coverLocal;
    const tCover = t?.cover;
    if (comickCover && t?.comickCover) return getLibraryCover(t.comickCover) || t.comickCover;
    if (kanpaiCover && t?.kanpaiCover) return getLibraryCover(t.kanpaiCover) || t.kanpaiCover;
    if (anilistCover && tLocal) return tLocal;
    if (anilistCover && tCover) return getLibraryCover(tCover) || tCover;
    if (typeof local === 'string' && local.startsWith('data:')) return local;
    const recalled = recallCover(mangaUrl, sourceId);
    const remoteCover = (valid && savedManga?.cover) || (isMangaCover(recalled, mangaUrl) ? recalled : '');
    return getLibraryCover(remoteCover) || getSearchCover(remoteCover) || remoteCover || '';
  }, [mangaUrl, sourceId, anilistCover, comickCover, kanpaiCover, savedManga]);

  const coverSrc = useMemo(() => {
    const t = tracking.get(mangaUrl, sourceId);
    const tLocal = t?.coverLocal;
    const tCover = t?.cover;
    if (comickCover && t?.comickCover) return t.comickCover;
    if (kanpaiCover && t?.kanpaiCover) return t.kanpaiCover;
    if (anilistCover && tCover) return tCover;
    if (anilistCover && tLocal) return tLocal;
    if (knownCover) return knownCover;
    if (d?.cover && isMangaCover(d.cover, mangaUrl)) return d.cover;
    return '';
  }, [d?.cover, knownCover, mangaUrl, sourceId, anilistCover, comickCover, kanpaiCover, coverTick]);

  const [coverError, setCoverError] = useState(false);
  const coverKey = `${sourceId}|${mangaUrl}`;
  const coverKeyRef = useRef(coverKey);
  coverKeyRef.current = coverKey;
  const [displayedCover, setDisplayedCover] = useState(null);
  const [resolvedCover, setResolvedCover] = useState(null);
  const [failedCover, setFailedCover] = useState('');
  const [failedPreviews, setFailedPreviews] = useState(() => new Set());
  useEffect(() => {
    setCoverError(false);
    setFailedCover('');
  }, [coverSrc]);
  const finalCover = coverError && knownCover && coverSrc !== knownCover ? knownCover : coverSrc;
  const sourceCover = finalCover;
  const proxyCover = browserImageUrl(finalCover) !== finalCover;
  const libraryCachedCover = getLibraryCover(finalCover);
  const cachedCover = libraryCachedCover || getSearchCover(finalCover);
  const warmCover = getLibraryCover(knownCover) || getSearchCover(knownCover)
    || (/^(data:|blob:)/i.test(knownCover) || hasLibraryCoverLoaded(knownCover) ? knownCover : '');
  const visibleCover = [displayedCover, preview?.image, cachedCover, warmCover]
    .find((candidate) => candidate && !failedPreviews.has(candidate));
  const incomingCover = proxyCover
    ? cachedCover || (resolvedCover?.key === finalCover ? resolvedCover.src : '')
    : sourceCover;
  useEffect(() => {
    if (sourceId === 'onfmangas' && !d?.cover) return undefined;
    if (!active || !sourceAvailable || !proxyCover || !finalCover || libraryCachedCover || preview?.image) return undefined;
    let alive = true;
    const loadCover = async () => {
      const candidates = [...new Set([finalCover, knownCover].filter(Boolean))];
      for (const candidate of candidates) {
        const local = getLibraryCover(candidate) || await preloadLibraryCover(candidate, { web: true, priority: true });
        if (!alive) return;
        if (local) {
          setResolvedCover({ key: finalCover, src: local });
          setFailedCover('');
          return;
        }
      }
      if (alive) setFailedCover(finalCover);
    };
    loadCover();
    return () => { alive = false; };
  }, [active, d?.cover, finalCover, knownCover, libraryCachedCover, preview?.image, proxyCover, sourceAvailable, sourceId]);
  const hasCoverFallback = Boolean(visibleCover && visibleCover !== incomingCover);
  const coverImg = (alt, loadingError = false) => (
    <div
      ref={coverRef}
      className="manga-cover-corners relative aspect-[2/3] overflow-hidden rounded-sm shrink-0 self-start bg-muted/50"
      style={{ width: `${coverSize}px` }}
    >
      {!visibleCover && !loadingError && (!finalCover || failedCover !== finalCover) && (
        <Skeleton className="absolute inset-0 rounded-xl" />
      )}
      {visibleCover && (hasCoverFallback || failedCover === finalCover) && (
        <img
          key={visibleCover}
          className="absolute inset-0 w-full h-full object-cover"
          src={visibleCover}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailedPreviews((failed) => new Set([...failed, visibleCover]))}
        />
      )}
      {incomingCover && failedCover !== finalCover && (
        <img
          key={incomingCover}
          className={cn('absolute inset-0 w-full h-full object-cover', hasCoverFallback && 'opacity-0')}
          src={incomingCover}
          alt={hasCoverFallback ? '' : alt}
          referrerPolicy="no-referrer"
          onLoad={() => {
            if (coverKeyRef.current !== coverKey) return;
            markLibraryCoverLoaded(incomingCover);
            setDisplayedCover(incomingCover);
            setFailedCover('');
            if (fav && !proxyCover && /^https?:\/\//i.test(finalCover)) preloadLibraryCover(finalCover);
          }}
          onError={async () => {
            if (coverKeyRef.current !== coverKey) return;
            setFailedPreviews((failed) => new Set([...failed, incomingCover]));
            if (!proxyCover && /^https?:\/\//i.test(finalCover || '')) {
              const local = await preloadLibraryCover(finalCover, { web: true });
              if (coverKeyRef.current !== coverKey) return;
              if (local) {
                setDisplayedCover(local);
                setFailedCover(finalCover);
                return;
              }
            }
            if (knownCover && finalCover !== knownCover) setCoverError(true);
            else setFailedCover(finalCover);
          }}
        />
      )}
    </div>
  );

  useEffect(() => {
    const refreshTrackingLink = () => {
      setCoverTick((t) => t + 1);
      setLinkedTrackingProviders(readLinkedTrackingProviders(mangaUrl, sourceId));
    };
    refreshTrackingLink();
    return tracking.subscribe(refreshTrackingLink);
  }, [mangaUrl, sourceId]);
  useEffect(() => settings.subscribe((s) => setAnilistCover(!!s.anilistCover)), []);
  useEffect(() => settings.subscribe((s) => setComickCover(!!s.comickCover)), []);
  useEffect(() => settings.subscribe((s) => setKanpaiCover(!!s.kanpaiCover)), []);
  useEffect(() => settings.subscribe((s) => setShowAdultExtensions(!!s.showAdultExtensions)), []);
  useEffect(() => settings.subscribe((s) => setCoverSetting(s.coverSize)), []);
  useEffect(() => settings.subscribe((s) => {
    try {
      const map = JSON.parse(localStorage.getItem('cytlex:chaptersPerRowByManga') || '{}');
      if (map[mangaUrl]) return; // per-manga override takes precedence
    } catch {}
    const v = s.chaptersPerRow;
    setChaptersPerRow([1, 2, 3].includes(v) ? v : 1);
  }), []);

  const pendingScrollRestore = useRef(0);
  useLayoutEffect(() => {
    const main = document.querySelector('main');
    if (migrationSearchMode || !main || !active || !activeRef.current) return undefined;

    pendingScrollRestore.current = detailScroll.takeRestore(mangaUrl);
    main.scrollTop = pendingScrollRestore.current;
    const save = () => {
      if (activeRef.current && !pendingScrollRestore.current) detailScroll.set(mangaUrl, main.scrollTop);
    };
    const cancelRestore = () => { pendingScrollRestore.current = 0; };
    main.addEventListener('scroll', save, { passive: true });
    main.addEventListener('wheel', cancelRestore, { passive: true });
    main.addEventListener('pointerdown', cancelRestore, { passive: true });
    return () => {
      main.removeEventListener('scroll', save);
      main.removeEventListener('wheel', cancelRestore);
      main.removeEventListener('pointerdown', cancelRestore);
    };
  }, [active, activeRef, mangaUrl, migrationSearchMode]);

  useLayoutEffect(() => {
    if (!active || !d || renderedChapterCount < visibleChapterCount || !pendingScrollRestore.current) return undefined;
    const main = document.querySelector('main');
    if (!main) return undefined;
    const frame = requestAnimationFrame(() => {
      if (pendingScrollRestore.current) main.scrollTop = pendingScrollRestore.current;
      pendingScrollRestore.current = 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [active, d, mangaUrl, renderedChapterCount, visibleChapterCount]);
  useEffect(() => {
    if (migrationSearchMode) return undefined;
    if (!mangaUrl) return undefined;
    if (!extensions.isInstalled(sourceId)) return undefined;
    if (adultExtensionDisabled) return undefined;
    setErr('');
    setExpanded(false);
    setAnimate(false);
    setAsc(chapterOrder.get(mangaUrl));
    const isFavorite = lib.isFav(mangaUrl, sourceId);
    setFav(isFavorite);

    let cached = api.peekDetail(mangaUrl, sourceId) || api.peekStaleDetail(mangaUrl, sourceId);
    setDetailState((current) => current.key === detailKey && current.data === cached
      ? current : { key: detailKey, data: cached });
    if (cached?.chapters?.length && reconcileMihonProgress(mangaUrl, sourceId, cached.chapters)) {
      setProgressTick((tick) => tick + 1);
    }

    if (isFavorite) {
      let alive = true;
      if (cached?.chapters?.length) {
        writeActiveDetail(activeDetailKey, cached);
        void api.persistLibraryDetail(mangaUrl, sourceId, cached);
        return () => { alive = false; };
      }
      const loadSavedDetail = async () => {
        let saved = null;
        try { saved = await api.restoreDetail(mangaUrl, sourceId); } catch {}
        if (!alive) return;
        if (!saved?.chapters?.length) {
          try { saved = await api.detail(mangaUrl, sourceId); } catch (error) {
            if (alive) setErr(sourceErrorMessage(error, sourceName, 'No se pudo cargar el manga.'));
            return;
          }
        }
        if (!alive) return;
        if (saved?.chapters?.length) {
          writeActiveDetail(activeDetailKey, saved);
          await api.persistLibraryDetail(mangaUrl, sourceId, saved);
          if (!alive) return;
          if (reconcileMihonProgress(mangaUrl, sourceId, saved.chapters)) {
            setProgressTick((tick) => tick + 1);
          }
          setDetailState({ key: detailKey, data: saved });
          const favorite = lib.fav(mangaUrl, sourceId);
          if (favorite) {
            lib.updateFav(mangaUrl, {
              title: saved.title || favorite.title,
              ...(saved.cover && isMangaCover(saved.cover, mangaUrl) ? { cover: saved.cover } : {}),
              type: saved.facts?.tipo || favorite.type,
              author: saved.facts?.autor || saved.author || saved.artist || favorite.author,
              description: saved.sinopsis || favorite.description,
              genres: saved.genres?.length ? saved.genres : favorite.genres,
              chapterTotal: saved.chapters.length
            }, sourceId);
          }
          return;
        }
        setErr('No hay información guardada para este manga. Puedes obtenerla manualmente con «Reintentar carga».');
      };
      loadSavedDetail();
      return () => { alive = false; };
    }

    let alive = true;
    let hasFreshDetail = false;
    if (!cached?.chapters?.length) {
      api.restoreDetail(mangaUrl, sourceId).then((saved) => {
        if (!alive || hasFreshDetail || !saved?.chapters?.length) return;
        cached = saved;
        reconcileMihonProgress(mangaUrl, sourceId, saved.chapters);
        setDetailState({ key: detailKey, data: saved });
      });
    }
    api
      .detail(mangaUrl, sourceId)
      .then((r) => {
        if (!alive) return;
        if (!r?.chapters?.length) {
          if (!cached?.chapters?.length) setDetailState({ key: detailKey, data: r });
          setErr('La fuente no devolvió capítulos.');
          return;
        }
        hasFreshDetail = true;
        if (cached !== r) {
          if (cached) reconcileChapterProgress(cached.chapters, r.chapters, sourceId, sourceId, mangaUrl);
          reconcileMihonProgress(mangaUrl, sourceId, r.chapters);
          setDetailState({ key: detailKey, data: r });
        }
        const favorite = lib.fav(mangaUrl, sourceId);
        if (r?.cover && favorite && isMangaCover(r.cover, mangaUrl) && r.cover !== favorite.cover) {
          lib.updateFav(mangaUrl, { cover: r.cover }, sourceId);
          setCoverTick((tick) => tick + 1);
        }
      })
      .catch(async (e) => {
        if (!alive) return;
        const message = String(e?.message || e);
        if (/\bHTTP 404\b/.test(message) && !mangaSourceUrl(mangaUrl, sourceId).startsWith('https://mangadex.org/title/')) {
          const favorite = lib.fav(mangaUrl, sourceId);
          const title = favorite?.title || d?.title || previewTitle || decodeURIComponent(mangaUrl.split('/').filter(Boolean).at(-1) || '').replace(/-/g, ' ');
          if (title) {
            try {
              const recovered = await api.findManga({ url: mangaUrl, title, author: favorite?.author || d?.facts?.autor || '' }, sourceId);
              if (alive && activeRef.current && recovered) {
                const updates = { url: recovered.url };
                if (favorite) Object.assign(updates, {
                  cover: recovered.detail?.cover || '', coverLocal: '', coverCached: ''
                });
                lib.updateFav(mangaUrl, updates, sourceId);
                tracking.move(mangaUrl, recovered.url, sourceId);
                chapterOrder.move(mangaUrl, recovered.url);
                const params = new URLSearchParams(loc.search);
                params.set('u', recovered.url);
                navigate({ pathname: loc.pathname, search: params.toString() }, { replace: true });
                return;
              }
            } catch {}
          }
        }
        if (alive) setErr(sourceErrorMessage(e, sourceName, 'No se pudo cargar el manga.'));
      });

    return () => { alive = false; };
  }, [mangaUrl, sourceId, sourceName, migrationSearchMode, detailRetry, adultExtensionDisabled]);

  useLayoutEffect(() => {
    if (!active || !d) return undefined;
    const cover = coverRef.current;
    const syn = synRef.current;
    if (!cover || !syn) return undefined;

    const update = () => {
      const coverBounds = cover.getBoundingClientRect();
      const synopsisBounds = syn.getBoundingClientRect();
      if (!coverBounds.height || !synopsisBounds.width) return;
      const synopsisStyle = getComputedStyle(syn);
      const computedWidth = parseFloat(synopsisStyle.width);
      const zoom = computedWidth > 0 ? synopsisBounds.width / computedWidth : 1;
      const controlOffset = SYNOPSIS_CONTROL_GAP + SYNOPSIS_CONTROL_SIZE / 2;
      const fontSize = parseFloat(synopsisStyle.fontSize) || Math.round(15 * scale);
      const lineHeight = parseFloat(synopsisStyle.lineHeight) || fontSize * 1.625;
      const fullH = syn.scrollHeight;
      const isMobileLayout = window.matchMedia('(max-width: 767px)').matches;
      let availH = lineHeight * 6;
      if (!isMobileLayout && coverBounds.right <= synopsisBounds.left) {
        availH = Math.max(0, (coverBounds.bottom - synopsisBounds.top) / zoom - controlOffset);
      }
      if (![zoom, fullH, availH].every(Number.isFinite)) return;
      setSynopsisSize((previous) => previous?.availH === availH && previous.fullH === fullH
        ? previous
        : { availH, fullH });
    };

    let disposed = false;
    const updateAfterFonts = () => {
      if (!disposed) update();
    };
    setSynopsisSize(null);
    update();
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(cover);
    resizeObserver.observe(syn);
    if (metadataRef.current) resizeObserver.observe(metadataRef.current);
    document.fonts?.ready.then(updateAfterFonts);
    document.fonts?.addEventListener('loadingdone', update);
    window.addEventListener('resize', update);
    return () => {
      disposed = true;
      resizeObserver.disconnect();
      document.fonts?.removeEventListener('loadingdone', update);
      window.removeEventListener('resize', update);
    };
  }, [active, d, scale, synopsis]);

  const addToLibrary = (manga, catIds) => {
    if (!Array.isArray(catIds) || catIds.length === 0) return;
    const chapterUrls = (d?.chapters || []).map((chapter) => chapter.url).filter(Boolean);
    chapterIndex.set(manga.url, manga.sourceId, chapterUrls);
    lib.toggleFav({ ...manga, chapterTotal: chapterUrls.length }, catIds);
    void persistAvailableLibraryCover(manga.cover, visibleCover);
    api.persistLibraryDetail(manga.url, manga.sourceId, d);
    setFav(true);
  };

  const refreshLibraryDetail = async () => {
    if (refreshingDetail || !lib.isFav(mangaUrl, sourceId)) return;
    setRefreshingDetail(true);
    setErr('');
    try {
      const refreshed = await api.refreshDetail(mangaUrl, sourceId);
      if (!Array.isArray(refreshed?.chapters) || !refreshed.chapters.length) {
        throw new Error('La fuente no devolvió capítulos.');
      }
      const previousChapterUrls = new Set([
        ...(d?.chapters || []).map((chapter) => chapter.url),
        ...(chapterIndex.peek(mangaUrl, sourceId) || [])
      ].filter(Boolean));
      const newChapterCount = new Set(refreshed.chapters
        .map((chapter) => chapter.url)
        .filter((url) => url && !previousChapterUrls.has(url))).size;
      const mangaName = refreshed.title || d?.title || previewTitle || savedManga?.title || t('este manga');
      writeActiveDetail(activeDetailKey, refreshed);
      if (d?.chapters?.length) reconcileChapterProgress(d.chapters, refreshed.chapters, sourceId, sourceId, mangaUrl);
      reconcileMihonProgress(mangaUrl, sourceId, refreshed.chapters);
      chapterIndex.set(mangaUrl, sourceId, refreshed.chapters.map((chapter) => chapter.url).filter(Boolean));
      setDetailState({ key: detailKey, data: refreshed });
      const saved = lib.fav(mangaUrl, sourceId);
      if (saved) {
        lib.updateFav(mangaUrl, {
          title: refreshed.title || saved.title,
          cover: refreshed.cover || saved.cover,
          type: refreshed.facts?.tipo || saved.type,
          author: refreshed.facts?.autor || refreshed.author || refreshed.artist || saved.author,
          description: refreshed.sinopsis || saved.description,
          genres: refreshed.genres?.length ? refreshed.genres : saved.genres,
          chapterTotal: refreshed.chapters.length
        }, sourceId);
        api.persistLibraryDetail(mangaUrl, sourceId, refreshed);
        setCoverTick((tick) => tick + 1);
      }
      if (newChapterCount === 0) {
        toast({
          title: t('Todo está al día'),
          description: t('No hay capítulos nuevos en {name}.', { name: mangaName }),
          variant: 'info'
        });
      } else {
        toast({
          title: t('Capítulos nuevos encontrados'),
          description: t(newChapterCount === 1
            ? 'Se encontró 1 capítulo nuevo en {name}.'
            : 'Se encontraron {count} capítulos nuevos en {name}.', { name: mangaName, count: newChapterCount }),
          variant: 'success'
        });
      }
    } catch (error) {
      if (/\bHTTP 404\b/.test(String(error?.message || error))
        && !mangaSourceUrl(mangaUrl, sourceId).startsWith('https://mangadex.org/title/')) {
        const favorite = lib.fav(mangaUrl, sourceId);
        const title = favorite?.title || d?.title || previewTitle;
        if (title) {
          try {
            const recovered = await api.findManga({ url: mangaUrl, title, author: favorite?.author || d?.facts?.autor || '' }, sourceId);
            if (recovered && activeRef.current) {
              const recoveredDetail = recovered.detail;
              lib.updateFav(mangaUrl, {
                url: recovered.url,
                ...(recoveredDetail.title ? { title: recoveredDetail.title } : {}),
                ...(recoveredDetail.cover ? { cover: recoveredDetail.cover } : {}),
                ...(recoveredDetail.facts?.tipo ? { type: recoveredDetail.facts.tipo } : {}),
                ...((recoveredDetail.facts?.autor || recoveredDetail.author || recoveredDetail.artist)
                  ? { author: recoveredDetail.facts?.autor || recoveredDetail.author || recoveredDetail.artist } : {}),
                ...(recoveredDetail.sinopsis ? { description: recoveredDetail.sinopsis } : {}),
                ...(recoveredDetail.genres?.length ? { genres: recoveredDetail.genres } : {}),
                chapterTotal: recoveredDetail.chapters.length
              }, sourceId);
              tracking.move(mangaUrl, recovered.url, sourceId);
              chapterOrder.move(mangaUrl, recovered.url);
              chapterIndex.set(recovered.url, sourceId, recoveredDetail.chapters.map((chapter) => chapter.url).filter(Boolean));
              await api.persistLibraryDetail(recovered.url, sourceId, recoveredDetail);
              const params = new URLSearchParams(loc.search);
              params.set('u', recovered.url);
              navigate({ pathname: loc.pathname, search: params.toString() }, { replace: true });
              return;
            }
          } catch {}
        }
      }
      setErr(sourceErrorMessage(error, sourceName, 'No se pudo actualizar el detalle.'));
    } finally {
      setRefreshingDetail(false);
    }
  };

  const replaceLibraryEntry = async (existing, manga) => {
    const existingSourceId = existing.sourceId || 'leercapitulo';
    const chapterUrls = (d?.chapters || []).map((chapter) => chapter.url).filter(Boolean);
    const previousIndex = chapterIndex.peek(existing.url, existingSourceId) || [];
    let previousDetail = api.peekDetail(existing.url, existingSourceId) || api.peekStaleDetail(existing.url, existingSourceId);
    if (!previousDetail?.chapters?.length) {
      try { previousDetail = await api.restoreDetail(existing.url, existingSourceId); } catch {}
    }
    if (!previousDetail?.chapters?.length) {
      try { previousDetail = await api.detail(existing.url, existingSourceId); } catch {}
    }
    const previousChapters = previousDetail?.chapters || [];
    if (!previousChapters.length && previousIndex.some((url) => progress.get(url, existingSourceId))) {
      throw new Error('No se pudo cargar el progreso del manga existente. No se reemplazó.');
    }
    const targetChapterUrls = new Set(chapterUrls);
    const oldProgressUrls = [...new Set([
      ...previousIndex,
      ...previousChapters.map((chapter) => chapter.url).filter(Boolean)
    ])].filter((url) => existingSourceId !== manga.sourceId || !targetChapterUrls.has(url));
    tracking.move(existing.url, manga.url, existingSourceId, manga.sourceId);
    chapterOrder.move(existing.url, manga.url);
    chapterIndex.drop(existing.url, existingSourceId);
    chapterIndex.set(manga.url, manga.sourceId, chapterUrls);
    lib.updateFav(existing.url, {
      ...manga,
      cats: existing.cats || [],
      savedAt: existing.savedAt || Date.now(),
      chapterTotal: chapterUrls.length,
      coverLocal: '',
      coverCached: ''
    }, existingSourceId);
    void persistAvailableLibraryCover(manga.cover, visibleCover);
    api.persistLibraryDetail(manga.url, manga.sourceId, d);
    reconcileChapterProgress(previousChapters, d?.chapters || [], existingSourceId, manga.sourceId, manga.url);
    reconcileMihonProgress(manga.url, manga.sourceId, d?.chapters || []);
    progress.removeMany(oldProgressUrls, existingSourceId);
    setFav(true);
    setReplacingDuplicate(false);
    setDup(null);
  };

  const confirmDuplicateReplacement = async (existing, manga) => {
    if (replacingDuplicate) return;
    setReplacingDuplicate(true);
    setDuplicateReplaceError('');
    try {
      await replaceLibraryEntry(existing, manga);
    } catch (error) {
      setReplacingDuplicate(false);
      setDuplicateReplaceError(error?.message || 'No se pudo completar el reemplazo.');
    }
  };

  const openCatMenu = (manga, selected) => {
    const allCats = lib.cats();
    const initialSelection = selected ?? (allCats[0] ? [allCats[0].id] : []);
    setCatPick({
      list: allCats,
      selected: initialSelection.filter((id) => allCats.some((category) => category.id === id)),
      pending: manga,
      inline: true
    });
  };

  useEffect(() => {
    if (!catPick?.inline) return undefined;
    const onDown = (e) => {
      if (!catMenuRef.current?.contains(e.target)) setCatPick(null);
    };
    const onKey = (e) => { if (e.key === 'Escape') setCatPick(null); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [catPick?.inline]);

  useLayoutEffect(() => {
    if (!catPick?.inline) return undefined;
    const align = () => {
      const popup = catPopupRef.current;
      if (!popup) return;
      popup.style.transform = '';
      const bounds = popup.getBoundingClientRect();
      const shift = Math.min(0, window.innerWidth - 12 - bounds.right);
      popup.style.transform = shift ? `translateX(${shift}px)` : '';
    };
    align();
    window.addEventListener('resize', align);
    return () => window.removeEventListener('resize', align);
  }, [catPick?.inline]);

  useLayoutEffect(() => {
    if (!catPick?.inline) {
      setCategoryScroll({ above: false, below: false });
      return undefined;
    }
    const list = categoryListRef.current;
    if (!list) return undefined;
    const update = () => setCategoryScroll({
      above: list.scrollTop > 1,
      below: list.scrollTop + list.clientHeight < list.scrollHeight - 1
    });
    update();
    list.addEventListener('scroll', update, { passive: true });
    return () => list.removeEventListener('scroll', update);
  }, [catPick?.inline, catPick?.list.length]);

  const saveCatPick = () => {
    if (!catPick?.inline) return;
    const { pending, selected } = catPick;
    const alreadySaved = lib.isFav(pending.url, pending.sourceId);
    if (selected.length) {
      if (alreadySaved) {
        lib.updateFavCats(pending.url, selected, pending.sourceId);
        setFav(true);
      } else {
        addToLibrary(pending, selected);
      }
    } else if (alreadySaved) {
      lib.toggleFav(pending);
      void api.removeLibraryDetail(pending.url, pending.sourceId);
      setFav(false);
    }
    setCatPick(null);
  };

  const catPickRemoves = !!catPick?.inline
    && catPick.selected.length === 0
    && lib.isFav(catPick.pending.url, catPick.pending.sourceId);

  const onAddClick = () => {
    const manga = {
      url: mangaUrl,
      title: d.title,
      cover: d.cover,
      type: d.facts.tipo,
      genres: d.genres,
      author,
      description: d.sinopsis || '',
      sourceId,
      sourceName: sourceManifest.name,
      sourceIcon: sourceManifest.icon
    };
    const key = norm(d.title);
    const duplicates = lib
      .favs()
      .filter((f) => norm(f.title) === key && !lib.isFav(mangaUrl, sourceId));
    if (duplicates.length) setDup({ list: duplicates, pending: manga, selectedIndex: 0 });
    else openCatMenu(manga);
  };

  useEffect(() => () => {
    clearTimeout(chapterHighlightTimer.current);
    chapterScrollCleanup.current?.();
    cancelAnimationFrame(chapterScrollFrame.current);
  }, []);
  useEffect(() => {
    if (!active || renderedChapterCount >= visibleChapterCount) return undefined;
    let fillFrame;
    const firstFrame = requestAnimationFrame(() => {
      fillFrame = requestAnimationFrame(() => startTransition(() => setChapterListReadyKey(detailKey)));
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(fillFrame);
    };
  }, [active, detailKey, renderedChapterCount, visibleChapterCount]);
  useEffect(() => {
    if (!pendingChapterJump) return;
    const context = chapterJumpContext.current;
    if (!context || context.detailKey !== detailKey) return;
    if (context.groupFilter !== 'all' && !context.chapters.some((chapter) => chapter.url === pendingChapterJump)) return;
    const index = context.chapters.findIndex((chapter) => chapter.url === pendingChapterJump);
    if (index < 0) return;
    if (context.visibleChapterCount <= index) {
      setChapterWindow({ key: context.chapterWindowKey, count: context.chapters.length });
      return;
    }
    if (renderedChapterCount <= index) {
      startTransition(() => setChapterListReadyKey(detailKey));
      return;
    }
    const element = chapterRefs.current.get(pendingChapterJump);
    if (!element) return;
    setPendingChapterJump('');
    setHighlightedChapter('');
    clearTimeout(chapterHighlightTimer.current);
    chapterScrollCleanup.current?.();
    chapterScrollCleanup.current = null;
    cancelAnimationFrame(chapterScrollFrame.current);
    chapterScrollFrame.current = null;
    const scrollContainer = element.closest('main') || document;
    element.scrollIntoView({
      behavior: settings.get().performanceMode ? 'auto' : 'smooth',
      block: 'center'
    });
    let completed = false;
    const finish = () => {
      if (completed) return;
      completed = true;
      scrollContainer.removeEventListener('scrollend', finish);
      cancelAnimationFrame(chapterScrollFrame.current);
      chapterScrollFrame.current = null;
      chapterScrollCleanup.current = null;
      setHighlightedChapter(pendingChapterJump);
      chapterHighlightTimer.current = setTimeout(() => setHighlightedChapter(''), 1200);
    };
    chapterScrollCleanup.current = () => {
      completed = true;
      scrollContainer.removeEventListener('scrollend', finish);
      cancelAnimationFrame(chapterScrollFrame.current);
      chapterScrollFrame.current = null;
    };
    scrollContainer.addEventListener('scrollend', finish, { once: true });
    let previousTop = element.getBoundingClientRect().top;
    let stableFrames = 0;
    const waitForScroll = () => {
      if (completed) return;
      if (!element.isConnected) {
        finish();
        return;
      }
      const top = element.getBoundingClientRect().top;
      stableFrames = Math.abs(top - previousTop) < 0.5 ? stableFrames + 1 : 0;
      previousTop = top;
      if (stableFrames >= 12) {
        finish();
        return;
      }
      chapterScrollFrame.current = requestAnimationFrame(waitForScroll);
    };
    chapterScrollFrame.current = requestAnimationFrame(waitForScroll);
  }, [pendingChapterJump, detailKey, chapterWindow, groupFilter, d, renderedChapterCount]);

  useEffect(() => {
    if (!d?.chapters?.length) return;
    chapterIndex.set(mangaUrl, sourceId, d.chapters.map((c) => c.url));
  }, [mangaUrl, sourceId, d]);

  const chapterGroups = useMemo(
    () => [...new Set(d?.chapters?.map((chapter) => chapter.group).filter(Boolean))],
    [d?.chapters]
  );
  const categoryRowHeight = Math.max(27, Math.round(32 * scale));
  const selectedGroup = chapterGroups.includes(groupFilter) ? groupFilter : 'all';
  const chaptersOldestFirst = useMemo(
    () => [...(d?.chapters || [])].sort(byNumber),
    [d?.chapters]
  );
  const sourceReadChapterCount = useMemo(
    () => progress.getMany(chaptersOldestFirst.map((chapter) => chapter.url), sourceId).filter((chapterProgress) => chapterProgress?.read).length,
    [chaptersOldestFirst, sourceId, progressRevision]
  );
  const chapterOrderIndex = useMemo(
    () => new Map(chaptersOldestFirst.map((chapter, index) => [chapter.url, index])),
    [chaptersOldestFirst]
  );
  const resume = useMemo(() => {
    const chapterProgress = progress.getMany(chaptersOldestFirst.map((chapter) => chapter.url), sourceId);
    for (let index = 0; index < chaptersOldestFirst.length; index += 1) {
      const chapter = chaptersOldestFirst[index];
      const saved = chapterProgress[index];
      if (!saved?.read) {
        return { chapter, index, completed: false, progress: Number.isInteger(saved?.page) && saved.page > 0 ? saved : null };
      }
    }
    const chapter = chaptersOldestFirst.at(-1);
    return chapter ? { chapter, index: chaptersOldestFirst.length - 1, completed: true, progress: null } : null;
  }, [chaptersOldestFirst, sourceId, progressRevision]);
  const currentChapter = resume?.chapter;
  const currentChapterTitle = chapterButtonTitle(currentChapter);
  const currentProgress = resume?.progress;
  const resumePositionRef = useRef(resume);
  resumePositionRef.current = resume;
  const onChapterProgressChange = useCallback((chapterIndex, markingRead) => {
    const current = resumePositionRef.current;
    const affectsResume = markingRead
      ? !!current && !current.completed && chapterIndex === current.index
      : !!current && (current.completed || chapterIndex <= current.index);
    if (affectsResume) setProgressTick((tick) => tick + 1);
  }, []);
  const chapters = useMemo(() => {
    if (selectedGroup === 'all' && chapterSort === 'chapter' && asc) return chaptersOldestFirst;
    const direction = asc ? 1 : -1;
    const visible = (d?.chapters || []).filter((chapter) => selectedGroup === 'all' || chapter.group === selectedGroup);
    return visible.sort((a, b) => {
      if (chapterSort === 'scanlation') {
        const groupOrder = compareChapterGroups(a.group || '', b.group || '');
        if (groupOrder) return groupOrder * direction;
      }
      return byNumber(a, b, direction);
    });
  }, [asc, chapterSort, chaptersOldestFirst, d?.chapters, selectedGroup]);

  const chapterList = (
    <ChapterList
      chapters={chapters}
      renderedChapterCount={renderedChapterCount}
      chaptersPerRow={chaptersPerRow}
      highlightedChapter={highlightedChapter}
      scale={scale}
      sourceId={sourceId}
      mangaUrl={mangaUrl}
      mangaTitle={d?.title || previewTitle || savedManga?.title || ''}
      fromParam={fromParam}
      readerBackParam={readerBackParam}
      language={language}
      t={t}
      chapterOrderIndex={chapterOrderIndex}
      chapterRefs={chapterRefs}
      chapterJumping={!!pendingChapterJump}
      setMarkBefore={setMarkBefore}
      onProgressChange={onChapterProgressChange}
    />
  );

  if (migrationSearchMode)
    return (
      <Catalog
        locationOverride={{ pathname: '/explorar', search: `?${migrationCatalogParams}` }}
        active={active}
        migrationInline={{
          origin: fromParam,
          backTo: migrationReturnTo,
          returnTo: migrationSearchRoute,
          onBack: () => {
            detailScroll.requestRestore();
            navigate(migrationReturnTo);
          }
        }}
      />
    );

  if (!mangaUrl)
    return <EmptyState face="¯\\_(ツ)_/¯" title="Sin manga seleccionado." />;
  if (isUnavailableMangaSource(sourceId)) {
    const saved = lib.fav(mangaUrl, sourceId);
    const targets = migrationTargets.filter((manifest) => isExtensionAllowed(manifest, showAdultExtensions));
    const canMigrate = Boolean(saved?.title && targets.length);
    return (
      <EmptyState
        title={saved?.title || t('Extensión no disponible')}
        description={t(canMigrate ? 'La extensión no se encuentra disponible. Puedes buscar este manga en otra extensión.' : 'La extensión no se encuentra disponible.')}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {canMigrate && (
              <Button onClick={() => {
                const params = new URLSearchParams(loc.search);
                params.set('migrationSearch', '1');
                params.set('migrationTargets', targets.map(({ id }) => id).join(','));
                params.set('migrationQuery', saved.title);
                params.set('migrationSearchId', String(Date.now()));
                navigate({ pathname: loc.pathname, search: params.toString() });
              }}>{t('Migrar')}</Button>
            )}
            <Button variant="secondary" onClick={() => navigate(backTo)}>{t('Volver')}</Button>
          </div>
        }
      />
    );
  }
  if (adultExtensionDisabled)
    return (
      <EmptyState
        face="（・_・）"
        tone="prompt"
        title={t('Extensión desactivada')}
        description={t('Activa «Mostrar extensiones +18» en Ajustes > Extensiones para volver a usarla.')}
        action={<Button onClick={() => navigate('/ajustes')}>{t('Ir a Ajustes')}</Button>}
      />
    );
  if (!sourceAvailable)
    return (
      <EmptyState
        face="（ノಠ益ಠ）ノ"
        tone="prompt"
        title="Fuente no instalada"
        action={
          <Button onClick={() => navigate('/explorar?tab=extensiones')}>
            {t('Ir a Extensiones')}
          </Button>
        }
      />
    );
  if (err && !previewTitle && !d)
    return (
      <EmptyState
        face="（╯°□°）╯︵ ┻━┻"
        tone="error"
        title="No se pudo cargar"
        description={err}
        action={<Button variant="secondary" onClick={() => setDetailRetry((attempt) => attempt + 1)}>{t('Reintentar')}</Button>}
      />
    );
  if (!d)
    return (
      <div className="min-h-full flex flex-col">
        <DetailBackBar onBack={() => navigate(backTo)} scale={scale} />

        <div
          className="grid grid-cols-[auto_minmax(0,1fr)]"
          style={{ columnGap: px(16, scale, 12), rowGap: px(8, scale, 6), minHeight: `calc(${Math.round(coverSize * 1.5)}px + ${px(14, scale, 10)})` }}
        >
          <div className="md:row-span-4">{coverImg(previewTitle || '', Boolean(err))}</div>
          <div className="min-w-0 self-start">
            <div ref={metadataRef} className="flow-root">
              {previewTitle || savedManga ? (
                <h1 className="font-bold tracking-tight text-foreground break-words" style={{ fontSize: fontPx(27, scale), lineHeight: 1.15 }}>
                  {previewTitle || 'Manga'}
                </h1>
              ) : (
                <Skeleton style={{ height: px(32, scale, 25), width: '66%', maxWidth: px(448, scale, 350) }} />
              )}
            </div>
            {err ? (
              <div className="mt-5 text-sm text-muted-foreground" role="status">
                <p className="font-medium text-foreground">{t('No se pudieron cargar los capítulos.')}</p>
                <p className="mt-1 break-words">{t(err)}</p>
                <Button className="mt-3" variant="secondary" disabled={refreshingDetail} onClick={() => fav ? void refreshLibraryDetail() : setDetailRetry((attempt) => attempt + 1)}>
                  {t(fav ? 'Reintentar carga' : 'Reintentar')}
                </Button>
              </div>
            ) : savedManga ? null : (
              <div className="mt-2 flex flex-wrap items-center" style={{ gap: px(8, scale, 6) }}>
                <Skeleton className="rounded-full" style={{ height: px(24, scale, 19), width: px(96, scale, 75) }} />
                <Skeleton className="rounded-full" style={{ height: px(24, scale, 19), width: px(80, scale, 63) }} />
                <Skeleton className="rounded-full" style={{ height: px(24, scale, 19), width: px(112, scale, 88) }} />
                <Skeleton className="rounded-full" style={{ height: px(24, scale, 19), width: px(96, scale, 75) }} />
              </div>
            )}
          </div>
          {!err && !savedManga && (
            <div className="col-span-2 min-w-0 md:col-span-1 md:col-start-2" style={{ marginTop: px(4, scale, 3) }}>
              <div className="flex flex-col" style={{ gap: px(8, scale, 6) }}>
                <Skeleton style={{ height: px(14, scale, 11) }} />
                <Skeleton style={{ height: px(14, scale, 11) }} />
                <Skeleton style={{ height: px(14, scale, 11) }} />
                <Skeleton style={{ height: px(14, scale, 11), width: '80%' }} />
              </div>
            </div>
          )}
        </div>
      </div>
    );

  chapterJumpContext.current = { detailKey, chapters, visibleChapterCount, chapterWindowKey, groupFilter: selectedGroup };

  const changeGroupFilter = (v) => {
    setGroupFilter(v);
    try {
      const map = JSON.parse(localStorage.getItem('cytlex:groupFilterByManga') || '{}');
      map[`${sourceId}|${mangaUrl}`] = v;
      localStorage.setItem('cytlex:groupFilterByManga', JSON.stringify(map));
    } catch {}
  };

  const ordered = chaptersOldestFirst;
  const markBeforeIndex = markBefore
    ? ordered.findIndex((chapter) => chapter.url === markBefore.chapter.url)
    : -1;
  const chaptersBefore = markBeforeIndex > 0 ? ordered.slice(0, markBeforeIndex) : [];
  const chaptersToMark = chaptersBefore.filter((chapter) => !progress.get(chapter.url, sourceId)?.read);

  const goToCurrentChapter = () => {
    if (!currentChapter) return;
    if (groupFilter !== 'all') changeGroupFilter('all');
    setPendingChapterJump(currentChapter.url);
  };

  const { availH, fullH } = synopsisSize || {};
  const overflow = fullH > availH;
  const fallbackSynopsisHeight = Math.round(Math.round(15 * scale) * 1.625 * 6);
  const collapsedSynopsisHeight = availH ?? fallbackSynopsisHeight;
  const fade = Math.min(48, (overflow ? collapsedSynopsisHeight : 0) * 0.4);
  const synMask = !expanded && overflow && fade > 4
    ? `linear-gradient(to bottom, #000 calc(100% - ${Math.round(fade)}px), rgba(0,0,0,0.55) calc(100% - ${Math.round(fade * 0.45)}px), transparent 100%)`
    : undefined;
  const badgeStyle = {
    fontSize: fontPx(12, scale, 10),
    paddingLeft: px(10, scale, 8),
    paddingRight: px(10, scale, 8),
    paddingTop: px(2, scale, 1),
    paddingBottom: px(2, scale, 1)
  };

  return (
    <div className="min-h-full flex flex-col">
      <DetailBackBar onBack={() => navigate(backTo)} scale={scale} />

      <div
        className="grid grid-cols-[auto_minmax(0,1fr)]"
        style={{ columnGap: px(16, scale, 12), rowGap: px(8, scale, 6), minHeight: `calc(${Math.round(coverSize * 1.5)}px + ${px(14, scale, 10)})` }}
      >
        <div className="md:row-span-4">{coverImg(d.title)}</div>
        <div ref={metadataRef} className="min-w-0 flow-root self-start">
          <h1
            className="break-words font-bold tracking-tight text-foreground"
            style={{ fontSize: fontPx(27, scale), lineHeight: 1.15 }}
          >
            {d.title}
          </h1>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="min-w-0 truncate text-muted-foreground" style={{ fontSize: fontPx(15, scale) }}>
              {t('Por')} {author || t('Autor desconocido')}
            </span>
            <span aria-hidden="true" className="text-muted-foreground">·</span>
            <SourceLine key={sourceId} sourceId={sourceId} manifest={sourceManifest} scale={scale} iconFailed={sourceIconFailed} />
          </div>
          {(d.facts.estado || d.facts.status || d.facts.tipo) && (
            <div className="mt-2 flex flex-wrap items-center text-muted-foreground" style={{ gap: px(7, scale, 5), fontSize: badgeStyle.fontSize }}>
              {(d.facts.estado || d.facts.status) && (
                <span className="font-semibold text-primary">
                  {localizeDetailLabel(d.facts.estado || d.facts.status, DETAIL_STATUS_ES, language, t)}
                </span>
              )}
              {(d.facts.estado || d.facts.status) && d.facts.tipo && <span aria-hidden="true">·</span>}
              {d.facts.tipo && <span>{d.facts.tipo}</span>}
            </div>
          )}
          {!!d.genres.length && (
            <div role="group" aria-label={t('Géneros')} className="mt-2 flex flex-wrap" style={{ gap: px(7, scale, 5) }}>
              {d.genres.slice(0, 6).map((g) => (
                <Badge key={g} variant="outline" className="rounded-none border-border/60 bg-secondary/30 px-2 py-0.5 text-secondary-foreground" style={badgeStyle}>
                  {localizeDetailLabel(g, DETAIL_GENRE_ES, language, t)}
                </Badge>
              ))}
            </div>
          )}
        </div>

        {(d.facts.publicacion || d.facts.periodicidad || d.facts.proximo) && (
          <div className="col-span-2 min-w-0 md:col-span-1 md:col-start-2">
            <div className="flex flex-wrap gap-x-2 text-muted-foreground" style={{ fontSize: fontPx(13, scale) }}>
              {d.facts.publicacion && <span>{t('Publicado')}: {d.facts.publicacion}</span>}
              {d.facts.periodicidad && <span>{t('Periodicidad')}: {d.facts.periodicidad}</span>}
              {d.facts.proximo && <span>{t('Próximo capítulo: {chapter}', { chapter: d.facts.proximo })}</span>}
            </div>
          </div>
        )}

        <div className="col-span-2 min-w-0 md:col-span-1 md:col-start-2">
          <div style={{ marginTop: px(4, scale, 3) }}>
            <div
              style={{
                maxHeight: expanded ? fullH : collapsedSynopsisHeight,
                overflow: 'hidden',
                transition: animate ? 'max-height 320ms cubic-bezier(0.4, 0, 0.2, 1)' : 'none',
                WebkitMaskImage: synMask,
                maskImage: synMask,
                fontSize: fontPx(15, scale)
              }}
              className="relative text-muted-foreground leading-relaxed"
              onTransitionEnd={(event) => {
                if (event.propertyName === 'max-height') setAnimate(false);
              }}
            >
              <p ref={synRef}>{synopsis}</p>
            </div>
            {overflow && (
              <div className="flex items-center gap-3" style={{ marginTop: SYNOPSIS_CONTROL_GAP }}>
                <span className="h-px flex-1 bg-border" />
                <button
                  type="button"
                  onClick={() => {
                    setAnimate(true);
                    setExpanded((v) => !v);
                  }}
                  aria-label={t(expanded ? 'Ver menos' : 'Ver más')}
                  aria-expanded={expanded}
                  className="grid place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent"
                  style={{ width: SYNOPSIS_CONTROL_SIZE, height: SYNOPSIS_CONTROL_SIZE }}
                >
                  <ChevronDown className={cn('w-4 h-4 transition-transform duration-300', expanded && 'rotate-180')} />
                </button>
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
          </div>
        </div>
      </div>

      <div
        className="flex flex-wrap items-center border-t border-border"
        style={{
          gap: px(8, scale, 6),
          marginTop: px(16, scale, 12),
          paddingTop: px(16, scale, 12)
        }}
      >
        {currentChapter ? (
          <Button
            className="shadow-none"
            onClick={(e) => {
              e.currentTarget.blur();
              saveDetailScroll(mangaUrl);
              if (settings.get().readerFullscreenOnChapter) enterReaderFullscreen();
              navigate(`/leer?u=${encodeURIComponent(currentChapter.url)}&m=${encodeURIComponent(mangaUrl)}&s=${encodeURIComponent(sourceId)}&t=${encodeURIComponent(d?.title || previewTitle || savedManga?.title || '')}&from=${fromParam}${readerBackParam}`);
            }}
            style={{
              height: px(40, scale, 33),
              minHeight: px(40, scale, 33),
              flexShrink: 0,
              paddingLeft: px(16, scale, 13),
              paddingRight: px(16, scale, 13),
              fontSize: fontPx(14, scale, 12)
            }}
          >
            {currentProgress ? (
              <BookOpen className="mr-2 shrink-0" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
            ) : (
              <Play className="mr-2 shrink-0" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
            )}
            {currentProgress ? 'Continuar' : 'Leer'} {currentChapterTitle}
            {currentProgress && (
              <span className="opacity-70 ml-2">
                · {currentProgress.page + 1}/{currentProgress.total || '?'}
              </span>
            )}
          </Button>
        ) : null}
        <div className="relative" ref={catMenuRef}>
          <Button
            variant="secondary"
            aria-expanded={!!catPick?.inline}
            aria-label={fav ? 'Cambiar categorías de la biblioteca' : 'Añadir a la biblioteca'}
            onClick={() => {
              if (catPick?.inline) {
                setCatPick(null);
                return;
              }
              const manga = {
                url: mangaUrl,
                title: d.title,
                cover: d.cover,
                type: d.facts.tipo,
                author,
                sourceId,
                sourceName: sourceManifest.name,
                sourceIcon: sourceManifest.icon
              };
              if (fav) {
                const saved = lib.fav(mangaUrl, sourceId);
                openCatMenu(manga, saved?.cats || []);
                return;
              }
              onAddClick();
            }}
            style={{
              height: px(40, scale, 33),
              minHeight: px(40, scale, 33),
              flexShrink: 0,
              paddingLeft: px(16, scale, 13),
              paddingRight: px(16, scale, 13),
              fontSize: fontPx(14, scale, 12)
            }}
          >
            <span className="inline-grid shrink-0">
              <span aria-hidden="true" className="invisible col-start-1 row-start-1 inline-flex items-center whitespace-nowrap">
                <Star className="mr-2" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
                {fav ? 'En biblioteca' : 'Añadir'}
              </span>
              <span aria-hidden="true" className="col-start-1 row-start-1 inline-flex items-center whitespace-nowrap">
                <Star
                  className={cn('mr-2 shrink-0', fav && 'fill-current text-amber-400')}
                  style={{ width: px(16, scale, 14), height: px(16, scale, 14) }}
                />
                {fav ? 'En biblioteca' : 'Añadir'}
              </span>
            </span>
            <ChevronDown
              className={cn('ml-2 transition-transform duration-200', catPick?.inline && 'rotate-180')}
              style={{ width: px(14, scale, 12), height: px(14, scale, 12) }}
            />
          </Button>

          {catPick?.inline && (
            <div ref={catPopupRef} role="group" aria-label={t('Categorías de la biblioteca')} className="absolute bottom-full left-0 z-[60] mb-2 w-56 max-w-[calc(100vw-2rem)] rounded-[6px] border border-border/70 bg-card px-2 py-1 pb-2 shadow-lg md:bottom-auto md:top-full md:mb-0 md:mt-2">
              <div className="relative">
                <div ref={categoryListRef} className="dd-scroll category-picker-list -mr-2 flex flex-col overflow-y-auto overscroll-contain pr-2" style={catPick.list.length > 6 ? { maxHeight: categoryRowHeight * 6 } : undefined}>
                  {catPick.list.map((c) => {
                    const on = catPick.selected.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        title={c.name}
                        onClick={() =>
                          setCatPick((p) => ({
                            ...p,
                            selected: on ? p.selected.filter((x) => x !== c.id) : [...p.selected, c.id]
                          }))
                        }
                        aria-pressed={on}
                        className={cn(
                          'relative flex w-full min-w-0 shrink-0 items-center justify-between gap-3 rounded-md text-left font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                          on
                            ? 'text-foreground'
                            : 'text-muted-foreground'
                        )}
                        style={{
                          paddingLeft: 0,
                          paddingRight: 0,
                          height: categoryRowHeight,
                          minHeight: categoryRowHeight,
                          maxHeight: categoryRowHeight,
                          paddingTop: 0,
                          paddingBottom: 0,
                          boxSizing: 'border-box',
                          fontSize: fontPx(13, scale, 11)
                        }}
                      >
                        <span className="min-w-0 truncate">{c.name}</span>
                        <span className={cn('grid shrink-0 place-items-center rounded border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40 bg-background')} style={{ width: px(16, scale, 13), height: px(16, scale, 13) }}>
                          {on && <Check aria-hidden="true" style={{ width: px(12, scale, 10), height: px(12, scale, 10) }} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {catPick.list.length > 6 && (
                  <>
                    <div className={cn('category-scroll-hint pointer-events-none absolute left-1/2 top-0 z-10 flex h-4 w-6 -translate-x-1/2 items-center justify-center rounded-sm bg-card/95 text-primary', categoryScroll.above ? 'opacity-80' : 'opacity-0')} data-visible={categoryScroll.above} aria-hidden="true">
                      <ChevronsUp className="category-scroll-cue category-scroll-cue--up h-4 w-4" />
                    </div>
                    <div className={cn('category-scroll-hint pointer-events-none absolute bottom-0 left-1/2 z-10 flex h-4 w-6 -translate-x-1/2 items-center justify-center rounded-sm bg-card/95 text-primary', categoryScroll.below ? 'opacity-80' : 'opacity-0')} data-visible={categoryScroll.below} aria-hidden="true">
                      <ChevronsDown className="category-scroll-cue h-4 w-4" />
                    </div>
                  </>
                )}
              </div>
              <div className="mt-1 pt-1">
                <Button
                  size="sm"
                  variant={catPickRemoves ? 'destructive' : 'default'}
                  className="w-full transition-colors duration-200 active:scale-100"
                  aria-label={catPickRemoves ? 'Eliminar manga de la biblioteca' : fav ? 'Guardar categorías' : 'Añadir manga a la biblioteca'}
                  disabled={catPick.selected.length === 0 && !catPickRemoves}
                  style={{
                    transform: 'none',
                    height: px(32, scale, 27),
                    fontSize: fontPx(13, scale, 11),
                    paddingLeft: px(12, scale, 9),
                    paddingRight: px(12, scale, 9)
                  }}
                  onClick={saveCatPick}
                >
                  {catPickRemoves ? 'Eliminar de biblioteca' : fav ? 'Guardar' : 'Añadir a biblioteca'}
                </Button>
              </div>
            </div>
          )}

        </div>
        {fav && (
          <Button
            type="button"
            variant="secondary"
            className="detail-square-control"
            disabled={refreshingDetail}
            title={t('Actualizar detalle desde la fuente')}
            aria-label={t('Actualizar detalle desde la fuente')}
            onClick={(event) => { event.currentTarget.blur(); void refreshLibraryDetail(); }}
            style={{
              height: px(40, scale, 33),
              minHeight: px(40, scale, 33),
              flexShrink: 0,
              paddingLeft: px(12, scale, 10),
              paddingRight: px(12, scale, 10),
              fontSize: fontPx(14, scale, 12)
            }}
          >
            <RefreshCw className={cn('mr-2 shrink-0', refreshingDetail && 'animate-spin')} style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
            {refreshingDetail ? 'Actualizando' : 'Actualizar'}
          </Button>
        )}
        <Button
          variant="secondary"
          className="active:scale-100"
          onClick={() => { void openTrackingFlow(); }}
          disabled={trackingFlowBusy}
          title={t('Seguimiento')}
          style={{
            height: px(40, scale, 33),
            minHeight: px(40, scale, 33),
            flexShrink: 0,
            paddingLeft: px(16, scale, 13),
            paddingRight: px(16, scale, 13),
            fontSize: fontPx(14, scale, 12)
          }}
        >
          {trackingFlowBusy
            ? <RefreshCw className="mr-2 shrink-0 animate-spin" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
            : linkedTrackingProviders.length > 0
              ? <span className="mr-2 inline-flex shrink-0 items-center gap-0.5">{linkedTrackingProviders.map((provider) => <TrackingProviderLogo key={provider} provider={provider} className="h-4 w-4" />)}</span>
              : <Link2 className="mr-2 shrink-0" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />}
          {t('Seguimiento')}
        </Button>
        {fav && migrationTargets.length > 0 && (
          <Button
            variant="secondary"
            className="active:scale-100"
            onClick={() => {
              setCatPick(null);
              setMigration({
                targetIds: migrationTargets.map((manifest) => manifest.id),
              });
            }}
            title="Migrar manga a otra extensión"
            style={{
              height: px(40, scale, 33),
              minHeight: px(40, scale, 33),
              flexShrink: 0,
              paddingLeft: px(16, scale, 13),
              paddingRight: px(16, scale, 13),
              fontSize: fontPx(14, scale, 12)
            }}
          >
            <ArrowRightLeft className="mr-2 shrink-0" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
            {t('Migrar')}
          </Button>
        )}
      </div>

      <Dialog
        open={trackingPickerOpen}
        onClose={() => setTrackingPickerOpen(false)}
        scale={scale}
        title="Seguimiento"
        description="Elige el servicio que quieres usar para este manga."
        hideDivider
        dialogStyle={{ maxWidth: px(360, scale, 320) }}
        headerPaddingTop={16}
        headerPaddingBottom={0}
        descriptionMarginTop={2}
        bodyPaddingTop={10}
        bodyPaddingBottom={16}
        bodyPaddingX={20}
      >
        {trackingServices === null ? (
          <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
            <RefreshCw className="h-4 w-4 animate-spin" />
            {t('Comprobando servicios…')}
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              {(!linkedTrackingProviders.length || linkedTrackingProviders.includes('anilist')) && <Button
                variant="secondary"
                className="min-w-0 w-full justify-start gap-2 px-3 text-left"
                title={t(trackingServices.anilist ? 'Buscar en AniList' : 'Conectar AniList')}
                aria-label={t(trackingServices.anilist ? 'Buscar en AniList' : 'Conectar AniList')}
                disabled={!!trackingConnectBusy}
                onClick={() => {
                  if (trackingServices.anilist) {
                    setTrackingPickerOpen(false);
                    setAniListOpen(true);
                  } else {
                    void connectTrackingService('anilist');
                  }
                }}
                style={{ height: px(52, scale, 44), fontSize: fontPx(14, scale, 12) }}
              >
                {trackingConnectBusy === 'anilist'
                  ? <RefreshCw className="h-4 w-4 animate-spin" />
                  : <TrackingProviderLogo provider="anilist" className="h-5 w-5" />}
                <span className="flex min-w-0 flex-col items-start leading-tight">
                  <span>AniList</span>
                  <span className="text-xs text-muted-foreground">{trackingServices.anilist ? t('Buscar') : t('Conectar')}</span>
                </span>
              </Button>}
              {(!linkedTrackingProviders.length || linkedTrackingProviders.includes('comick')) && <Button
                variant="secondary"
                className="min-w-0 w-full justify-start gap-2 px-3 text-left"
                title={t(trackingServices.comick ? 'Buscar en Comick' : 'Conectar Comick')}
                aria-label={t(trackingServices.comick ? 'Buscar en Comick' : 'Conectar Comick')}
                disabled={!!trackingConnectBusy}
                onClick={() => {
                  if (trackingServices.comick) {
                    setTrackingPickerOpen(false);
                    setComickOpen(true);
                  } else {
                    void connectTrackingService('comick');
                  }
                }}
                style={{ height: px(52, scale, 44), fontSize: fontPx(14, scale, 12) }}
              >
                {trackingConnectBusy === 'comick'
                  ? <RefreshCw className="h-4 w-4 animate-spin" />
                  : <TrackingProviderLogo provider="comick" className="h-5 w-5" />}
                <span className="flex min-w-0 flex-col items-start leading-tight">
                  <span>Comick</span>
                  <span className="text-xs text-muted-foreground">{trackingServices.comick ? t('Buscar') : t('Conectar')}</span>
                </span>
              </Button>}
              {(!linkedTrackingProviders.length || linkedTrackingProviders.includes('kanpaiwiki')) && <Button
                variant="secondary"
                className="min-w-0 w-full justify-start gap-2 px-3 text-left"
                title={t(trackingServices.kanpaiwiki ? 'Buscar en KanpaiWiki' : 'Conectar KanpaiWiki')}
                aria-label={t(trackingServices.kanpaiwiki ? 'Buscar en KanpaiWiki' : 'Conectar KanpaiWiki')}
                disabled={!!trackingConnectBusy}
                onClick={() => {
                  if (trackingServices.kanpaiwiki) {
                    setTrackingPickerOpen(false);
                    setKanpaiOpen(true);
                  } else {
                    void connectTrackingService('kanpaiwiki');
                  }
                }}
                style={{ height: px(52, scale, 44), fontSize: fontPx(14, scale, 12) }}
              >
                {trackingConnectBusy === 'kanpaiwiki'
                  ? <RefreshCw className="h-4 w-4 animate-spin" />
                  : <TrackingProviderLogo provider="kanpaiwiki" className="h-5 w-5" />}
                <span className="flex min-w-0 flex-col items-start leading-tight">
                  <span>KanpaiWiki</span>
                  <span className="text-xs text-muted-foreground">{trackingServices.kanpaiwiki ? t('Buscar') : t('Conectar')}</span>
                </span>
              </Button>}
            </div>
            {trackingConnectError && (
              <p role="alert" className="mt-3 text-center text-sm text-destructive">{trackingConnectError}</p>
            )}
          </>
        )}
      </Dialog>

      <AniListPanel
        mangaUrl={mangaUrl}
        sourceId={sourceId}
        title={d.title}
        sourceReadChapterCount={sourceReadChapterCount}
        open={aniListOpen}
        onClose={() => setAniListOpen(false)}
      />
      <ComickPanel
        mangaUrl={mangaUrl}
        sourceId={sourceId}
        title={d.title}
        open={comickOpen}
        onClose={() => setComickOpen(false)}
      />
      <KanpaiPanel
        mangaUrl={mangaUrl}
        sourceId={sourceId}
        title={d.title}
        open={kanpaiOpen}
        onClose={() => setKanpaiOpen(false)}
      />

      {err && (
        <div className="mt-4 flex flex-wrap items-center gap-3" role="status">
          <p className="min-w-0 break-words text-sm text-muted-foreground">
            {err}{d.chapters.length ? ' Se muestran los capítulos guardados.' : ''}
          </p>
          <Button size="sm" variant="secondary" onClick={() => setDetailRetry((attempt) => attempt + 1)}>{t('Reintentar')}</Button>
        </div>
      )}
      {chapters.length > 0 && <div className="border-t border-border pt-3" style={{ marginTop: px(20, scale, 14) }}>
        <div className="mb-2 flex flex-wrap items-center gap-1 md:gap-2">
          <button
            type="button"
            onClick={() => setAsc((v) => { chapterOrder.set(mangaUrl, !v); return !v; })}
            title={asc ? 'Orden: más antiguos primero' : 'Orden: más recientes primero'}
            aria-label={asc ? 'Cambiar a más recientes primero' : 'Cambiar a más antiguos primero'}
            className="grid place-items-center rounded-lg text-foreground"
            style={{ width: px(32, scale, 27), height: px(32, scale, 27) }}
          >
            <span className="relative grid place-items-center" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }}>
              <ArrowUp
                className={cn(
                  'col-start-1 row-start-1 transition-all duration-200',
                  asc ? 'opacity-0 -rotate-90' : 'opacity-100 rotate-0'
                )}
                style={{ width: px(16, scale, 14), height: px(16, scale, 14) }}
              />
              <ArrowDown
                className={cn(
                  'col-start-1 row-start-1 transition-all duration-200',
                  asc ? 'opacity-100 rotate-0' : 'opacity-0 rotate-90'
                )}
                style={{ width: px(16, scale, 14), height: px(16, scale, 14) }}
              />
            </span>
          </button>
          <Button
            size="sm"
            variant="secondary"
            title="Capítulos por fila"
            className="detail-square-control chapter-per-row hidden md:inline-flex"
            onClick={() => {
              const order = [1, 2, 3];
              const next = order[(order.indexOf(chaptersPerRow) + 1) % order.length];
              setChaptersPerRow(next);
              try {
                const map = JSON.parse(localStorage.getItem('cytlex:chaptersPerRowByManga') || '{}');
                map[mangaUrl] = next;
                localStorage.setItem('cytlex:chaptersPerRowByManga', JSON.stringify(map));
              } catch {}
            }}
            style={{
              height: px(32, scale, 27),
              fontSize: fontPx(13, scale, 11),
              paddingLeft: px(10, scale, 8),
              paddingRight: px(10, scale, 8)
            }}
          >
            {chaptersPerRow} por fila
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="current-chapter-jump aspect-square shrink-0 rounded-none bg-transparent p-0 text-foreground shadow-none hover:bg-transparent hover:text-foreground active:scale-100"
            title={currentChapter ? `Ir a ${currentChapter.title}` : 'No hay un capítulo actual'}
            aria-label={currentChapter ? `Ir al capítulo actual: ${currentChapter.title}` : 'No hay un capítulo actual'}
            disabled={!currentChapter}
            onClick={goToCurrentChapter}
            style={{
              width: px(32, scale, 27),
              height: px(32, scale, 27),
              minWidth: px(32, scale, 27),
              minHeight: px(32, scale, 27),
              aspectRatio: '1 / 1',
              boxSizing: 'border-box',
              flexShrink: 0
            }}
          >
            <Crosshair style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
          </Button>
          {chapterGroups.length > 1 && (
            <span className="ml-2 flex items-center gap-2">
              <span className="text-muted-foreground" style={{ fontSize: fontPx(13, scale, 11) }}>
                Orden:
              </span>
              <Button
                size="sm"
                variant="secondary"
                title="Orden de los capítulos"
                className="detail-square-control rounded-none"
                onClick={() => setChapterSort((v) => (v === 'chapter' ? 'scanlation' : 'chapter'))}
                style={{
                  height: px(32, scale, 27),
                  fontSize: fontPx(13, scale, 11),
                  paddingLeft: px(10, scale, 8),
                  paddingRight: px(10, scale, 8)
                }}
              >
                {chapterSort === 'chapter' ? 'Por capítulo' : 'Por scanlation'}
              </Button>
            </span>
          )}
          {chapterGroups.length > 1 && (
            <Dropdown
              scale={scale}
              value={selectedGroup}
              onChange={changeGroupFilter}
              ariaLabel="Filtrar por scanlation"
              buttonClassName="border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80"
              options={[
                { value: 'all', label: `Todos los scans (${d.chapters.length})` },
                ...chapterGroups.map((g) => ({ value: g, label: g }))
              ]}
              style={{ width: `min(100%, ${px(200, scale, 160)})`, maxWidth: '100%' }}
            />
          )}
        </div>
      </div>}

      {chapterList}

      {renderedChapterCount === visibleChapterCount && visibleChapterCount < chapters.length && (
        <div className="flex justify-center" style={{ paddingTop: px(16, scale, 12) }}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setChapterWindow({ key: chapterWindowKey, count: chapters.length })}
          >
            Mostrar siguientes {chapters.length - visibleChapterCount} capítulos
          </Button>
        </div>
      )}

      <Dialog
        open={!!markBefore}
        onClose={() => setMarkBefore(null)}
        scale={scale}
        hideDivider
        title={chaptersToMark.length ? 'Marcar capítulos anteriores' : 'Capítulos anteriores'}
        description={chaptersToMark.length
          ? `Se marcarán como leídos todos los capítulos anteriores al ${markBefore?.chapter.title}.`
          : 'Los capítulos anteriores ya están marcados como leídos.'}
        bodyPaddingTop={8}
      >
        <div className="flex justify-end gap-2" style={{ gap: px(8, scale, 6), paddingTop: px(4, scale, 3) }}>
          {chaptersToMark.length ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                style={{ height: px(36, scale, 30), padding: `${px(4, scale, 3)}px ${px(12, scale, 10)}px`, fontSize: fontPx(14, scale, 12), lineHeight: px(20, scale, 17) }}
                onClick={() => setMarkBefore(null)}
              >
                {t('Cancelar')}
              </Button>
              <Button
                size="sm"
                style={{ height: px(36, scale, 30), padding: `${px(4, scale, 3)}px ${px(12, scale, 10)}px`, fontSize: fontPx(14, scale, 12), lineHeight: px(20, scale, 17) }}
                onClick={() => {
                  progress.markMany(chaptersToMark.map((chapter) => chapter.url), sourceId, null, mangaUrl);
                  setProgressTick((t) => t + 1);
                  setMarkBefore(null);
                }}
              >
                Marcar
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              style={{ height: px(36, scale, 30), padding: `${px(4, scale, 3)}px ${px(12, scale, 10)}px`, fontSize: fontPx(14, scale, 12), lineHeight: px(20, scale, 17) }}
              onClick={() => setMarkBefore(null)}
            >
              Cerrar
            </Button>
          )}
        </div>
      </Dialog>

      <Dialog
        open={!!dup}
        onClose={() => {
          if (replacingDuplicate) return;
          setDup(null);
          setDuplicateReplaceError('');
        }}
        scale={scale}
        dialogStyle={{ maxWidth: px(512, scale, 400) }}
        title="Posible duplicado"
        description="Ya tienes guardado un manga con esta entrada, ¿estás seguro de querer reemplazarlo?"
        hideDivider
        headerPaddingTop={16}
        headerPaddingBottom={8}
        descriptionMarginTop={2}
        bodyPaddingTop={8}
        bodyPaddingBottom={16}
      >
        {dup && (
          <>
            <div className="space-y-2">
              {dup.list.map((f, i) => (
                <DuplicateRow
                  key={`${f.sourceId || 'leercapitulo'}|${f.url}`}
                  cover={storedCoverThumbnail(f) || f.cover}
                  fallbackCover={dup.pending.cover}
                  mangaUrl={f.url}
                  title={f.title}
                  author={f.author}
                  sourceId={f.sourceId}
                  scale={scale}
                  coverScale={duplicateCoverScale}
                  selected={dup.selectedIndex === i}
                  selectable={dup.list.length > 1}
                  onSelect={() => setDup((current) => current ? { ...current, selectedIndex: i } : current)}
                />
              ))}
            </div>
            {duplicateReplaceError && <p role="alert" className="text-sm text-destructive">{duplicateReplaceError}</p>}
            <div className="flex justify-end" style={{ gap: px(8, scale, 6), paddingTop: px(12, scale, 9) }}>
              <Button variant="secondary" disabled={replacingDuplicate} onClick={() => confirmDuplicateReplacement(dup.list[dup.selectedIndex], dup.pending)} style={{ height: px(40, scale, 33), padding: `0 ${px(16, scale, 12)}`, fontSize: fontPx(14, scale, 12) }}>
                {replacingDuplicate ? 'Reemplazando…' : 'Reemplazar'}
              </Button>
              <Button disabled={replacingDuplicate} onClick={() => { setDup(null); setDuplicateReplaceError(''); }} style={{ height: px(40, scale, 33), padding: `0 ${px(16, scale, 12)}`, fontSize: fontPx(14, scale, 12) }}>
                {t('Cancelar')}
              </Button>
            </div>
          </>
        )}
      </Dialog>

      <Dialog
        open={!!migration}
        onClose={() => setMigration(null)}
        scale={scale}
        ariaLabel="Seleccionar fuentes para migrar"
        bodyPaddingTop={16}
        bodyPaddingBottom={16}
        bodyPaddingX={16}
        dialogStyle={{ maxWidth: px(560, scale, 440) }}
      >
        {migration && (
          <>
            <MigrationSources
              manifests={installedExtensions}
              sourceId={sourceId}
              targetIds={migration.targetIds}
              onChange={(targetIds) => setMigration((state) => state ? { ...state, targetIds } : state)}
              scale={scale}
            />
            <div className="flex flex-wrap justify-end" style={{ gap: px(8, scale, 6), paddingTop: px(16, scale, 12) }}>
              <Button
                variant="secondary"
                onClick={() => setMigration(null)}
                style={{ height: px(36, scale, 30), padding: `0 ${px(12, scale, 10)}`, fontSize: fontPx(14, scale, 12) }}
              >
                {t('Cancelar')}
              </Button>
              <Button
                onClick={() => {
                  const main = document.querySelector('main');
                  if (main) detailScroll.set(mangaUrl, main.scrollTop);
                  const params = new URLSearchParams(loc.search);
                  params.set('migrationSearch', '1');
                  params.set('migrationTargets', migration.targetIds.join(','));
                  params.set('migrationQuery', d.title);
                  params.set('migrationSearchId', `${Date.now()}-${Math.random().toString(36).slice(2)}`);
                  setMigration(null);
                  navigate({ pathname: loc.pathname, search: `?${params.toString()}` });
                }}
                disabled={!migration.targetIds.length}
                style={{ height: px(36, scale, 30), padding: `0 ${px(12, scale, 10)}`, fontSize: fontPx(14, scale, 12) }}
              >
                Buscar
              </Button>
            </div>
          </>
        )}
      </Dialog>

    </div>
  );
}, (previous, next) => previous.active === next.active
  && previous.activeRef === next.activeRef
  && previous.locationOverride.pathname === next.locationOverride.pathname
  && previous.locationOverride.search === next.locationOverride.search);

export default Detail;
