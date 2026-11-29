import { useEffect, useSyncExternalStore, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Check, Database, Download, Loader2, RotateCw, Trash2, X } from 'lucide-react';
import { Button } from '../components/ui/button.jsx';
import { Dropdown } from '../components/ui/dropdown.jsx';
import { EmptyState } from '../components/ui/empty-state.jsx';
import SubrouteTabLabel from '../components/SubrouteTabLabel.jsx';
import { useToast } from '../components/Toast.jsx';
import { useI18n } from '../lib/i18n.js';
import { offlineDownloadQueue } from '../lib/offlineDownloadQueue.js';
import { billing } from '../lib/billing.js';
import { deleteOfflineChapter, getOfflineStorageEstimate, listOfflineChapters, OFFLINE_CHAPTERS_CHANGE_EVENT } from '../lib/offlineChapters.js';
import { fontPx, px, useScale } from '../lib/useScale.js';

function formatBytes(bytes, language) {
  if (!bytes) return '0 B';
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  const value = bytes / (1024 ** unit);
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: unit ? 1 : 0 }).format(value)} ${['B', 'KB', 'MB', 'GB'][unit]}`;
}

function queueStatus(item, t) {
  if (item.status === 'queued') return t('En cola');
  if (item.status === 'downloading') return item.phase === 'preparing' ? t('Preparando capítulo') : t('Descargando');
  if (item.status === 'failed') return t('Descarga fallida');
  return t('Descarga cancelada');
}

export default function Downloads() {
  const { language, t } = useI18n();
  const scale = useScale();
  const isBrowserApp = typeof window !== 'undefined' && !window.cytlex;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const queueState = useSyncExternalStore(offlineDownloadQueue.subscribe, offlineDownloadQueue.getState, offlineDownloadQueue.getState);
  const subscriptionState = useSyncExternalStore(billing.subscribe, billing.getState, billing.getState);
  const [chapters, setChapters] = useState([]);
  const [storage, setStorage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [downloadConcurrency, setDownloadConcurrency] = useState(() => billing.getDownloadConcurrency());

  useEffect(() => {
    if (subscriptionState.active) setDownloadConcurrency(billing.getDownloadConcurrency());
  }, [subscriptionState.active]);

  useEffect(() => {
    let active = true;
    const refreshSaved = () => {
      Promise.all([listOfflineChapters(), getOfflineStorageEstimate()])
        .then(([items, estimate]) => {
          if (!active) return;
          setChapters(items);
          setStorage(estimate);
        })
        .catch((error) => {
          if (active) toast({ title: t('No se pudieron cargar las descargas'), description: error?.message, variant: 'error' });
        })
        .finally(() => { if (active) setLoading(false); });
    };
    refreshSaved();
    window.addEventListener(OFFLINE_CHAPTERS_CHANGE_EVENT, refreshSaved);
    return () => {
      active = false;
      window.removeEventListener(OFFLINE_CHAPTERS_CHANGE_EVENT, refreshSaved);
    };
  }, [toast, t]);

  const queue = queueState.items.filter((item) => item.status !== 'completed');
  const activeCount = queue.filter((item) => item.status === 'queued' || item.status === 'downloading').length;
  const finishedTaskCount = queueState.items.filter((item) => !['queued', 'downloading'].includes(item.status)).length;
  const savedBytes = chapters.reduce((total, chapter) => total + (chapter.bytes || 0), 0);
  const activeTab = searchParams.get('tab') === 'cola' ? 'cola' : 'descargados';

  const removeSaved = async (chapter) => {
    try {
      await deleteOfflineChapter(chapter.key);
      offlineDownloadQueue.remove(chapter.key);
    } catch (error) {
      toast({ title: t('No se pudo eliminar la descarga'), description: error?.message, variant: 'error' });
    }
  };

  const openChapter = (chapter) => {
    navigate(`/leer?u=${encodeURIComponent(chapter.chapterUrl)}&m=${encodeURIComponent(chapter.mangaUrl || '')}&s=${encodeURIComponent(chapter.sourceId)}&t=${encodeURIComponent(chapter.mangaTitle || '')}&back=descargas`);
  };

  return (
    <div
      className={isBrowserApp ? 'min-h-full flex flex-col' : 'min-h-full py-5 md:py-6'}
      style={isBrowserApp
        ? {
            paddingTop: 'var(--web-page-padding, 16px)',
            paddingLeft: px(16, scale, 12),
            paddingRight: px(16, scale, 12),
            paddingBottom: 0
          }
        : {
            marginInline: 'calc(0px - var(--web-page-padding, 16px))',
            paddingInline: px(16, scale, 12)
          }}
    >
      <div
        className={`library-toolbar ${isBrowserApp ? '' : '-mt-5 md:-mt-6'} flex min-w-0 shrink-0 flex-col border-b border-border/70 bg-sidebar`}
        style={{
          marginBottom: isBrowserApp ? px(6, scale, 4) : `${Math.max(8, Math.round(12 * scale))}px`,
          marginTop: isBrowserApp ? 'calc(-1 * var(--web-page-padding, 0px))' : undefined,
          marginLeft: `-${px(16, scale, 12)}`,
          marginRight: `-${px(16, scale, 12)}`
        }}
      >
        <div
          className="library-toolbar-row flex shrink-0 min-w-0 flex-nowrap items-center"
          style={{
            height: `calc(${px(38, scale, 34)} - 1px)`,
            minHeight: `calc(${px(38, scale, 34)} - 1px)`,
            maxHeight: `calc(${px(38, scale, 34)} - 1px)`,
            boxSizing: 'border-box',
            overflow: 'hidden',
            paddingLeft: px(16, scale, 12),
            paddingRight: px(16, scale, 12)
          }}
        >
          <nav aria-label={t('Secciones de Descargas')} className="flex min-w-0 flex-1 items-center overflow-x-auto overscroll-x-contain whitespace-nowrap no-scrollbar" style={{ height: `calc(${px(38, scale, 34)} - 1px)`, minWidth: 0 }}>
            <div className="flex w-max min-w-max items-center whitespace-nowrap" style={{ gap: `${Math.max(16, Math.round(24 * scale))}px`, height: '100%' }}>
              {[
                { id: 'descargados', label: 'Descargados' },
                { id: 'cola', label: 'Cola de descargas' }
              ].map((tab) => {
                const active = activeTab === tab.id;
                const count = tab.id === 'descargados' ? chapters.length : queue.length;
                return (
                  <Link
                    key={tab.id}
                    to={tab.id === 'cola' ? '/descargas?tab=cola' : '/descargas'}
                    aria-current={active ? 'page' : undefined}
                    className="group relative shrink-0 p-0 transition-colors"
                    style={{ fontSize: fontPx(14, scale, 12), scrollMarginInline: px(16, scale, 12) }}
                  >
                    <SubrouteTabLabel active={active}>
                      {t(tab.label)} <span className="ml-1 tabular-nums opacity-75">{count}</span>
                    </SubrouteTabLabel>
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </div>

      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display font-bold tracking-tight" style={{ fontSize: fontPx(24, scale, 20) }}>{t('Descargas')}</h1>
          <p className="mt-1 text-muted-foreground" style={{ fontSize: fontPx(13, scale, 11) }}>
            {t('{saved} capítulos guardados · {active} en curso', { saved: chapters.length, active: activeCount })}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {subscriptionState.active && (
            <div className="flex items-center gap-2 text-muted-foreground" style={{ fontSize: fontPx(12, scale, 10) }}>
              <span>{t('Descargas simultáneas')}</span>
              <Dropdown
                scale={scale}
                className="shrink-0"
                buttonClassName="w-auto rounded-md"
                buttonStyle={{ width: px(68, scale, 58), height: px(36, scale, 30), paddingLeft: px(12, scale, 10), paddingRight: px(10, scale, 8) }}
                menuClassName="rounded-md shadow-xl"
                value={downloadConcurrency}
                onChange={(value) => {
                  billing.setDownloadConcurrency(value);
                  setDownloadConcurrency(Number(value));
                }}
                ariaLabel="Descargas simultáneas"
                portal
                menuWidth
                scrollToSelectedOnOpen={false}
                options={[5, 10, 30].map((count) => ({ value: count, label: String(count) }))}
              />
            </div>
          )}
          {storage?.quota > 0 && (
            <div className="flex items-center gap-2 text-muted-foreground" style={{ fontSize: fontPx(12, scale, 10) }}>
              <Database className="h-4 w-4 shrink-0" />
              <span>{t('Almacenamiento usado en este navegador')}: {formatBytes(storage.usage || 0, language)} / {formatBytes(storage.quota, language)}</span>
            </div>
          )}
        </div>
      </header>

      {activeTab === 'cola' && (
        <section className="mb-8" aria-labelledby="downloads-queue-title">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="downloads-queue-title" className="font-semibold" style={{ fontSize: fontPx(17, scale, 14) }}>{t('Cola de descargas')} <span className="ml-1 text-muted-foreground">{queue.length}</span></h2>
            {finishedTaskCount > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => offlineDownloadQueue.clearFinished()}>
                <Trash2 className="mr-1.5 h-4 w-4" />{t('Limpiar historial de tareas')}
              </Button>
            )}
          </div>
          {queue.length === 0 ? (
            <p className="border border-dashed border-border/70 px-4 py-6 text-center text-muted-foreground" style={{ fontSize: fontPx(13, scale, 11) }}>{t('La cola de descargas está vacía.')}</p>
          ) : (
            <div className="space-y-2">
              {queue.map((item) => {
                const active = item.status === 'downloading';
                const canCancel = item.status === 'queued' || active;
                const canRetry = item.status === 'failed' || item.status === 'cancelled';
                const percent = active ? item.percent || 0 : 0;
                return (
                <article key={item.key} className="flex min-w-0 flex-wrap items-center gap-3 border border-border/70 bg-card p-3 sm:flex-nowrap sm:px-4">
                  <span className="grid size-9 shrink-0 place-items-center bg-secondary text-primary">
                    {active ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] sm:basis-0">
                    <p className="truncate font-medium" title={item.mangaTitle}>{item.mangaTitle || t('Manga')}</p>
                    <p className="truncate text-muted-foreground" title={item.chapterTitle} style={{ fontSize: fontPx(12, scale, 10) }}>
                      {item.chapterTitle || t('Capítulo')} · {item.sourceName || item.sourceId} · {queueStatus(item, t)}
                    </p>
                    {(active || item.error) && (
                      <div className="mt-2">
                        {active && (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 min-w-0 flex-1 overflow-hidden bg-secondary" role="progressbar" aria-label={t('Progreso de descarga')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                              <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${percent}%` }} />
                            </div>
                            <span className="shrink-0 tabular-nums text-muted-foreground" style={{ fontSize: fontPx(11, scale, 10) }}>{percent}%</span>
                          </div>
                        )}
                        {item.error && <p className="mt-1 text-destructive" style={{ fontSize: fontPx(12, scale, 10) }}>{item.error}</p>}
                      </div>
                    )}
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    {canCancel && <Button type="button" variant="ghost" size="icon" onClick={() => offlineDownloadQueue.cancel(item.key)} aria-label={t('Cancelar descarga')}><X className="h-4 w-4" /></Button>}
                    {canRetry && <Button type="button" variant="ghost" size="icon" onClick={() => offlineDownloadQueue.retry(item.key)} aria-label={t('Reintentar descarga')}><RotateCw className="h-4 w-4" /></Button>}
                    {!active && !canCancel && <Button type="button" variant="ghost" size="icon" onClick={() => offlineDownloadQueue.remove(item.key)} aria-label={t('Quitar de la cola')}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'descargados' && <section aria-labelledby="downloads-saved-title">
        <h2 id="downloads-saved-title" className="mb-3 font-semibold" style={{ fontSize: fontPx(17, scale, 14) }}>{t('Descargados')} <span className="ml-1 text-muted-foreground">{chapters.length}</span></h2>
        {loading ? (
          <p role="status" className="border border-dashed border-border/70 px-4 py-6 text-center text-muted-foreground" style={{ fontSize: fontPx(13, scale, 11) }}>{t('Cargando…')}</p>
        ) : chapters.length ? (
          <div className="space-y-2">
            {chapters.map((chapter) => (
              <article key={chapter.key} className="flex min-w-0 flex-wrap items-center gap-3 border border-border/70 bg-card p-3 sm:flex-nowrap sm:px-4">
                <span className="grid size-9 shrink-0 place-items-center bg-secondary text-primary"><Check className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] sm:basis-0">
                  <p className="truncate font-medium" title={chapter.mangaTitle}>{chapter.mangaTitle || t('Manga')}</p>
                  <p className="truncate text-muted-foreground" title={chapter.chapterTitle} style={{ fontSize: fontPx(12, scale, 10) }}>
                    {chapter.chapterTitle || t('Capítulo')} · {chapter.sourceName || chapter.sourceId} · {chapter.pageCount} {t('páginas')} · {formatBytes(chapter.bytes, language)}
                  </p>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  <Button type="button" variant="secondary" size="sm" onClick={() => openChapter(chapter)} aria-label={t('Abrir {chapter}', { chapter: chapter.chapterTitle || t('Capítulo') })}>
                    <ArrowUpRight className="mr-1.5 h-4 w-4" />{t('Abrir')}
                  </Button>
                  <Button type="button" variant="ghost" size="icon" onClick={() => void removeSaved(chapter)} aria-label={t('Eliminar descarga de {chapter}', { chapter: chapter.chapterTitle || t('Capítulo') })}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : queue.length ? (
          <p className="border border-dashed border-border/70 px-4 py-6 text-center text-muted-foreground" style={{ fontSize: fontPx(13, scale, 11) }}>{t('Todavía no hay capítulos descargados.')}</p>
        ) : (
          <EmptyState face="（・_・）" tone="prompt" title={t('Todavía no hay descargas.')} description={t('Descarga capítulos desde el detalle de un manga para leerlos sin conexión.')} />
        )}
      </section>}
      {storage?.quota > 0 && (
        <p className="mt-4 text-right text-muted-foreground" style={{ fontSize: fontPx(11, scale, 10) }}>
          {t('Tamaño de descargas')}: {formatBytes(savedBytes, language)}
        </p>
      )}
    </div>
  );
}
