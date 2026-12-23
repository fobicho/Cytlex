import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Loader2, Save, Search, Unlink } from 'lucide-react';
import { Button } from './ui/button.jsx';
import { Dialog } from './ui/dialog.jsx';
import { Dropdown } from './ui/dropdown.jsx';
import { Input } from './ui/input.jsx';
import { TrackingProviderLogo } from './TrackingProviderLogo.jsx';
import { comickList, COMICK_STATUS } from '../lib/comick.js';
import { comickSession } from '../lib/comickSession.js';
import { tracking } from '../lib/tracking.js';
import { useI18n } from '../lib/i18n.js';
import { useScale, px, fontPx } from '../lib/useScale.js';
import { settings } from '../lib/settings.js';
import { useResponsiveCoverSize } from '../lib/useResponsiveCoverSize.js';
import { TrackingStepper } from './TrackingStepper.jsx';
import { ReaderLoadingAnimation } from './ReaderLoadingAnimation.jsx';
import { waitForCoverImages } from '../lib/trackingSearch.js';

function titleOf(entry) {
  return entry?.title || entry?.titles?.find((item) => item.is_default)?.title || entry?.titles?.[0]?.title || 'Título sin nombre';
}

function coverOf(entry) {
  return entry?.cover_url || entry?.cover || '';
}

const PUBLICATION_STATUS = {
  RELEASING: 'En curso', FINISHED: 'Finalizado', PUBLISHING: 'En publicación',
  NOT_YET_RELEASED: 'Sin publicar', HIATUS: 'En pausa', CANCELLED: 'Cancelado',
  ongoing: 'En curso', completed: 'Finalizado', publishing: 'En publicación',
  hiatus: 'En pausa', cancelled: 'Cancelado', canceled: 'Cancelado'
};

function statusLabel(entry) {
  if (entry?.status_name) return COMICK_STATUS[entry.status] || entry.status_name;
  const status = entry?.publication_status ?? entry?.status;
  return PUBLICATION_STATUS[status] || '';
}

async function readComickEntry(hid) {
  try {
    return await comickList.entry(hid);
  } catch (error) {
    if (error?.status === 404) return null;
    throw error;
  }
}

export default function ComickPanel({ mangaUrl, sourceId, title, open, onClose }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const scale = useScale();
  const [coverSize, setCoverSize] = useState(() => settings.get().coverSize);
  const coverScale = useResponsiveCoverSize(coverSize) / 160;
  const [connected, setConnected] = useState(() => comickSession.status().connected);
  const [canWrite, setCanWrite] = useState(() => comickSession.status().canWrite);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [entryChecked, setEntryChecked] = useState(true);
  const [status, setStatus] = useState('1');
  const [chapter, setChapter] = useState('');
  const [rating, setRating] = useState('');
  const searchSequence = useRef(0);
  const latestChapter = Number(selected?.last_released_number);
  const chapterLimit = selected?.last_released_number != null
    && String(selected.last_released_number).trim() !== ''
    && Number.isFinite(latestChapter)
    ? latestChapter
    : undefined;

  useEffect(() => settings.subscribe((value) => setCoverSize(value.coverSize)), []);
  useEffect(() => comickSession.subscribe(() => {
    const current = comickSession.status();
    setConnected(current.connected);
    setCanWrite(current.canWrite);
  }), []);

  useEffect(() => tracking.subscribe(() => {
    const id = tracking.get(mangaUrl, sourceId)?.comickId;
    setSelected((current) => current?.hid === id ? current : null);
  }), [mangaUrl, sourceId]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const sequence = ++searchSequence.current;
    const current = comickSession.status();
    setConnected(current.connected);
    setCanWrite(current.canWrite);
    setError('');
    setQuery(title || '');
    setSelected(null);
    setResults([]);
    setIsFollowing(false);
    setEntryChecked(true);
    if (!current.connected) {
      return undefined;
    }

    const linkedId = tracking.get(mangaUrl, sourceId)?.comickId || '';
    const term = String(title || '').trim();
    setLoading(true);
    (async () => {
      if (linkedId) {
        const [existing, linkedTitle] = await Promise.all([
          readComickEntry(linkedId),
          comickList.title(linkedId)
        ]);
        if (!alive || searchSequence.current !== sequence) return;
        setSelected(existing || linkedTitle);
        setIsFollowing(!!existing);
        return;
      }
      if (term.length >= 2) {
        const entries = await comickList.searchTitles(term);
        const completeEntries = await waitForCoverImages(entries, coverOf);
        if (!alive || searchSequence.current !== sequence) return;
        setResults(completeEntries);
      }
    })()
      .catch((requestError) => { if (alive && searchSequence.current === sequence) setError(String(requestError?.message || requestError)); })
      .finally(() => { if (alive && searchSequence.current === sequence) setLoading(false); });
    return () => {
      alive = false;
      if (searchSequence.current === sequence) searchSequence.current += 1;
    };
  }, [open, mangaUrl, sourceId, title]);

  useEffect(() => {
    setStatus(String(isFollowing ? selected?.status || 1 : 1));
    setChapter(isFollowing && selected?.progress?.number != null ? String(selected.progress.number) : '');
    setRating(isFollowing && selected?.rating != null ? String(selected.rating) : '');
  }, [selected?.hid, selected?.rating, isFollowing]);

  const search = async (event) => {
    event?.preventDefault();
    const term = query.trim();
    if (term.length < 2) {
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
      const entries = await comickList.searchTitles(term);
      const completeEntries = await waitForCoverImages(entries, coverOf);
      if (searchSequence.current === sequence) setResults(completeEntries);
    } catch (requestError) {
      if (searchSequence.current === sequence) {
        setError(String(requestError?.message || requestError));
        setResults([]);
      }
    } finally {
      if (searchSequence.current === sequence) setLoading(false);
    }
  };

  const selectTitle = async (entry) => {
    searchSequence.current += 1;
    tracking.linkComick(mangaUrl, sourceId, entry.hid, coverOf(entry));
    setSelected(entry);
    setIsFollowing(false);
    setEntryChecked(false);
    setResults([]);
    setLoading(true);
    setError('');
    try {
      const existing = await readComickEntry(entry.hid);
      setSelected(existing || entry);
      setIsFollowing(!!existing);
      setEntryChecked(true);
    } catch (requestError) {
      setError(String(requestError?.message || requestError));
    } finally {
      setLoading(false);
    }
  };

  const unlink = () => {
    tracking.unlink(mangaUrl, sourceId, 'comick');
    setSelected(null);
    setIsFollowing(false);
    setEntryChecked(true);
    setError('');
    onClose();
  };

  const save = async () => {
    if (!selected || !canWrite || !entryChecked) return;
    if (rating.trim() && (!Number.isInteger(Number(rating)) || Number(rating) < 1 || Number(rating) > 10)) {
      setError(t('La puntuación de Comick debe ser un número entero entre 1 y 10.'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      const nextRating = rating.trim()
        ? Number(rating)
        : (isFollowing && selected.rating != null ? null : undefined);
      const ratingChanged = nextRating !== undefined && (!isFollowing || Number(nextRating) !== Number(selected.rating));
      const chapterNumber = Number(chapter);
      const nextChapter = Number.isFinite(chapterNumber)
        ? Math.min(chapterLimit ?? Number.MAX_SAFE_INTEGER, Math.max(0, chapterNumber))
        : 0;
      const updated = await comickList.saveEntry({
        hid: selected.hid,
        status: Number(status),
        progress: chapter.trim() ? { number: String(nextChapter) } : undefined,
        rating: ratingChanged ? nextRating : undefined,
        create: !isFollowing
      });
      const next = updated || { ...selected, status: Number(status), progress: chapter.trim() ? { number: chapter.trim() } : selected.progress, rating: rating.trim() ? Number(rating) : null };
      setSelected(next);
      setIsFollowing(true);
      onClose();
    } catch (requestError) {
      setError(String(requestError?.message || requestError));
    } finally {
      setSaving(false);
    }
  };

  const linkedInfo = [
    'Manga',
    statusLabel(selected),
    selected?.year || selected?.publication_year,
    selected?.last_released_number ? `${t('Último capítulo')}: ${selected.last_released_number}` : ''
  ].filter(Boolean);
  const initialStatus = String(isFollowing ? selected?.status || 1 : 1);
  const initialChapter = isFollowing && selected?.progress?.number != null ? String(selected.progress.number) : '';
  const initialRating = isFollowing && selected?.rating != null ? String(selected.rating) : '';
  const isDirty = !isFollowing || status !== initialStatus || chapter.trim() !== initialChapter || rating.trim() !== initialRating;
  const storedLinkedId = tracking.get(mangaUrl, sourceId)?.comickId || '';
  const openingLinked = !!storedLinkedId && !selected && !error;
  const hasSelectedTarget = !!selected || openingLinked;

  if (!open) return null;

  return (
    <Dialog
      open
      onClose={onClose}
      scale={scale}
      ariaLabel={t(hasSelectedTarget ? 'Seguimiento en Comick' : 'Buscar en Comick')}
      className={`max-w-2xl ${hasSelectedTarget ? 'max-h-[calc(100vh-3rem)] flex flex-col' : 'max-h-[calc(100dvh-2rem)] h-[min(44rem,calc(100dvh-2rem))] flex flex-col'}`}
      bodyClassName={hasSelectedTarget ? 'p-5 overflow-y-auto' : 'p-4 flex-1 min-h-0 flex flex-col'}
      bodyPaddingTop={hasSelectedTarget ? 24 : 16}
      bodyPaddingBottom={hasSelectedTarget ? 24 : 16}
      bodyPaddingX={hasSelectedTarget ? 24 : 16}
      scrollableBody={hasSelectedTarget}
    >
      {!connected ? (
        <div className="py-5 text-center">
          <p className="mb-4 text-sm text-muted-foreground">{t('Conecta Comick desde Ajustes para vincular y sincronizar el progreso.')}</p>
          <Button onClick={() => { onClose(); navigate('/ajustes?section=seguimiento'); }}>
            <TrackingProviderLogo provider="comick" className="mr-2 h-4 w-4" />{t('Ir a Ajustes')}
          </Button>
        </div>
      ) : (
        <>
          {!selected && !openingLinked && (
            <>
              <form
                className="flex shrink-0 gap-2"
                onSubmit={search}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-sm bg-secondary text-secondary-foreground">
                  <TrackingProviderLogo provider="comick" className="h-6 w-6" />
                </span>
                <div className="relative min-w-0 flex-1">
                  <Input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t('Títulos del manga…')}
                    aria-label={t('Buscar en Comick')}
                    autoFocus
                    className="h-9 border-border/70 bg-background pr-10"
                    style={{ fontSize: fontPx(14, scale, 12) }}
                  />
                  <button
                    type="submit"
                    aria-label={t('Buscar')}
                    disabled={loading || query.trim().length < 2}
                    className="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40"
                  >
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  </button>
                </div>
              </form>
              <div className="page-content-scroll mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {error && <p role="alert" className="flex items-center gap-2 text-sm text-destructive">{error}</p>}
                {!error && loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t('Buscando en Comick…')}</p>}
                {!error && !loading && results.length === 0 && query.trim().length >= 2 && (
                  <p className="text-sm text-muted-foreground">{t('Sin resultados para «{term}».', { term: query.trim() })}</p>
                )}
                {results.map((entry) => {
                  const cover = coverOf(entry);
                  const rating = entry.bayesian_rating ?? entry.rating;
                  const publicationStatus = statusLabel(entry);
                  const localizedPublicationStatus = publicationStatus ? t(publicationStatus) : '';
                  const resultInfo = ['Manga', entry.year, entry.country?.toUpperCase(), localizedPublicationStatus].filter(Boolean);
                  return (
                    <button
                      key={entry.hid}
                      type="button"
                      onClick={() => { void selectTitle(entry); }}
                      className="flex w-full items-start gap-3 rounded-md py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      {cover
                        ? <img src={cover} alt="" referrerPolicy="no-referrer" className="manga-cover-corners shrink-0 rounded-sm bg-black object-cover" style={{ width: px(108, scale, 81), height: px(144, scale, 108) }} />
                        : <span className="manga-cover-corners shrink-0 rounded-sm bg-secondary" style={{ width: px(108, scale, 81), height: px(144, scale, 108) }} />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{titleOf(entry)}</span>
                        {entry.author && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{entry.author}</span>}
                        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          {resultInfo.map((info, index) => <span key={`${info}-${index}`} className={`inline-flex items-center gap-1.5 ${info === localizedPublicationStatus ? 'font-semibold text-primary' : ''}`}>{index > 0 && <span aria-hidden="true">·</span>}{info}</span>)}
                        </span>
                        {entry.description && <span className="mt-2 line-clamp-2 text-xs text-muted-foreground">{entry.description}</span>}
                      </span>
                      <span className="shrink-0 text-right text-sm font-semibold" title={t(rating == null ? 'Sin valoración' : 'Puntuación media de los usuarios en Comick')}>
                        {rating ?? '–'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {openingLinked || (selected && loading) ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground">
              <ReaderLoadingAnimation />
            </div>
          ) : null}
          {!loading && selected && (
            <div>
              <div className="flex gap-5">
                <div className="shrink-0" style={{ width: px(144 * coverScale, scale, 96) }}>
                  {coverOf(selected)
                    ? <img src={coverOf(selected)} alt="" referrerPolicy="no-referrer" className="manga-cover-corners w-full aspect-[5/7] rounded-sm bg-black object-cover" />
                    : <span className="manga-cover-corners block w-full aspect-[5/7] rounded-sm bg-secondary" />}
                  {selected.url && <a href={selected.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs text-primary hover:underline"><ExternalLink className="h-3.5 w-3.5" />{t('Ver en Comick')}</a>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-lg font-bold leading-snug">{titleOf(selected)}</div>
                      {selected.author && <div className="mt-0.5 text-sm text-muted-foreground">{selected.author}</div>}
                    </div>
                    <Button variant="ghost" size="icon" title={t('Desvincular')} aria-label={t('Desvincular')} onClick={unlink}>
                      <Unlink className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {linkedInfo.map((info, index) => <span key={`${info}-${index}`} className="inline-flex items-center gap-1.5">{index > 0 && <span aria-hidden="true">·</span>}{info}</span>)}
                  </div>
                  {canWrite ? (
                    <div className="mt-4">
                      <div className="grid grid-cols-3 gap-3">
                        <label className="block text-xs text-muted-foreground">
                          <span>{t('Estado')}</span>
                          <Dropdown value={status} onChange={setStatus} ariaLabel="Estado" className="mt-1 h-8" portal options={Object.entries(COMICK_STATUS).map(([value, label]) => ({ value, label }))} />
                        </label>
                        <label className="block text-xs text-muted-foreground">
                          <span>{t('Capítulos leídos')}</span>
                          <TrackingStepper value={chapter} onChange={setChapter} min={0} max={chapterLimit} step={1} placeholder="–" />
                        </label>
                        <label className="block text-xs text-muted-foreground">
                          <span>{t('Puntuación')} (1-10)</span>
                          <TrackingStepper value={rating} onChange={setRating} min={1} max={10} placeholder="–" />
                        </label>
                      </div>
                      <div className="mt-4 flex justify-end">
                        <Button size="sm" onClick={save} disabled={saving || !entryChecked || !isDirty}>
                          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{t('Guardar')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-muted-foreground">{t('La cuenta no concedió permiso de escritura. Vuelve a conectar Comick para editar o sincronizar el progreso.')}</p>
                  )}
                  {error && <p role="alert" className="mt-3 text-sm text-destructive" style={{ fontSize: fontPx(13, scale) }}>{error}</p>}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
