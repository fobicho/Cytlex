import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, ExternalLink, Loader2, LogOut, RefreshCw, Settings2 } from 'lucide-react';
import { Badge } from './ui/badge.jsx';
import { Button } from './ui/button.jsx';
import { EmptyState } from './ui/empty-state.jsx';
import { kanpaiSession } from '../lib/kanpaiSession.js';
import { lib } from '../lib/library.js';
import { tracking } from '../lib/tracking.js';
import { cn } from '../lib/utils.js';
import { useScale, px, fontPx } from '../lib/useScale.js';
import { settings } from '../lib/settings.js';
import { useResponsiveCoverSize } from '../lib/useResponsiveCoverSize.js';
import { useI18n } from '../lib/i18n.js';
import { attachHorizontalScrollFade, revealHorizontalScrollItem } from '../lib/horizontalScrollFade.js';
import { usePerformanceMode } from '../lib/usePerformanceMode.js';

export const KANPAI_LIST_STATUS = {
  WATCHING: 'Leyendo',
  COMPLETED: 'Completado',
  PLANNING: 'Planeando',
  DROPPED: 'Abandonado',
  PAUSED: 'En pausa',
  REPEATING: 'Repitiendo'
};

const STATUS_ORDER = ['WATCHING', 'PLANNING', 'PAUSED', 'REPEATING', 'COMPLETED', 'DROPPED'];

const titleOf = (media) => media?.title?.spanish || media?.title?.english || media?.title?.romaji || media?.title?.native || 'Título sin nombre';
const coverOf = (media) => media?.cover?.medium || media?.cover?.large || '';

export default function KanpaiTracking({ embedded = false, onProviderChange, onBack }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [auth, setAuth] = useState(() => kanpaiSession.status());
  const [profile, setProfile] = useState(null);
  const [entries, setEntries] = useState(null);
  const [selectedStatus, setSelectedStatus] = useState(null);
  const statusTabsRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [coverSize, setCoverSize] = useState(() => settings.get().coverSize);
  const scale = useScale();
  const reduceMotion = usePerformanceMode();
  const coverScale = useResponsiveCoverSize(coverSize) / 160;
  const returnToSettings = () => embedded ? onBack?.() : navigate('/ajustes?section=seguimiento');

  useEffect(() => settings.subscribe((value) => setCoverSize(value.coverSize)), []);
  useEffect(() => kanpaiSession.subscribe(() => setAuth(kanpaiSession.status())), []);

  const load = useCallback(async () => {
    setBusy(true);
    setErr('');
    try {
      const who = await kanpaiSession.profile();
      const items = [];
      let cursor = null;
      do {
        const page = await kanpaiSession.request('/me/list', { params: { limit: 100, cursor } });
        items.push(...(page.data || []));
        cursor = page.meta?.next_cursor || null;
      } while (cursor);
      setProfile(who?.data || null);
      setEntries(items);
    } catch (error) {
      setErr(String(error?.message || error));
      setEntries(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const current = kanpaiSession.status();
    setAuth(current);
    if (current.connected) void load();
  }, [load, auth.connected]);

  const localByKanpai = useMemo(() => {
    const map = new Map();
    for (const manga of lib.favs()) {
      const linked = tracking.get(manga.url, manga.sourceId || 'leercapitulo');
      if (linked?.kanpaiId && !map.has(linked.kanpaiId)) map.set(linked.kanpaiId, manga);
    }
    return map;
  }, [entries]);

  const groups = STATUS_ORDER.map((status) => ({
    status,
    items: (entries || []).filter((entry) => entry.status === status)
  })).filter((group) => group.items.length);
  const selectedGroup = groups.find((group) => group.status === selectedStatus) || groups[0];

  useEffect(() => attachHorizontalScrollFade(statusTabsRef.current), [groups.length]);
  useLayoutEffect(() => revealHorizontalScrollItem(
    statusTabsRef.current,
    statusTabsRef.current?.querySelector('[aria-pressed="true"]'),
    { inset: px(16, scale, 12), behavior: reduceMotion ? 'auto' : 'smooth' }
  ), [selectedGroup?.status, reduceMotion, scale]);

  const providerNav = (
    <div className="flex gap-2 mb-5" role="tablist" aria-label={t('Apps de seguimiento')}>
      <Button variant="secondary" size="sm" role="tab" aria-selected="false" onClick={() => onProviderChange?.('anilist')}>AniList</Button>
      <Button variant="secondary" size="sm" role="tab" aria-selected="false" onClick={() => onProviderChange?.('comick')}>Comick</Button>
      <Button size="sm" role="tab" aria-selected="true" onClick={() => onProviderChange?.('kanpaiwiki')}>KanpaiWiki</Button>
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
            title={t('Conecta tu cuenta de KanpaiWiki')}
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
          {profile?.avatar?.medium
            ? <img src={profile.avatar.medium} alt="" className="rounded-full shrink-0" style={{ width: px(36, scale, 30), height: px(36, scale, 30) }} />
            : <span className="rounded-full bg-secondary grid place-items-center font-bold shrink-0" style={{ width: px(36, scale, 30), height: px(36, scale, 30) }}>K</span>}
          <div className="min-w-0">
            <h1 className="font-bold tracking-tight leading-tight" style={{ fontSize: fontPx(18, scale) }}>{t('Tu lista en KanpaiWiki')}</h1>
            <p className="truncate text-muted-foreground" style={{ fontSize: fontPx(12, scale) }}>{profile?.username || '—'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={returnToSettings}>
            {embedded ? <ArrowLeft className="mr-2 h-4 w-4" /> : <Settings2 className="mr-2 h-4 w-4" />}
            {t(embedded ? 'Volver' : 'Ajustes')}
          </Button>
          <Button variant="secondary" size="sm" onClick={load} disabled={busy}><RefreshCw className={cn('mr-2 h-4 w-4', busy && 'animate-spin')} />{t('Actualizar')}</Button>
          <Button variant="outline" size="sm" className="border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={async () => { await kanpaiSession.logout(); setAuth(kanpaiSession.status()); setProfile(null); setEntries(null); }}><LogOut className="mr-2 h-4 w-4" />{t('Desconectar')}</Button>
        </div>
      </div>
      {!auth.canWrite && <p className="mb-4 text-sm text-muted-foreground">{t('Permiso de escritura no concedido. KanpaiWiki no recibirá cambios de progreso.')}</p>}
      {err && <p role="alert" className="mb-4 text-sm text-destructive">{err}</p>}
      {busy && !entries && <div className="grid place-items-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>}
      {!busy && !entries && !err && <EmptyState face="（・_・）" tone="error" title={t('No se pudo cargar tu lista')} action={<Button variant="secondary" onClick={load}>{t('Reintentar')}</Button>} />}
      {entries?.length === 0 && !busy && <EmptyState face="（　´_ゝ`）" tone="prompt" title={t('Tu lista de manga está vacía')} />}
      {groups.length > 0 && (
        <div ref={statusTabsRef} className="mb-5 flex max-w-full gap-2 overflow-x-auto overscroll-x-contain whitespace-nowrap border-b border-border/70 no-scrollbar" role="group" aria-label={t('Categorías')}>
          {groups.map((group) => (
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
              <span className="font-semibold tracking-tight">{t(KANPAI_LIST_STATUS[group.status] || group.status)}</span>
              <Badge variant="outline" className="ml-2">{group.items.length}</Badge>
            </Button>
          ))}
        </div>
      )}

      {selectedGroup && (
        <section className="mb-8" aria-label={t(KANPAI_LIST_STATUS[selectedGroup.status] || selectedGroup.status)}>
          <div className="flex flex-col gap-2">
            {selectedGroup.items.map((entry) => {
              const media = entry.media || {};
              const local = localByKanpai.get(String(media.id));
              const row = (
                <>
                  {coverOf(media) ? (
                    <img
                      src={coverOf(media)}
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
                    <div className="truncate font-semibold leading-snug" style={{ fontSize: fontPx(15, scale) }}>{titleOf(media)}</div>
                    <div className="truncate text-muted-foreground" style={{ fontSize: fontPx(12, scale) }}>
                      {entry.progress != null ? `${t('Capítulo')} ${entry.progress}` : t('Progreso sin registrar')}
                      {entry.progress_volumes ? ` · ${t('volúmenes')} ${entry.progress_volumes}` : ''}
                    </div>
                  </div>
                  {entry.score != null && <Badge variant="default" className="shrink-0">{entry.score}/100</Badge>}
                  {local && <Badge variant="outline" className="hidden shrink-0 items-center gap-1 sm:inline-flex"><BookOpen className="h-3 w-3" />{t('Vinculado')}</Badge>}
                  {media.url && (
                    <button
                      type="button"
                      aria-label={t('Abrir en KanpaiWiki')}
                      title={t('Abrir en KanpaiWiki')}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(event) => { event.preventDefault(); event.stopPropagation(); window.open(media.url, '_blank', 'noopener,noreferrer'); }}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </button>
                  )}
                </>
              );
              const className = 'group flex min-w-0 items-center gap-4 rounded-xl border border-border bg-card/70 px-3 py-3 transition-colors sm:px-4 hover:border-primary/40 hover:bg-accent/40';
              return local ? (
                <Link
                  key={media.id}
                  to={`/manga?u=${encodeURIComponent(local.url)}&s=${encodeURIComponent(local.sourceId || 'leercapitulo')}&from=seguimiento`}
                  className={cn(className, 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2')}
                >
                  {row}
                </Link>
              ) : (
                <div key={media.id} className={className}>{row}</div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
