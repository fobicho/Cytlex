import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Link2, Loader2, Save, Search, Unlink, Users } from 'lucide-react';
import { Badge } from './ui/badge.jsx';
import { Button } from './ui/button.jsx';
import { Dialog } from './ui/dialog.jsx';
import { Dropdown } from './ui/dropdown.jsx';
import { Input } from './ui/input.jsx';
import { TrackingProviderLogo } from './TrackingProviderLogo.jsx';
import { kanpaiSession } from '../lib/kanpaiSession.js';
import { tracking } from '../lib/tracking.js';
import { useI18n } from '../lib/i18n.js';
import { useScale, px, fontPx } from '../lib/useScale.js';
import { settings } from '../lib/settings.js';
import { useResponsiveCoverSize } from '../lib/useResponsiveCoverSize.js';
import { TrackingStepper } from './TrackingStepper.jsx';
import { TrackingDateField } from './TrackingDateField.jsx';
import { ReaderLoadingAnimation } from './ReaderLoadingAnimation.jsx';
import { waitForCoverImages } from '../lib/trackingSearch.js';
import KanpaiRelationsDialog from './KanpaiRelationsDialog.jsx';

const MEDIA_STATUS = {
  FINISHED: 'Finalizado',
  RELEASING: 'En curso',
  PUBLISHING: 'En publicación',
  NOT_YET_RELEASED: 'Sin publicar',
  HIATUS: 'En pausa',
  CANCELLED: 'Cancelado'
};

const LIST_STATUS = {
  WATCHING: 'Leyendo',
  COMPLETED: 'Completado',
  PLANNING: 'Planeando',
  DROPPED: 'Abandonado',
  PAUSED: 'En pausa',
  REPEATING: 'Repitiendo'
};

const KANPAI_GENRE_ES = {
  ACTION: 'Acción', ADVENTURE: 'Aventura', COMEDY: 'Comedia', DRAMA: 'Drama',
  FANTASY: 'Fantasía', HORROR: 'Terror', 'MAHOU SHOUJO': 'Chica mágica', MUSIC: 'Música',
  MYSTERY: 'Misterio', PSYCHOLOGICAL: 'Psicológico', 'SCI-FI': 'Ciencia ficción',
  'SLICE OF LIFE': 'Recuentos de la vida', SPORTS: 'Deportes', SUPERNATURAL: 'Sobrenatural',
  THRILLER: 'Suspenso', TRAGEDY: 'Tragedia'
};
const KANPAI_FORMAT_LABELS = {
  MANGA: 'Manga', NOVEL: 'Novela', ONE_SHOT: 'One-shot', MANHWA: 'Manhwa',
  MANHUA: 'Manhua', DOUJINSHI: 'Doujin', LIGHT_NOVEL: 'Novela ligera'
};

const AUTHOR_ROLES = new Set(['AUTHOR', 'WRITER', 'STORY', 'ORIGINAL_STORY']);
const mediaDetailsById = new Map();

const titleOf = (media) => media?.title?.spanish || media?.title?.english || media?.title?.romaji || media?.title?.native || 'Sin título';
const coverOf = (media) => media?.cover?.large || media?.cover?.medium || '';
const genresOf = (media) => (Array.isArray(media?.genres) ? media.genres : []).map((genre) => typeof genre === 'string' ? genre : genre?.name).filter(Boolean);
const compact = (value) => {
  const number = Number(value);
  return number >= 1000 ? `${(number / 1000).toFixed(number >= 10000 ? 0 : 1)}k` : String(number);
};
const formatMediaDate = (date, language) => {
  const year = Number(date?.year);
  if (!year) return '';
  const value = new Date(Date.UTC(year, Math.max(0, Number(date.month || 1) - 1), Number(date.day || 1)));
  const options = { year: 'numeric', ...(date.month ? { month: 'short' } : {}), ...(date.day ? { day: 'numeric' } : {}) };
  return new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-ES', options).format(value);
};
const formatLabel = (media, t) => {
  const format = String(media?.format || media?.type || '').trim();
  if (!format) return '';
  const key = format.toLocaleUpperCase('en');
  const normalized = KANPAI_FORMAT_LABELS[key]
    || format.replaceAll('_', ' ').toLocaleLowerCase('en').replace(/(^|[\s-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase('en')}`);
  return t(normalized);
};
const genreLabel = (genre, language, t) => {
  const key = String(genre || '').trim().toLocaleUpperCase('en');
  const spanish = KANPAI_GENRE_ES[key];
  if (spanish) return language === 'es' ? spanish : t(spanish);
  return key.toLocaleLowerCase('en').replace(/(^|[\s-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase('en')}`);
};

function kanpaiAuthors(media) {
  const names = (Array.isArray(media?.staff) ? media.staff : [])
    .filter((credit) => credit?.roles?.some((role) => AUTHOR_ROLES.has(role)))
    .map((credit) => credit?.person?.name?.full)
    .filter(Boolean);
  return [...new Set(names)].join(', ') || media?.author || '';
}

function loadMediaDetails(id) {
  const key = String(id);
  if (!mediaDetailsById.has(key)) {
    const request = kanpaiSession.request(`/media/${encodeURIComponent(key)}`, { params: { include: 'staff' } })
      .then((response) => response.data || null)
      .catch((error) => {
        mediaDetailsById.delete(key);
        throw error;
      });
    mediaDetailsById.set(key, request);
  }
  return mediaDetailsById.get(key);
}

async function completeSearchResults(items) {
  const complete = [...items];
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(4, complete.length) }, async () => {
    while (nextIndex < complete.length) {
      const index = nextIndex++;
      const item = complete[index];
      if (!item?.id) continue;
      try {
        const details = await loadMediaDetails(item.id);
        if (details) complete[index] = { ...item, ...details };
      } catch {}
    }
  });
  await Promise.all(workers);
  return waitForCoverImages(complete, coverOf);
}

function KanpaiSearchResult({ media, onSelect, mediaInfo, language, t, scale, coverScale }) {
  const author = kanpaiAuthors(media);
  const genres = genresOf(media);
  const status = t(MEDIA_STATUS[media?.status] || media?.status || '');
  const infoItems = mediaInfo.split(/\s+\u00b7\s+/u);
  const rating = media.averageScore ?? media.bayesian_rating
    ?? (media.stats?.scored_count > 0 ? media.stats.score : null);

  return (
    <button
      type="button"
      onClick={() => { void onSelect(media); }}
      className="flex w-full items-start gap-3 rounded-md py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      {coverOf(media)
        ? <img src={coverOf(media)} alt="" referrerPolicy="no-referrer" className="manga-cover-corners shrink-0 rounded-sm bg-black object-cover" style={{ width: px(108 * coverScale, scale, 81), height: px(144 * coverScale, scale, 108) }} />
        : <span className="manga-cover-corners shrink-0 rounded-sm bg-secondary" style={{ width: px(108 * coverScale, scale, 81), height: px(144 * coverScale, scale, 108) }} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{titleOf(media)}</span>
        {author && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{author}</span>}
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {infoItems.map((info, index) => <span key={`${info}-${index}`} className={info === status ? 'font-semibold text-primary' : ''}>{index > 0 && <span aria-hidden="true"> · </span>}{info}</span>)}
        </span>
        {!!genres.length && (
          <span role="group" aria-label={t('Géneros')} className="mt-2 flex flex-wrap gap-1.5">
            {genres.slice(0, 6).map((genre) => <Badge key={genre} variant="outline" className="rounded-none border-border/60 bg-secondary/30 px-2 py-0.5 text-secondary-foreground" style={{ fontSize: fontPx(12, scale, 10) }}>{genreLabel(genre, language, t)}</Badge>)}
          </span>
        )}
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-sm font-semibold" title={t(rating == null ? 'Sin valoración' : 'Puntuación media de los usuarios en KanpaiWiki')}>{rating ?? '–'}</span>
        {(media.popularity ?? media.stats?.members_count) != null && (
          <span className="block text-muted-foreground" style={{ fontSize: fontPx(11, scale, 9) }} title={t('Personas con esta obra en KanpaiWiki')}>
            {compact(media.popularity ?? media.stats.members_count)}
          </span>
        )}
      </span>
    </button>
  );
}

async function readListEntry(mediaId) {
  try {
    return (await kanpaiSession.request(`/me/list/${encodeURIComponent(mediaId)}`)).data || null;
  } catch (error) {
    if (error?.status === 404) return null;
    throw error;
  }
}

export default function KanpaiPanel({ mangaUrl, sourceId, title, open, onClose }) {
  const { language, t } = useI18n();
  const navigate = useNavigate();
  const scale = useScale();
  const [coverSize, setCoverSize] = useState(() => settings.get().coverSize);
  const coverScale = useResponsiveCoverSize(coverSize) / 160;
  const [connected, setConnected] = useState(() => kanpaiSession.status().connected);
  const [canWrite, setCanWrite] = useState(() => kanpaiSession.status().canWrite);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [linked, setLinked] = useState(null);
  const [listEntry, setListEntry] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('WATCHING');
  const [score, setScore] = useState('');
  const [progressValue, setProgressValue] = useState('');
  const [startedAt, setStartedAt] = useState('');
  const [finishedAt, setFinishedAt] = useState('');
  const [repeatCount, setRepeatCount] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [entryChecked, setEntryChecked] = useState(true);
  const [showRelations, setShowRelations] = useState(false);
  const searchSequence = useRef(0);

  useEffect(() => settings.subscribe((value) => setCoverSize(value.coverSize)), []);
  useEffect(() => kanpaiSession.subscribe(() => {
    const current = kanpaiSession.status();
    setConnected(current.connected);
    setCanWrite(current.canWrite);
  }), []);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const sequence = ++searchSequence.current;
    setError('');
    setQuery(title || '');
    setResults([]);
    setLinked(null);
    setListEntry(null);
    setEntryChecked(true);
    const current = kanpaiSession.status();
    setConnected(current.connected);
    setCanWrite(current.canWrite);
    if (!current.connected) {
      setResults([]);
      setLinked(null);
      setListEntry(null);
      return undefined;
    }
    const linkedId = tracking.get(mangaUrl, sourceId)?.kanpaiId || null;
    setLoading(true);
    (async () => {
      if (linkedId) {
        setEntryChecked(false);
        const mediaPromise = kanpaiSession.request(`/media/${encodeURIComponent(linkedId)}`, { params: { include: 'staff' } })
          .then((response) => {
            const media = response.data || null;
            if (alive) setLinked(media);
            return media;
          });
        const entryPromise = readListEntry(linkedId).then((entry) => {
          if (alive) {
            setListEntry(entry);
            setEntryChecked(true);
          }
          return entry;
        });
        await Promise.all([mediaPromise, entryPromise]);
        if (!alive) return;
      } else {
        setLinked(null);
        setListEntry(null);
      }
      const anilistId = tracking.get(mangaUrl, sourceId)?.id;
      if (!linkedId) {
        const lookupPromise = anilistId
          ? kanpaiSession.request('/media/lookup', { params: { anilist_id: anilistId } })
            .then((lookup) => (lookup.data || []).map((item) => item.media).filter(Boolean))
            .catch(() => [])
          : Promise.resolve([]);
        const searchPromise = kanpaiSession.request('/media', { params: { search: title || '', type: 'MANGA', limit: 12 } });
        const [suggestions, search] = await Promise.all([lookupPromise, searchPromise]);
        if (!alive) return;
        const results = [...suggestions, ...(search.data || [])]
          .filter((item, index, list) => item?.id && list.findIndex((candidate) => candidate?.id === item.id) === index);
        const completeResults = await completeSearchResults(results);
        if (!alive || searchSequence.current !== sequence) return;
        setResults(completeResults);
      } else {
        setResults([]);
      }
    })()
      .catch((requestError) => { if (alive && searchSequence.current === sequence) setError(String(requestError?.message || requestError)); })
      .finally(() => { if (alive && searchSequence.current === sequence) setLoading(false); });
    return () => {
      alive = false;
      if (searchSequence.current === sequence) searchSequence.current += 1;
    };
  }, [open, mangaUrl, sourceId, title]);

  const search = async (event) => {
    event?.preventDefault();
    if (!query.trim()) {
      searchSequence.current += 1;
      setLoading(false);
      setResults([]);
      return;
    }
    const sequence = ++searchSequence.current;
    setLoading(true);
    setError('');
    setResults([]);
    try {
      const response = await kanpaiSession.request('/media', { params: { search: query.trim(), type: 'MANGA', limit: 20 } });
      const completeResults = await completeSearchResults(response.data || []);
      if (searchSequence.current === sequence) setResults(completeResults);
    } catch (requestError) {
      if (searchSequence.current === sequence) setError(String(requestError?.message || requestError));
    } finally {
      if (searchSequence.current === sequence) setLoading(false);
    }
  };

  const link = async (media) => {
    tracking.linkKanpai(mangaUrl, sourceId, media.id, coverOf(media));
    setLinked(media);
    setResults([]);
    setEntryChecked(false);
    setLoading(true);
    setError('');
    try {
      const detailsPromise = loadMediaDetails(media.id)
        .then((details) => { if (details) setLinked(details); })
        .catch(() => {});
      const [entry] = await Promise.all([readListEntry(media.id), detailsPromise]);
      setListEntry(entry);
      setEntryChecked(true);
    } catch (requestError) {
      setError(String(requestError?.message || requestError));
    } finally {
      setLoading(false);
    }
  };

  const unlink = () => {
    tracking.unlink(mangaUrl, sourceId, 'kanpaiwiki');
    setLinked(null);
    setListEntry(null);
    setEntryChecked(true);
    onClose();
  };

  useEffect(() => {
    setStatus(listEntry?.status || 'WATCHING');
    setScore(listEntry?.score == null ? '' : String(listEntry.score));
    setProgressValue(listEntry?.progress == null ? '' : String(listEntry.progress));
    setStartedAt(listEntry?.started_at || '');
    setFinishedAt(listEntry?.finished_at || '');
    setRepeatCount(String(listEntry?.repeat_count ?? 0));
    setNotes(listEntry?.notes || '');
  }, [linked?.id, listEntry?.status, listEntry?.score, listEntry?.progress, listEntry?.started_at, listEntry?.finished_at, listEntry?.repeat_count, listEntry?.notes]);

  const save = async () => {
    if (!linked || !entryChecked || !canWrite) return;
    setSaving(true);
    setError('');
    try {
      const patch = { status };
      patch.score = score.trim() ? Math.min(100, Math.max(1, Number.parseInt(score, 10) || 1)) : null;
      if (progressValue.trim() !== '') {
        const requestedProgress = Number.parseInt(progressValue, 10) || 0;
        const chapterLimit = linked?.chapters == null ? Number.MAX_SAFE_INTEGER : Number(linked.chapters);
        patch.progress = Math.min(Number.isFinite(chapterLimit) ? chapterLimit : Number.MAX_SAFE_INTEGER, Math.max(0, requestedProgress));
      }
      patch.started_at = startedAt || null;
      patch.finished_at = finishedAt || null;
      patch.repeat_count = Math.max(0, Number.parseInt(repeatCount, 10) || 0);
      patch.notes = notes;
      const response = await kanpaiSession.request(`/me/list/${encodeURIComponent(linked.id)}`, {
        method: listEntry ? 'PATCH' : 'PUT',
        body: patch
      });
      setListEntry(response.data || { ...(listEntry || {}), ...patch });
      setEntryChecked(true);
      onClose();
    } catch (requestError) {
      setError(String(requestError?.message || requestError));
    } finally {
      setSaving(false);
    }
  };

  const mediaInfo = (media) => [
    formatLabel(media, t),
    t(MEDIA_STATUS[media?.status] || media?.status || ''),
    formatMediaDate(media?.start_date, language),
    media?.chapters != null ? `${media.chapters} ${t('capítulos')}` : ''
  ].filter(Boolean).join(' · ');

  const linkedInfo = useMemo(() => mediaInfo(linked), [linked, t]);
  const linkedAuthors = kanpaiAuthors(linked);
  const initialStatus = listEntry?.status || 'WATCHING';
  const initialScore = listEntry?.score == null ? '' : String(listEntry.score);
  const initialProgress = listEntry?.progress == null ? '' : String(listEntry.progress);
  const initialStartedAt = listEntry?.started_at || '';
  const initialFinishedAt = listEntry?.finished_at || '';
  const initialRepeatCount = String(listEntry?.repeat_count ?? 0);
  const initialNotes = listEntry?.notes || '';
  const isDirty = !listEntry || status !== initialStatus || score.trim() !== initialScore || progressValue.trim() !== initialProgress
    || startedAt !== initialStartedAt || finishedAt !== initialFinishedAt || repeatCount !== initialRepeatCount || notes !== initialNotes;
  const storedLinkedId = tracking.get(mangaUrl, sourceId)?.kanpaiId || '';
  const openingLinked = !!storedLinkedId && !linked && !error;
  const hasSelectedTarget = !!linked || openingLinked;

  if (!open) return null;

  return (
    <Dialog
      open
      onClose={onClose}
      scale={scale}
      ariaLabel={t(hasSelectedTarget ? 'Seguimiento en KanpaiWiki' : 'Buscar en KanpaiWiki')}
      className={`max-w-2xl ${hasSelectedTarget ? 'max-h-[calc(100vh-3rem)] flex flex-col' : 'max-h-[calc(100dvh-2rem)] h-[min(44rem,calc(100dvh-2rem))] flex flex-col'}`}
      bodyClassName={hasSelectedTarget ? 'p-5 overflow-y-auto' : 'p-4 flex-1 min-h-0 flex flex-col'}
      bodyPaddingTop={hasSelectedTarget ? 24 : 16}
      bodyPaddingBottom={hasSelectedTarget ? 24 : 16}
      bodyPaddingX={hasSelectedTarget ? 24 : 16}
      scrollableBody={hasSelectedTarget}
    >
      {!connected ? (
        <div className="py-5 text-center">
          <p className="text-sm text-muted-foreground mb-4">{t('Conecta KanpaiWiki desde Ajustes para vincular y sincronizar el progreso.')}</p>
          <Button onClick={() => { onClose(); navigate('/ajustes?section=seguimiento'); }}>
            <Link2 className="w-4 h-4 mr-2" />{t('Ir a Ajustes')}
          </Button>
        </div>
      ) : (
        <>
          {!linked && !openingLinked && (
            <>
              <form onSubmit={search} className="flex shrink-0 gap-2">
                <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-sm bg-secondary text-secondary-foreground">
                  <TrackingProviderLogo provider="kanpaiwiki" className="h-6 w-6" />
                </span>
                <div className="relative min-w-0 flex-1">
                  <Input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t('Títulos del manga…')}
                    aria-label={t('Buscar en KanpaiWiki')}
                    autoFocus
                    className="h-9 border-border/70 bg-background pr-10"
                    style={{ fontSize: fontPx(14, scale, 12) }}
                  />
                  <button
                    type="submit"
                    aria-label={t('Buscar')}
                    disabled={loading || !query.trim()}
                    className="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40"
                  >
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  </button>
                </div>
              </form>
              <div className="page-content-scroll mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {error && <p role="alert" className="flex items-center gap-2 text-sm text-destructive">{error}</p>}
                {!error && loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t('Buscando en KanpaiWiki…')}</p>}
                {!error && !loading && !results.length && query.trim() && <p className="text-sm text-muted-foreground">{t('Sin resultados para «{term}».', { term: query.trim() })}</p>}
                {results.map((media) => (
                  <KanpaiSearchResult
                    key={media.id}
                    media={media}
                    onSelect={link}
                    mediaInfo={mediaInfo(media)}
                    language={language}
                    t={t}
                    scale={scale}
                    coverScale={coverScale}
                  />
                ))}
              </div>
            </>
          )}

          {openingLinked || (linked && loading) ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground">
              <ReaderLoadingAnimation />
            </div>
          ) : null}
          {!loading && linked && (
            <div>
              <div className="flex gap-5">
                <div className="shrink-0" style={{ width: px(144 * coverScale, scale, 96) }}>
                  {coverOf(linked)
                    ? <img src={coverOf(linked)} alt="" referrerPolicy="no-referrer" className="manga-cover-corners w-full aspect-[5/7] rounded-sm bg-black object-cover" />
                    : <span className="manga-cover-corners block w-full aspect-[5/7] rounded-sm bg-secondary" />}
                  {linked.url && <a href={linked.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs text-primary hover:underline"><ExternalLink className="h-3.5 w-3.5" />{t('Ver en KanpaiWiki')}</a>}
                  <button type="button" onClick={() => setShowRelations(true)} className="mt-2 inline-flex items-center justify-start gap-1.5 text-left text-xs text-muted-foreground transition-colors hover:text-foreground">
                    <Users className="h-3.5 w-3.5 shrink-0" /><span className="text-left">{t('Ver relaciones')}</span>
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-lg font-bold leading-snug">{titleOf(linked)}</div>
                      {linkedAuthors && <div className="mt-0.5 text-sm text-muted-foreground">{linkedAuthors}</div>}
                    </div>
                    <Button variant="ghost" size="icon" title={t('Desvincular')} aria-label={t('Desvincular')} onClick={unlink}><Unlink className="h-4 w-4" /></Button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {linkedInfo && <span>{linkedInfo}</span>}
                  </div>
                  <div className="mt-4">
                    {!canWrite && <p className="mb-3 text-sm text-muted-foreground">{t('Permiso de escritura no concedido. KanpaiWiki no recibirá cambios de progreso.')}</p>}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <label className="order-1 block text-xs text-muted-foreground">
                        <span>{t('Estado')}</span>
                        <Dropdown value={status} onChange={setStatus} ariaLabel="Estado" className="mt-1 h-8" portal options={Object.entries(LIST_STATUS).map(([value, label]) => ({ value, label }))} />
                      </label>
                      <label className="order-2 block text-xs text-muted-foreground">
                        <span>{t('Capítulos leídos')}</span>
                        <TrackingStepper value={progressValue} onChange={setProgressValue} min={0} max={linked?.chapters ?? undefined} placeholder="–" disabled={!canWrite} />
                      </label>
                      <label className="order-3 block text-xs text-muted-foreground">
                        <span>{t('Puntuación')} (1-100)</span>
                        <TrackingStepper value={score} onChange={setScore} min={1} max={100} placeholder="–" disabled={!canWrite} />
                      </label>
                      <label className="order-5 block text-xs text-muted-foreground sm:order-4">
                        <span>{t('Inicio')}</span>
                        <TrackingDateField value={startedAt} onChange={setStartedAt} disabled={!canWrite} />
                      </label>
                      <label className="order-6 block text-xs text-muted-foreground sm:order-5">
                        <span>{t('Fin')}</span>
                        <TrackingDateField value={finishedAt} onChange={setFinishedAt} disabled={!canWrite} align="end" />
                      </label>
                      <label className="order-4 block text-xs text-muted-foreground sm:order-6">
                        <span>{t('Relecturas')}</span>
                        <TrackingStepper value={repeatCount} onChange={setRepeatCount} min={0} disabled={!canWrite} />
                      </label>
                    </div>
                    <label className="mt-3 block text-xs text-muted-foreground">
                      <span>{t('Notas')}</span>
                      <textarea
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                        disabled={!canWrite}
                        rows={5}
                        className="tracking-field-input mt-1 w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      />
                    </label>
                    <div className="mt-4 flex justify-end">
                      <Button size="sm" onClick={save} disabled={saving || loading || !canWrite || !entryChecked || !isDirty}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{t('Guardar')}
                      </Button>
                    </div>
                  </div>
                  {error && <p role="alert" className="mt-3 text-sm text-destructive" style={{ fontSize: fontPx(13, scale) }}>{error}</p>}
                </div>
              </div>
            </div>
          )}
          <KanpaiRelationsDialog open={showRelations} onClose={() => setShowRelations(false)} mediaId={linked?.id} />
        </>
      )}
    </Dialog>
  );
}
