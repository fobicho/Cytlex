import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, GitCommitHorizontal, Loader2, RefreshCw } from 'lucide-react';
import { useI18n } from '../lib/i18n.js';
import { Button } from './ui/button.jsx';
import { Card } from './ui/card.jsx';
import { fontPx, px } from '../lib/useScale.js';

const REPOSITORY_URL = 'https://github.com/fobicho/Cytlex';
const COMMITS_URL = 'https://api.github.com/repos/fobicho/Cytlex/commits?per_page=20';
const CACHE_TTL = 60_000;

let cachedCommits = null;
let cachedAt = 0;
let pendingRequest = null;

async function getRecentCommits(force = false) {
  if (!force && cachedCommits && Date.now() - cachedAt < CACHE_TTL) {
    return { commits: cachedCommits, updatedAt: cachedAt };
  }
  if (pendingRequest) return pendingRequest;

  pendingRequest = (async () => {
    const response = await fetch(COMMITS_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`);

    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid GitHub response');

    cachedCommits = data
      .map((entry) => ({
        sha: entry.sha,
        url: entry.html_url,
        message: entry.commit?.message || '',
        author: entry.author?.login || entry.commit?.author?.name || '',
        date: entry.commit?.author?.date || entry.commit?.committer?.date || '',
      }))
      .filter((entry) => entry.sha && entry.message);
    cachedAt = Date.now();
    return { commits: cachedCommits, updatedAt: cachedAt };
  })();

  try {
    return await pendingRequest;
  } finally {
    pendingRequest = null;
  }
}

export default function GitHubUpdatesPanel({ scale }) {
  const { language, t } = useI18n();
  const [commits, setCommits] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError(false);
    try {
      const result = await getRecentCommits(force);
      setCommits(result.commits);
      setUpdatedAt(result.updatedAt);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refreshTimer = window.setInterval(() => void load(), 5 * 60_000);
    return () => window.clearInterval(refreshTimer);
  }, [load]);

  const formattedUpdateTime = updatedAt
    ? new Intl.DateTimeFormat(language === 'en' ? 'en' : 'es-CL', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(updatedAt)
    : '';

  return (
    <section className="w-full min-w-0 max-w-full" aria-labelledby="github-updates-heading">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="github-updates-heading" className="font-semibold" style={{ fontSize: fontPx(18, scale, 16) }}>
            {t('Novedades de Cytlex')}
          </h2>
          <p className="mt-1 text-muted-foreground" style={{ fontSize: fontPx(13, scale, 11) }}>
            {t('Cambios publicados en el repositorio oficial en GitHub.')}
          </p>
          {formattedUpdateTime && (
            <p className="mt-1 text-muted-foreground" aria-live="polite" style={{ fontSize: fontPx(12, scale, 10) }}>
              {t('Actualizado {date}', { date: formattedUpdateTime })}
            </p>
          )}
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void load(true)}
            disabled={loading}
            style={{ height: px(36, scale, 30), fontSize: fontPx(13, scale, 11), paddingInline: px(12, scale, 9) }}
          >
            <RefreshCw
              className={loading ? 'mr-2 animate-spin' : 'mr-2'}
              style={{ width: px(15, scale, 13), height: px(15, scale, 13) }}
            />
            {t('Actualizar')}
          </Button>
          <a
            href={REPOSITORY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-2 border border-border px-3 text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ height: px(36, scale, 30), fontSize: fontPx(13, scale, 11), paddingInline: px(12, scale, 9) }}
          >
            <GitCommitHorizontal style={{ width: px(15, scale, 13), height: px(15, scale, 13) }} />
            <span>{t('Repositorio')}</span>
            <ExternalLink aria-hidden="true" style={{ width: px(13, scale, 11), height: px(13, scale, 11) }} />
          </a>
        </div>
      </div>

      {error && (
        <Card role="status" className="mb-3 rounded-lg border-border/70 shadow-none hover:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-muted-foreground" style={{ fontSize: fontPx(13, scale, 11) }}>
              {t('No se pudieron cargar las novedades de GitHub.')}
            </p>
            <Button type="button" variant="outline" onClick={() => void load(true)} disabled={loading}>
              {t('Reintentar')}
            </Button>
          </div>
        </Card>
      )}

      {loading && commits.length === 0 ? (
        <Card className="rounded-lg border-border/70 shadow-none hover:shadow-none">
          <div
            className="flex items-center gap-2 p-4 text-muted-foreground"
            role="status"
            style={{ fontSize: fontPx(13, scale, 11) }}
          >
            <Loader2 className="animate-spin" style={{ width: px(16, scale, 14), height: px(16, scale, 14) }} />
            {t('Cargando novedades…')}
          </div>
        </Card>
      ) : commits.length > 0 ? (
        <div className="grid min-w-0 max-w-full gap-3">
          {commits.map((entry) => {
            const [title, ...descriptionLines] = entry.message.split(/\r?\n/);
            const description = descriptionLines.join('\n').trim();
            const date = entry.date ? new Date(entry.date) : null;
            const formattedDate =
              date && !Number.isNaN(date.getTime())
                ? new Intl.DateTimeFormat(language === 'en' ? 'en' : 'es-CL', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }).format(date)
                : '';

            return (
              <Card
                key={entry.sha}
                className="w-full min-w-0 max-w-full rounded-lg border-border/70 shadow-none hover:shadow-none"
              >
                <article className="min-w-0 p-4">
                  <div className="flex min-w-0 items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3
                        className="min-w-0 break-words font-medium leading-snug"
                        style={{ fontSize: fontPx(15, scale, 13) }}
                      >
                        <a
                          href={entry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {title || t('Cambio sin título')}
                        </a>
                      </h3>
                      {description && (
                        <p
                          className="mt-2 whitespace-pre-line break-words text-muted-foreground"
                          style={{ fontSize: fontPx(13, scale, 11) }}
                        >
                          {description}
                        </p>
                      )}
                    </div>
                    <a
                      href={entry.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 font-mono text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={t('Ver cambio {sha} en GitHub', { sha: entry.sha.slice(0, 7) })}
                      style={{ fontSize: fontPx(12, scale, 10) }}
                    >
                      {entry.sha.slice(0, 7)}
                    </a>
                  </div>
                  <div
                    className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground"
                    style={{ fontSize: fontPx(12, scale, 10) }}
                  >
                    {formattedDate && <time dateTime={entry.date}>{formattedDate}</time>}
                    {entry.author && <span>{t('por {author}', { author: entry.author })}</span>}
                  </div>
                </article>
              </Card>
            );
          })}
        </div>
      ) : !loading && !error ? (
        <Card className="rounded-lg border-border/70 shadow-none hover:shadow-none">
          <p className="p-4 text-muted-foreground" style={{ fontSize: fontPx(13, scale, 11) }}>
            {t('Todavía no hay cambios publicados.')}
          </p>
        </Card>
      ) : null}
    </section>
  );
}
