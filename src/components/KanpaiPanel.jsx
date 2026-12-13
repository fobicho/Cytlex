import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Link2, Loader2, Search, Unlink } from 'lucide-react';
import { Badge } from './ui/badge.jsx';
import { Button } from './ui/button.jsx';
import { Dialog } from './ui/dialog.jsx';
import { Input } from './ui/input.jsx';
import { kanpaiSession } from '../lib/kanpaiSession.js';
import { tracking } from '../lib/tracking.js';
import { useI18n } from '../lib/i18n.js';
import { useScale, fontPx } from '../lib/useScale.js';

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

const titleOf = (media) => media?.title?.spanish || media?.title?.english || media?.title?.romaji || media?.title?.native || 'Sin título';
const coverOf = (media) => media?.cover?.large || media?.cover?.medium || '';

export default function KanpaiPanel({ mangaUrl, sourceId, title, open, onClose }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const scale = useScale();
  const [connected, setConnected] = useState(() => kanpaiSession.status().connected);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [linked, setLinked] = useState(null);
  const [listEntry, setListEntry] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('WATCHING');
  const [score, setScore] = useState('');
  const [progressValue, setProgressValue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => kanpaiSession.subscribe(() => setConnected(kanpaiSession.status().connected)), []);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setError('');
    setQuery(title || '');
    const current = kanpaiSession.status();
    setConnected(current.connected);
    if (!current.connected) {
      setResults([]);
      setLinked(null);
      setListEntry(null);
      return undefined;
    }
    const linkedId = tracking.get(mangaUrl, sourceId)?.kanpaiId || null;
    setLoading(true);
    (async () => {
      let media = null;
      if (linkedId) {
        media = (await kanpaiSession.request(`/media/${encodeURIComponent(linkedId)}`)).data || null;
        if (!alive) return;
        setLinked(media);
        try {
          setListEntry((await kanpaiSession.request(`/me/list/${encodeURIComponent(linkedId)}`)).data || null);
        } catch {
          if (alive) setListEntry(null);
        }
      } else {
        setLinked(null);
        setListEntry(null);
      }
      const anilistId = tracking.get(mangaUrl, sourceId)?.id;
      let suggestions = [];
      if (!linkedId && anilistId) {
        try {
          const lookup = await kanpaiSession.request('/media/lookup', { params: { anilist_id: anilistId } });
          suggestions = (lookup.data || []).map((item) => item.media).filter(Boolean);
        } catch {}
      }
      if (!linkedId) {
        const search = await kanpaiSession.request('/media', { params: { search: title || '', type: 'MANGA', limit: 12 } });
        if (!alive) return;
        setResults([...suggestions, ...(search.data || [])]
          .filter((item, index, list) => item?.id && list.findIndex((candidate) => candidate?.id === item.id) === index));
      } else {
        setResults([]);
      }
    })()
      .catch((requestError) => { if (alive) setError(String(requestError?.message || requestError)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, mangaUrl, sourceId, title]);

  const search = async (event) => {
    event?.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError('');
    try {
      const response = await kanpaiSession.request('/media', { params: { search: query.trim(), type: 'MANGA', limit: 20 } });
      setResults(response.data || []);
    } catch (requestError) {
      setError(String(requestError?.message || requestError));
    } finally {
      setLoading(false);
    }
  };

  const link = (media) => {
    tracking.linkKanpai(mangaUrl, sourceId, media.id, coverOf(media));
    setLinked(media);
    setResults([]);
  };

  const unlink = () => {
    tracking.unlink(mangaUrl, sourceId, 'kanpaiwiki');
    setLinked(null);
    setListEntry(null);
  };

  useEffect(() => {
    setStatus(listEntry?.status || 'WATCHING');
    setScore(listEntry?.score == null ? '' : String(listEntry.score));
    setProgressValue(listEntry?.progress == null ? '' : String(listEntry.progress));
  }, [linked?.id, listEntry?.status, listEntry?.score, listEntry?.progress]);

  const save = async () => {
    if (!linked) return;
    setSaving(true);
    setError('');
    try {
      const patch = { status };
      patch.score = score.trim() ? Math.min(100, Math.max(1, Number.parseInt(score, 10) || 1)) : null;
      if (progressValue.trim() !== '') patch.progress = Math.max(0, Number.parseInt(progressValue, 10) || 0);
      const response = await kanpaiSession.request(`/me/list/${encodeURIComponent(linked.id)}`, { method: 'PATCH', body: patch });
      setListEntry(response.data || null);
    } catch (requestError) {
      setError(String(requestError?.message || requestError));
    } finally {
      setSaving(false);
    }
  };

  const mediaInfo = (media) => [
    media?.format || media?.type,
    MEDIA_STATUS[media?.status] || media?.status,
    media?.chapters != null ? `${media.chapters} ${t('capítulos')}` : ''
  ].filter(Boolean).join(' · ');

  const linkedInfo = useMemo(() => mediaInfo(linked), [linked, t]);

  if (!open) return null;

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('Seguimiento en KanpaiWiki')}
      description={t('Vincula este manga con una obra de KanpaiWiki.')}
      className="max-w-xl max-h-[calc(100vh-3rem)] flex flex-col"
      bodyClassName="p-5 overflow-y-auto"
    >
      {!connected ? (
        <div className="py-5 text-center">
          <p className="text-sm text-muted-foreground mb-4">{t('Conecta KanpaiWiki desde Ajustes para vincular y sincronizar el progreso.')}</p>
          <Button onClick={() => { onClose(); navigate('/ajustes?section=seguimiento'); }}>
            <Link2 className="w-4 h-4 mr-2" />{t('Ir a Ajustes')}
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-4 text-muted-foreground text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />{t('Cargando')}
            </div>
          )}
          {!loading && linked && (
            <>
              <div className="flex items-center gap-3 rounded-md border border-border p-3">
                {coverOf(linked) ? <img src={coverOf(linked)} alt="" className="h-16 w-12 rounded-sm object-cover" referrerPolicy="no-referrer" /> : <span className="h-16 w-12 rounded-sm bg-secondary" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{titleOf(linked)}</div>
                  <div className="truncate text-xs text-muted-foreground">{linkedInfo}</div>
                  <div className="truncate text-xs text-muted-foreground">{t('Vinculado a')} {title || t('este manga')}</div>
                </div>
                {listEntry && <Badge variant="outline">{t(LIST_STATUS[listEntry.status] || listEntry.status || '')}</Badge>}
                {linked.url && (
                  <a href={linked.url} target="_blank" rel="noreferrer" aria-label={t('Abrir en KanpaiWiki')} className="text-muted-foreground hover:text-foreground">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
                <Button variant="ghost" size="icon" title={t('Desvincular')} aria-label={t('Desvincular')} onClick={unlink}>
                  <Unlink className="h-4 w-4" />
                </Button>
              </div>
              {listEntry && (
                <p className="text-sm text-muted-foreground">
                  {t('En tu lista')}: {t(LIST_STATUS[listEntry.status] || listEntry.status || '')}
                  {listEntry.progress != null ? ` · ${t('Capítulo leído')}: ${listEntry.progress}` : ''}
                  {listEntry.score != null ? ` · ${t('Puntuación')}: ${listEntry.score}` : ''}
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm">
                  <span>{t('Estado')}</span>
                  <select value={status} onChange={(event) => setStatus(event.target.value)} className="h-10 w-full rounded-sm border border-border bg-background px-3">
                    {Object.entries(LIST_STATUS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm">
                  <span>{t('Puntuación')} (1-100)</span>
                  <Input value={score} onChange={(event) => setScore(event.target.value)} inputMode="numeric" placeholder="—" />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span>{t('Capítulo leído')}</span>
                  <Input value={progressValue} onChange={(event) => setProgressValue(event.target.value)} inputMode="numeric" placeholder="—" />
                </label>
                <div className="flex items-end justify-end sm:col-span-1">
                  <Button onClick={save} disabled={saving} className="w-full sm:w-auto">
                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('Guardar seguimiento')}
                  </Button>
                </div>
              </div>
            </>
          )}
          {!loading && !linked && (
            <>
              <form onSubmit={search} className="flex gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('Buscar en KanpaiWiki')} className="pl-9" />
                </div>
                <Button type="submit" disabled={loading || !query.trim()}>{t('Buscar')}</Button>
              </form>
              <div className="max-h-64 overflow-y-auto divide-y divide-border rounded-md border border-border">
                {results.map((media) => (
                  <button
                    key={media.id}
                    type="button"
                    onClick={() => link(media)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent/50"
                  >
                    {coverOf(media) ? <img src={coverOf(media)} alt="" className="h-12 w-9 rounded-sm object-cover" referrerPolicy="no-referrer" /> : <span className="h-12 w-9 rounded-sm bg-secondary" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{titleOf(media)}</span>
                      <span className="block truncate text-xs text-muted-foreground">{mediaInfo(media)}</span>
                    </span>
                    <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </button>
                ))}
                {!results.length && <p className="p-4 text-sm text-muted-foreground">{t('Sin resultados')}</p>}
              </div>
            </>
          )}
          {error && <p role="alert" className="text-sm text-destructive" style={{ fontSize: fontPx(13, scale) }}>{error}</p>}
        </div>
      )}
    </Dialog>
  );
}
