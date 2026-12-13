import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, ExternalLink, Loader2, Pencil, RefreshCw, Save, Settings2, Trash2 } from 'lucide-react';
import { Badge } from './ui/badge.jsx';
import { Button } from './ui/button.jsx';
import { Dialog } from './ui/dialog.jsx';
import { Dropdown } from './ui/dropdown.jsx';
import { EmptyState } from './ui/empty-state.jsx';
import { comickList, COMICK_STATUS } from '../lib/comick.js';
import { comickSession } from '../lib/comickSession.js';
import { lib } from '../lib/library.js';
import { tracking } from '../lib/tracking.js';
import { cn } from '../lib/utils.js';
import { useScale, px, fontPx } from '../lib/useScale.js';
import { settings } from '../lib/settings.js';
import { useResponsiveCoverSize } from '../lib/useResponsiveCoverSize.js';
import { useI18n } from '../lib/i18n.js';
import { attachHorizontalScrollFade, revealHorizontalScrollItem } from '../lib/horizontalScrollFade.js';
import { usePerformanceMode } from '../lib/usePerformanceMode.js';
import { TrackingStepper } from './TrackingStepper.jsx';

function titleOf(entry) {
  return entry?.title || entry?.titles?.find((item) => item.is_default)?.title || entry?.titles?.[0]?.title || 'Título sin nombre';
}

function progressLabel(entry, t) {
  const value = entry?.progress?.number;
  return value == null ? t('Progreso sin registrar') : `${t('Capítulo')} ${value}`;
}

export default function ComickTracking({ embedded = false, onProviderChange, onBack }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [auth, setAuth] = useState(() => comickSession.status());
  const [profile, setProfile] = useState(null);
  const [entries, setEntries] = useState(null);
  const [selectedStatus, setSelectedStatus] = useState(null);
  const statusTabsRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [editingEntry, setEditingEntry] = useState(null);
  const [editStatus, setEditStatus] = useState('1');
  const [editProgress, setEditProgress] = useState('');
  const [editRating, setEditRating] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [coverSize, setCoverSize] = useState(() => settings.get().coverSize);
  const scale = useScale();
  const reduceMotion = usePerformanceMode();
  const coverScale = useResponsiveCoverSize(coverSize) / 160;
  const returnToSettings = () => embedded ? onBack?.() : navigate('/ajustes?section=seguimiento');

  useEffect(() => settings.subscribe((value) => setCoverSize(value.coverSize)), []);
  useEffect(() => comickSession.subscribe(() => setAuth(comickSession.status())), []);

  const load = useCallback(async () => {
    setBusy(true);
    setErr('');
    try {
      const [who, list] = await Promise.all([comickSession.profile(), comickList.myLibrary({ fresh: true })]);
      tracking.updateComickCovers(new Map(list.filter((entry) => entry.hid && entry.cover_url).map((entry) => [String(entry.hid), entry.cover_url])));
      setProfile(who);
      setEntries(list);
    } catch (error) {
      setErr(String(error?.message || error));
      setEntries(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const current = comickSession.status();
    setAuth(current);
    if (current.connected) void load();
  }, [load, auth.connected]);

  const localByComick = useMemo(() => {
    const map = new Map();
    for (const manga of lib.favs()) {
      const linked = tracking.get(manga.url, manga.sourceId || 'leercapitulo');
      if (linked?.comickId && !map.has(linked.comickId)) map.set(linked.comickId, manga);
    }
    return map;
  }, [entries]);

  const groups = Object.entries(COMICK_STATUS).map(([id, label]) => ({
    id: Number(id),
    label,
    items: (entries || []).filter((entry) => Number(entry.status) === Number(id))
  })).filter((group) => group.items.length);
  const selectedGroup = groups.find((group) => group.id === selectedStatus) || groups[0];

  const openEditor = (entry) => {
    setEditingEntry(entry);
    setEditStatus(String(entry.status ?? 1));
    setEditProgress(entry.progress?.number == null ? '' : String(entry.progress.number));
    setEditRating(entry.rating == null ? '' : String(entry.rating));
    setEditError('');
  };

  const saveEditedEntry = async () => {
    if (!editingEntry || !auth.canWrite) return;
    setEditSaving(true);
    setEditError('');
    try {
      const chapterNumber = Number(editProgress);
      const progress = editProgress.trim()
        ? { number: String(Math.max(0, chapterNumber)) }
        : (editingEntry.progress ? null : undefined);
      const rating = editRating.trim() ? Number(editRating) : (editingEntry.rating != null ? null : undefined);
      const updated = await comickList.saveEntry({
        hid: editingEntry.hid,
        status: Number(editStatus),
        progress,
        rating
      });
      setEntries((current) => current?.map((entry) => String(entry.hid) === String(editingEntry.hid)
        ? { ...entry, ...(updated || {}), status: Number(editStatus), progress: progress === undefined ? entry.progress : progress, rating: rating === undefined ? entry.rating : rating }
        : entry));
      setEditingEntry(null);
    } catch (error) {
      setEditError(String(error?.message || error));
    } finally {
      setEditSaving(false);
    }
  };

  const deleteEditedEntry = async () => {
    if (!editingEntry || !auth.canWrite) return;
    setEditSaving(true);
    setDeleteError('');
    try {
      await comickList.removeEntry(editingEntry.hid);
      setEntries((current) => current?.filter((entry) => String(entry.hid) !== String(editingEntry.hid)) || []);
      setEditingEntry(null);
      setConfirmDelete(false);
    } catch (error) {
      setDeleteError(String(error?.message || error));
    } finally {
      setEditSaving(false);
    }
  };

  useEffect(() => attachHorizontalScrollFade(statusTabsRef.current), [groups.length]);
  useLayoutEffect(() => revealHorizontalScrollItem(
    statusTabsRef.current,
    statusTabsRef.current?.querySelector('[aria-pressed="true"]'),
    { inset: px(16, scale, 12), behavior: reduceMotion ? 'auto' : 'smooth' }
  ), [selectedGroup?.id, reduceMotion, scale]);

  const providerNav = (
    <div className="flex gap-2 mb-5" role="tablist" aria-label={t('Apps de seguimiento')}>
      <Button variant="secondary" size="sm" role="tab" aria-selected="false" onClick={() => onProviderChange?.('anilist')}>AniList</Button>
      <Button size="sm" role="tab" aria-selected="true" onClick={() => onProviderChange?.('comick')}>Comick</Button>
      <Button variant="secondary" size="sm" role="tab" aria-selected="false" onClick={() => onProviderChange?.('kanpaiwiki')}>KanpaiWiki</Button>
    </div>
  );

  if (!auth.connected) {
    return (
      <div className="min-h-full flex flex-col">
        {providerNav}
        <div className="min-h-[55vh] -translate-y-6 grid place-items-center">
          <EmptyState
            face="（・_・）"
            tone="prompt"
            title={t('Conecta tu cuenta de Comick')}
            action={(
              <Button onClick={returnToSettings}>
                {embedded && <ArrowLeft className="mr-2 h-4 w-4" />}
                {t(embedded ? 'Volver' : 'Ir a Ajustes')}
              </Button>
            )}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full flex flex-col">
      {providerNav}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3 min-w-0">
          {profile?.avatar_url ? <img src={profile.avatar_url} alt="" className="rounded-full shrink-0" style={{ width: px(36, scale, 30), height: px(36, scale, 30) }} /> : <span className="rounded-full bg-secondary grid place-items-center font-bold shrink-0" style={{ width: px(36, scale, 30), height: px(36, scale, 30) }}>C</span>}
          <div className="min-w-0">
            <h1 className="font-bold tracking-tight leading-tight" style={{ fontSize: fontPx(18, scale) }}>{t('Tu lista en Comick')}</h1>
            <p className="truncate text-muted-foreground" style={{ fontSize: fontPx(12, scale) }}>{profile?.username || '—'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={returnToSettings}>
            {embedded ? <ArrowLeft className="mr-2 h-4 w-4" /> : <Settings2 className="mr-2 h-4 w-4" />}
            {t(embedded ? 'Volver' : 'Ajustes')}
          </Button>
          <Button variant="secondary" size="sm" onClick={load} disabled={busy}><RefreshCw className={cn('mr-2 h-4 w-4', busy && 'animate-spin')} />{t('Actualizar')}</Button>
        </div>
      </div>
      {!auth.canWrite && <p className="mb-4 text-sm text-muted-foreground">{t('Permiso de escritura no concedido. Comick no recibirá cambios de progreso.')}</p>}
      {err && <p role="alert" className="mb-4 text-sm text-destructive">{err}</p>}
      {busy && !entries && <div className="grid place-items-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>}
      {!busy && !entries && !err && <EmptyState face="（・_・）" tone="error" title={t('No se pudo cargar tu lista')} action={<Button variant="secondary" onClick={load}>{t('Reintentar')}</Button>} />}
      {entries?.length === 0 && !busy && <EmptyState face="（　´_ゝ`）" tone="prompt" title={t('Tu lista de manga está vacía')} />}
      {groups.length > 0 && (
        <div ref={statusTabsRef} className="mb-5 flex max-w-full gap-2 overflow-x-auto overscroll-x-contain whitespace-nowrap border-b border-border/70 no-scrollbar" role="group" aria-label={t('Categorías')}>
          {groups.map((group) => (
            <Button
              key={group.id}
              type="button"
              size="sm"
              variant="ghost"
              aria-pressed={selectedGroup?.id === group.id}
              onClick={() => setSelectedStatus(group.id)}
              className={cn(
                'h-auto shrink-0 whitespace-nowrap rounded-none border-b-2 px-2 py-1.5 first:pl-0 hover:bg-transparent',
                selectedGroup?.id === group.id
                  ? 'border-primary text-foreground hover:text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              <span className="font-semibold tracking-tight">{t(group.label)}</span>
              <Badge variant="outline" className="ml-2">{group.items.length}</Badge>
            </Button>
          ))}
        </div>
      )}

      {selectedGroup && (
        <section className="mb-8" aria-label={t(selectedGroup.label)}>
          <div className="flex flex-col gap-2">
            {selectedGroup.items.map((entry) => {
              const local = localByComick.get(entry.hid);
              const row = (
                <>
                  {entry.cover_url ? (
                    <img
                      src={entry.cover_url}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="manga-cover-corners shrink-0 rounded-md bg-black object-cover shadow-sm ring-1 ring-border/70"
                      style={{ width: px(52 * coverScale, scale, 35), height: px(72 * coverScale, scale, 49) }}
                    />
                  ) : (
                    <div className="manga-cover-corners grid shrink-0 place-items-center rounded-md bg-secondary text-muted-foreground" style={{ width: px(52 * coverScale, scale, 35), height: px(72 * coverScale, scale, 49) }}>
                      <BookOpen className="h-5 w-5 opacity-40" />
                    </div>
                  )}
                  <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
                    <div className="truncate font-semibold leading-snug" style={{ fontSize: fontPx(15, scale) }}>{titleOf(entry)}</div>
                    <div className="truncate text-muted-foreground" style={{ fontSize: fontPx(12, scale) }}>{progressLabel(entry, t)}</div>
                  </div>
                  {local && <Badge variant="outline" className="hidden shrink-0 items-center gap-1 sm:inline-flex"><BookOpen className="h-3 w-3" />{t('Vinculado')}</Badge>}
                  {entry.url && (
                    <button
                      type="button"
                      aria-label={t('Abrir en Comick')}
                      title={t('Abrir en Comick')}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(event) => { event.preventDefault(); event.stopPropagation(); window.open(entry.url, '_blank', 'noopener,noreferrer'); }}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </button>
                  )}
                </>
              );
              const containerClassName = 'group flex min-w-0 items-center gap-4 rounded-xl border border-border bg-card/70 px-3 py-3 transition-colors sm:px-4 hover:border-primary/40 hover:bg-accent/40';
              const rowClassName = 'flex min-w-0 flex-1 items-center gap-4';
              const editButton = auth.canWrite && (
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t('Editar seguimiento')} title={t('Editar seguimiento')} onClick={() => openEditor(entry)}>
                  <Pencil className="h-4 w-4" />
                </Button>
              );
              return local ? (
                <div key={entry.hid} className={containerClassName}>
                  <Link to={`/manga?u=${encodeURIComponent(local.url)}&s=${encodeURIComponent(local.sourceId || 'leercapitulo')}&from=seguimiento`} className={cn(rowClassName, 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2')}>
                    {row}
                  </Link>
                  {editButton}
                </div>
              ) : (
                <div key={entry.hid} className={containerClassName}>
                  <div className={rowClassName}>{row}</div>
                  {editButton}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {editingEntry && (
        <Dialog open onClose={() => !editSaving && setEditingEntry(null)} scale={scale} ariaLabel={t('Editar seguimiento')} className="max-w-2xl max-h-[calc(100vh-3rem)] flex flex-col" bodyClassName="p-5 overflow-y-auto" bodyPaddingTop={24}>
          <div className="flex gap-5">
            <div className="w-24 shrink-0 sm:w-36">
              {editingEntry.cover_url ? <img src={editingEntry.cover_url} alt="" referrerPolicy="no-referrer" className="manga-cover-corners aspect-[5/7] w-full rounded-sm bg-black object-cover" /> : <div className="manga-cover-corners aspect-[5/7] w-full rounded-sm bg-secondary" />}
              {editingEntry.url && <a href={editingEntry.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs text-primary hover:underline"><ExternalLink className="h-3.5 w-3.5" />{t('Ver en Comick')}</a>}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="text-lg font-bold leading-snug">{titleOf(editingEntry)}</div>
              {editingEntry.author && <div className="mt-0.5 text-sm text-muted-foreground">{editingEntry.author}</div>}
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="block text-xs text-muted-foreground"><span>{t('Estado')}</span><Dropdown value={editStatus} onChange={setEditStatus} ariaLabel={t('Estado')} className="mt-1 h-8" portal options={Object.entries(COMICK_STATUS).map(([value, label]) => ({ value, label: t(label) }))} /></label>
                <label className="block text-xs text-muted-foreground"><span>{t('Capítulos leídos')}</span><TrackingStepper value={editProgress} onChange={setEditProgress} min={0} step={1} placeholder="–" /></label>
                <label className="block text-xs text-muted-foreground"><span>{t('Puntuación')} (1-10)</span><TrackingStepper value={editRating} onChange={setEditRating} min={1} max={10} placeholder="–" /></label>
              </div>
              {editError && <p role="alert" className="mt-3 text-sm text-destructive">{editError}</p>}
              <div className="mt-auto flex justify-end gap-2 pt-4">
                <Button variant="destructive" size="sm" onClick={() => { setDeleteError(''); setConfirmDelete(true); }} disabled={editSaving}><Trash2 className="mr-2 h-4 w-4" />{t('Eliminar')}</Button>
                <Button size="sm" onClick={saveEditedEntry} disabled={editSaving}>{editSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{t('Guardar')}</Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}
      {confirmDelete && editingEntry && (
        <Dialog open onClose={() => !editSaving && setConfirmDelete(false)} scale={scale} title={t('Eliminar')} hideDivider bodyClassName="p-5">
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
