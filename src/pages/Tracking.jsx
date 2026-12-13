import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Loader2, AlertTriangle, BookOpen, ArrowLeft, RefreshCw, Pencil, Save, ExternalLink, ArrowUpDown, Search, X } from 'lucide-react';
import { session } from '../lib/session.js';
import { anilistList, setScoreScale } from '../lib/anilist.js';
import { lib } from '../lib/library.js';
import { tracking } from '../lib/tracking.js';
import { Badge } from '../components/ui/badge.jsx';
import { Button } from '../components/ui/button.jsx';
import { Input } from '../components/ui/input.jsx';
import { Dialog } from '../components/ui/dialog.jsx';
import { EmptyState } from '../components/ui/empty-state.jsx';
import { AniListEntryForm } from '../components/AniListPanel.jsx';
import { cn } from '../lib/utils.js';
import { useScale, px, fontPx } from '../lib/useScale.js';
import { settings } from '../lib/settings.js';
import { useResponsiveCoverSize } from '../lib/useResponsiveCoverSize.js';
import { useI18n } from '../lib/i18n.js';
import ComickTracking from '../components/ComickTracking.jsx';
import KanpaiTracking from '../components/KanpaiTracking.jsx';
import { attachHorizontalScrollFade, revealHorizontalScrollItem } from '../lib/horizontalScrollFade.js';
import { usePerformanceMode } from '../lib/usePerformanceMode.js';

const STATUS_ES = {
  CURRENT: 'Leyendo',
  PLANNING: 'Planeando',
  COMPLETED: 'Completado',
  DROPPED: 'Abandonado',
  PAUSED: 'En pausa',
  REPEATING: 'Repitiendo'
};

const STATUS_ORDER = ['CURRENT', 'PLANNING', 'PAUSED', 'REPEATING', 'COMPLETED', 'DROPPED'];
const ENTRY_SORTS = [
  { value: 'title', label: 'Título (A-Z)', buttonLabel: 'A-Z' },
  { value: 'score', label: 'Puntuación (mayor a menor)', buttonLabel: 'Puntuación' },
  { value: 'progress', label: 'Capítulos leídos (mayor a menor)', buttonLabel: 'Capítulos' },
  { value: 'updated', label: 'Actualizados recientemente', buttonLabel: 'Recientes' }
];
const SCORE_DENOMINATOR = {
  POINT_100: 100,
  POINT_10: 10,
  POINT_10_DECIMAL: 10,
  POINT_5: 5,
  POINT_3: 3
};

export default function Tracking({ embedded = false, provider: embeddedProvider, onProviderChange, onBack }) {
  const location = useLocation();
  const navigate = useNavigate();
  const provider = embedded ? embeddedProvider : new URLSearchParams(location.search).get('provider');
  const changeProvider = (nextProvider) => {
    if (embedded) onProviderChange?.(nextProvider);
    else navigate(nextProvider && nextProvider !== 'anilist' ? `/seguimiento?provider=${nextProvider}` : '/seguimiento');
  };
  return provider === 'comick'
    ? <ComickTracking embedded={embedded} onProviderChange={changeProvider} onBack={onBack} />
    : provider === 'kanpaiwiki'
      ? <KanpaiTracking embedded={embedded} onProviderChange={changeProvider} onBack={onBack} />
      : <AniListTracking embedded={embedded} onProviderChange={changeProvider} onBack={onBack} />;
}

function AniListTracking({ embedded = false, onProviderChange, onBack }) {
  const { language, t } = useI18n();
  const navigate = useNavigate();
  const [auth, setAuth] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [entries, setEntries] = useState(null);
  const [selectedStatus, setSelectedStatus] = useState(null);
  const [entrySort, setEntrySort] = useState('title');
  const [entryQuery, setEntryQuery] = useState('');
  const statusTabsRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [editingEntry, setEditingEntry] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [confirmEditClose, setConfirmEditClose] = useState(false);
  const editFormRef = useRef(null);
  const [coverSize, setCoverSize] = useState(() => settings.get().coverSize);
  const coverScale = useResponsiveCoverSize(coverSize) / 160;
  const scale = useScale();
  const reduceMotion = usePerformanceMode();
  const scoreDenominator = SCORE_DENOMINATOR[viewer?.scoreFormat] || 10;
  const returnToSettings = () => embedded ? onBack?.() : navigate('/ajustes');
  const providerNav = (
    <div className="flex gap-2 mb-5" role="tablist" aria-label={t('Apps de seguimiento')}>
      <Button size="sm" role="tab" aria-selected="true" onClick={() => onProviderChange?.('anilist')}>AniList</Button>
      <Button variant="secondary" size="sm" role="tab" aria-selected="false" onClick={() => onProviderChange?.('comick')}>Comick</Button>
      <Button variant="secondary" size="sm" role="tab" aria-selected="false" onClick={() => onProviderChange?.('kanpaiwiki')}>KanpaiWiki</Button>
    </div>
  );

  useEffect(() => settings.subscribe((s) => setCoverSize(s.coverSize)), []);

  const load = async () => {
    setBusy(true);
    setErr('');
    try {
      const v = await session.viewer();
      if (!v) throw new Error('No se pudo leer tu usuario de AniList. Vuelve a conectar la cuenta.');
      if (v.scoreFormat) setScoreScale(v.scoreFormat);
      const list = await anilistList.myList();
      setEntries(list);
    } catch (e) {
      setErr(String(e?.message || e));
      setEntries(null);
    }
    setBusy(false);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const s = await session.status();
      if (!alive) return;
      setAuth(s);
      if (!s.connected) return;
      const v = await session.viewer();
      if (!alive) return;
      setViewer(v);
      await load();
    })();
    return () => { alive = false; };
  }, []);

  const localByAnilist = useMemo(() => {
    const map = new Map();
    for (const f of lib.favs()) {
      const linked = tracking.get(f.url, f.sourceId || 'leercapitulo');
      if (linked?.id && !map.has(linked.id)) map.set(linked.id, f);
    }
    return map;
  }, [entries]);

  const grouped = STATUS_ORDER.map((status) => ({
    status,
    items: (entries || []).filter((e) => e.status === status)
  })).filter((g) => g.items.length);
  const selectedGroup = grouped.find((group) => group.status === selectedStatus) || grouped[0];
  const selectedItems = useMemo(() => {
    const query = entryQuery.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase(language);
    const items = (selectedGroup?.items || []).filter((item) => (
      String(item.title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase(language).includes(query)
    ));
    if (entrySort === 'title') return items.sort((a, b) => a.title.localeCompare(b.title, language, { sensitivity: 'base' }));
    if (entrySort === 'score') return items.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    if (entrySort === 'progress') return items.sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0));
    if (entrySort === 'updated') return items.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    return items;
  }, [selectedGroup, entrySort, entryQuery, language]);
  const activeEntrySort = ENTRY_SORTS.find(({ value }) => value === entrySort) || ENTRY_SORTS[0];

  const closeEditor = () => {
    if (editSaving) return;
    if (editFormRef.current?.dirty) setConfirmEditClose(true);
    else setEditingEntry(null);
  };

  const saveEditedEntry = async (form) => {
    if (!editingEntry) return;
    setEditSaving(true);
    setEditError('');
    try {
      const patch = {
        mediaId: editingEntry.mediaId,
        entryId: editingEntry.entryId,
        status: form.status,
        progress: Number(form.progress),
        repeat: Number(form.repeat),
        notes: form.notes,
        startedAt: form.startedAt,
        completedAt: form.completedAt
      };
      if (form.score !== '') patch.score = Number(form.score);
      const updated = await anilistList.saveEntry(patch);
      setEntries((current) => (current || []).map((item) => (
        item.mediaId === updated.mediaId ? { ...item, ...updated } : item
      )));
      setEditingEntry(null);
      setConfirmEditClose(false);
    } catch (saveError) {
      setEditError(String(saveError?.message || saveError));
    } finally {
      setEditSaving(false);
    }
  };

  const deleteEditedEntry = async () => {
    if (!editingEntry) return;
    setEditSaving(true);
    setDeleteError('');
    try {
      await anilistList.removeEntry(editingEntry.entryId, editingEntry.mediaId);
      setEntries((current) => (current || []).filter((item) => item.mediaId !== editingEntry.mediaId));
      setEditingEntry(null);
      setConfirmDelete(false);
    } catch (deleteError) {
      setDeleteError(String(deleteError?.message || deleteError));
    } finally {
      setEditSaving(false);
    }
  };

  useEffect(() => attachHorizontalScrollFade(statusTabsRef.current), [grouped.length]);
  useLayoutEffect(() => revealHorizontalScrollItem(
    statusTabsRef.current,
    statusTabsRef.current?.querySelector('[aria-pressed="true"]'),
    { inset: px(16, scale, 12), behavior: reduceMotion ? 'auto' : 'smooth' }
  ), [selectedGroup?.status, reduceMotion, scale]);

  if (auth && !auth.connected) {
    return (
      <div className="min-h-full flex flex-col">
        {providerNav}
        <div className="min-h-[55vh] flex-1 -translate-y-6 grid place-items-center">
          <EmptyState
            face="（・_・）"
            tone="prompt"
            title={t('Conecta tu cuenta de AniList')}
            action={
              <Button
                onClick={returnToSettings}
                style={{
                  height: px(40, scale, 33),
                  fontSize: fontPx(14, scale, 12),
                  paddingLeft: px(16, scale, 12),
                  paddingRight: px(16, scale, 12)
                }}
              >
                {embedded && <ArrowLeft className="mr-2 h-4 w-4" />}
                {t(embedded ? 'Volver' : 'Ir a Ajustes')}
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full flex flex-col">
      {providerNav}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          {viewer?.avatar?.medium ? (
            <img
              src={viewer.avatar.medium}
              alt=""
              className="rounded-full shrink-0"
              style={{ width: `${Math.round(36 * scale)}px`, height: `${Math.round(36 * scale)}px` }}
            />
          ) : (
            <span
              className="rounded-full bg-secondary grid place-items-center font-bold shrink-0"
              style={{ width: `${Math.round(36 * scale)}px`, height: `${Math.round(36 * scale)}px` }}
            >
              A
            </span>
          )}
          <div>
            <h1 className="font-bold tracking-tight leading-tight" style={{ fontSize: fontPx(18, scale) }}>
              {language === 'en' ? 'Your AniList list' : 'Tu lista en AniList'}
            </h1>
            <p className="text-muted-foreground" style={{ fontSize: fontPx(12, scale) }}>
              {viewer?.name || '—'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={returnToSettings}>
            {embedded && <ArrowLeft className="mr-2 h-4 w-4" />}
            {t(embedded ? 'Volver' : 'Ajustes')}
          </Button>
          <Button variant="secondary" size="sm" onClick={load} disabled={busy}>
            <RefreshCw className={cn('mr-2 h-4 w-4', busy && 'animate-spin')} />
            {t('Actualizar')}
          </Button>
        </div>
      </div>

      {auth?.expired && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {t('La sesión anterior caducó. Vuelve a conectar tu cuenta en Ajustes.')}
        </p>
      )}

      {err && (
        <p className="flex items-center gap-2 text-sm text-destructive mb-4">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {err}
        </p>
      )}

      {busy && !entries && (
        <div className="grid place-items-center text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      )}

      {!busy && !entries && !err && (
        <EmptyState
          face="（・_・）"
          tone="error"
          title={t('No se pudo cargar tu lista')}
          action={
            <Button variant="secondary" onClick={load} disabled={busy}>
              {t('Reintentar')}
            </Button>
          }
        />
      )}

      {entries && entries.length === 0 && !busy && (
        <EmptyState
          face="（　´_ゝ`）"
          tone="prompt"
          title={t('Tu lista de manga está vacía')}
        />
      )}

      {grouped.length > 0 && (
        <div ref={statusTabsRef} className="mb-2 flex max-w-full gap-2 overflow-x-auto overscroll-x-contain whitespace-nowrap border-b border-border/70 no-scrollbar" role="group" aria-label={t('Categorías')}>
          {grouped.map((group) => (
            <Button
              key={group.status}
              type="button"
              size="sm"
              variant="ghost"
              aria-pressed={selectedGroup?.status === group.status}
              onClick={() => setSelectedStatus(group.status)}
              className={cn(
                'h-auto shrink-0 whitespace-nowrap rounded-none border-b-2 px-2 py-1.5 first:pl-0 hover:bg-transparent',
                selectedGroup?.status === group.status
                  ? 'border-primary text-foreground hover:text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              <span className="font-semibold tracking-tight">{t(STATUS_ES[group.status] || group.status)}</span>
              <Badge variant="outline" className="ml-2">{group.items.length}</Badge>
            </Button>
          ))}
        </div>
      )}

      {selectedGroup && (
        <div className="mb-2 flex min-w-0 items-center justify-end gap-2">
          <label className="relative min-w-0 flex-1 md:w-64 md:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="text"
              value={entryQuery}
              onChange={(event) => setEntryQuery(event.target.value)}
              placeholder="Buscar por título"
              aria-label="Buscar por título"
              className="tracking-list-search h-8 rounded-none pl-9"
              style={{ paddingRight: px(40, scale, 34) }}
            />
            {entryQuery && (
              <button
                type="button"
                aria-label={t('Limpiar búsqueda')}
                onClick={() => setEntryQuery('')}
                className="absolute inset-y-0 right-0 grid place-items-center text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                style={{ width: px(36, scale, 30) }}
              >
                <X aria-hidden="true" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
              </button>
            )}
          </label>
          <Button
            size="sm"
            variant="secondary"
            title={`${t('Ordenar')}: ${t(activeEntrySort.label)}`}
            aria-label={`${t('Ordenar')}: ${t(activeEntrySort.label)}`}
            className="tracking-list-sort h-8 shrink-0 rounded-none"
            onClick={() => {
              const index = ENTRY_SORTS.findIndex(({ value }) => value === entrySort);
              setEntrySort(ENTRY_SORTS[(index + 1) % ENTRY_SORTS.length].value);
            }}
          >
            <ArrowUpDown className="mr-2 h-4 w-4" aria-hidden="true" />
            {t(activeEntrySort.buttonLabel)}
          </Button>
        </div>
      )}

      {selectedGroup && (
        <section className="mb-8" aria-label={t(STATUS_ES[selectedGroup.status] || selectedGroup.status)}>
          <div className="flex flex-col gap-2">
            {selectedItems.map((e) => {
              const local = localByAnilist.get(e.mediaId);
              const row = (
                <>
                  {e.cover ? (
                    <img
                      src={e.cover}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="manga-cover-corners shrink-0 rounded-md bg-black object-cover shadow-sm ring-1 ring-border/70"
                      style={{ width: px(52 * coverScale, scale, 35), height: px(72 * coverScale, scale, 49) }}
                    />
                  ) : (
                    <div
                      className="manga-cover-corners grid shrink-0 place-items-center rounded-md bg-secondary text-muted-foreground"
                      style={{ width: px(52 * coverScale, scale, 35), height: px(72 * coverScale, scale, 49) }}
                    ><BookOpen className="h-5 w-5 opacity-40" /></div>
                  )}
                  <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
                    <div className="truncate font-semibold leading-snug" style={{ fontSize: fontPx(15, scale) }}>
                      {e.title}
                    </div>
                    <div className="truncate text-muted-foreground" style={{ fontSize: fontPx(12, scale) }}>
                      {e.progress} {e.progress === 1 ? t('capítulo') : t('capítulos')}{e.startedAt && ` · desde ${e.startedAt}`}
                    </div>
                  </div>
                  {e.score != null && (
                    <Badge variant="default" className="shrink-0">{e.score}/{scoreDenominator}</Badge>
                  )}
                  {local && (
                    <Badge variant="outline" className="hidden shrink-0 items-center gap-1 sm:inline-flex">
                      <BookOpen className="h-3 w-3" />{t('En biblioteca')}
                    </Badge>
                  )}
                </>
              );
              const cls = 'group flex min-w-0 items-center gap-4 rounded-xl border border-border bg-card/70 px-3 py-3 transition-colors sm:px-4 hover:border-primary/40 hover:bg-accent/40';
              const rowClass = 'flex min-w-0 flex-1 items-center gap-4';
              const editButton = (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title={t('Editar seguimiento')}
                  aria-label={`${t('Editar seguimiento')}: ${e.title}`}
                  className="h-8 w-8 shrink-0"
                  onClick={() => { setEditingEntry(e); setEditError(''); }}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
              );
              return local ? (
                <div key={e.mediaId} className={cls}>
                  <Link
                    to={`/manga?u=${encodeURIComponent(local.url)}&s=${encodeURIComponent(local.sourceId || 'leercapitulo')}&from=seguimiento`}
                    className={cn(rowClass, 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2')}
                  >
                    {row}
                  </Link>
                  {editButton}
                </div>
              ) : (
                <div key={e.mediaId} className={cls}>
                  <div className={rowClass}>
                    {row}
                  </div>
                  {editButton}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {editingEntry && (
        <Dialog
          open
          onClose={closeEditor}
          scale={scale}
          ariaLabel="Editar seguimiento"
          className="max-w-2xl max-h-[calc(100vh-3rem)] flex flex-col"
          bodyClassName="p-5 overflow-y-auto"
          bodyPaddingTop={24}
        >
          <div className="flex gap-5">
            <div className="shrink-0" style={{ width: px(144 * coverScale, scale, 96) }}>
              {editingEntry.cover ? (
                <img src={editingEntry.cover} alt="" referrerPolicy="no-referrer" className="manga-cover-corners w-full aspect-[5/7] rounded-sm bg-black object-cover" />
              ) : (
                <div className="manga-cover-corners w-full aspect-[5/7] rounded-sm bg-secondary" />
              )}
              <a
                href={`https://anilist.co/manga/${editingEntry.mediaId}`}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />{t('Ver en AniList')}
              </a>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-lg font-bold leading-snug">{editingEntry.title}</div>
              <div className="mt-4">
                <AniListEntryForm
                  ref={editFormRef}
                  entry={editingEntry}
                  scoreFormat={viewer?.scoreFormat || 'POINT_10'}
                  onSubmit={saveEditedEntry}
                  onDelete={() => { setDeleteError(''); setConfirmDelete(true); }}
                  saving={editSaving}
                  err={editError}
                />
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {confirmEditClose && (
        <Dialog
          open
          onClose={() => setConfirmEditClose(false)}
          scale={scale}
          title={t('Guardar cambios')}
          hideDivider
          bodyClassName="p-5"
        >
          <p className="text-sm text-muted-foreground">{t('Hay cambios sin guardar en tu seguimiento de AniList. ¿Quieres guardarlos?')}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => { setConfirmEditClose(false); setEditingEntry(null); }}>
              {t('Descartar')}
            </Button>
            <Button onClick={() => { setConfirmEditClose(false); void editFormRef.current?.commit(); }}>
              <Save className="mr-2 h-4 w-4" />{t('Guardar')}
            </Button>
          </div>
        </Dialog>
      )}

      {confirmDelete && editingEntry && (
        <Dialog
          open
          onClose={() => !editSaving && setConfirmDelete(false)}
          scale={scale}
          title={t('Eliminar')}
          hideDivider
          bodyClassName="p-5"
        >
          <p className="text-sm text-muted-foreground">{t('¿Eliminar este manga del seguimiento?')}</p>
          {deleteError && <p role="alert" className="mt-3 text-sm text-destructive">{deleteError}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" disabled={editSaving} onClick={() => setConfirmDelete(false)}>{t('Cancelar')}</Button>
            <Button variant="destructive" disabled={editSaving} onClick={deleteEditedEntry}>
              {editSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('Eliminar')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

