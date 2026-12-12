import { useEffect, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ExternalLink, Loader2, MousePointerClick } from 'lucide-react';
import { anilist } from '../lib/anilist.js';
import { useI18n } from '../lib/i18n.js';
import { scrollMemory } from '../lib/searchState.js';
import { Button } from './ui/button.jsx';
import { Dropdown } from './ui/dropdown.jsx';

const GENRES = [
  ['Action', 'Acción'],
  ['Adventure', 'Aventura'],
  ['Comedy', 'Comedia'],
  ['Drama', 'Drama'],
  ['Ecchi', 'Ecchi'],
  ['Fantasy', 'Fantasía'],
  ['Horror', 'Terror'],
  ['Mahou Shoujo', 'Chica mágica'],
  ['Mecha', 'Mecha'],
  ['Music', 'Música'],
  ['Mystery', 'Misterio'],
  ['Psychological', 'Psicológico'],
  ['Romance', 'Romance'],
  ['Sci-Fi', 'Ciencia ficción'],
  ['Slice of Life', 'Recuentos de la vida'],
  ['Sports', 'Deportes'],
  ['Supernatural', 'Sobrenatural'],
  ['Thriller', 'Suspenso'],
];
const GENRE_LABELS = Object.fromEntries(GENRES);
const recommendationCache = new Map();
const recommendationFilterStorageKey = 'cytlex:explore:discover-filters:v1';
const recommendationFilterKeys = ['genre', 'status', 'sort', 'direction', 'page'];

function storedRecommendationFilter(search, key, fallback = '') {
  const params = new URLSearchParams(search);
  if (params.has(key)) return params.get(key) || fallback;
  try {
    return new URLSearchParams(sessionStorage.getItem(recommendationFilterStorageKey) || '').get(key) || fallback;
  } catch {
    return fallback;
  }
}

function storedRecommendationSort(search) {
  const sort = storedRecommendationFilter(search, 'sort', 'SCORE');
  return sort === 'START_DATE' ? 'SCORE' : sort;
}

function persistRecommendationFilters(search) {
  const params = new URLSearchParams(search);
  if (params.get('tab') !== 'recomendaciones' && !recommendationFilterKeys.some((key) => params.has(key))) return;
  const filters = new URLSearchParams([...params].filter(([key]) => recommendationFilterKeys.includes(key)));
  try {
    sessionStorage.setItem(recommendationFilterStorageKey, filters.toString());
  } catch {}
}

const recommendationFilterKey = (genre, status, sort) => JSON.stringify([genre, status, sort]);
const recommendationPageKey = (filterKey, page) => `${filterKey}|${page}`;

function storedRecommendationPage(search) {
  const page = Number.parseInt(storedRecommendationFilter(search, 'page', '1'), 10);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function estimatedRecommendationPages(pageInfo, page, hasNextPage) {
  const lastPage = Number(pageInfo?.lastPage);
  if (!Number.isInteger(lastPage) || lastPage < page || (hasNextPage ? lastPage <= page : lastPage !== page)) return null;
  return lastPage;
}

function visibleRecommendationPages(page, totalPages, hasNextPage) {
  const lastPage = hasNextPage
    ? (totalPages ? Math.max(page + 1, totalPages) : page + 2)
    : page;
  const pages = [...new Set([1, page - 1, page, page + 1, page + 2, lastPage])]
    .filter((value) => value >= 1 && value <= lastPage)
    .sort((a, b) => a - b);
  const items = [];
  pages.forEach((value, index) => {
    const previous = pages[index - 1];
    if (index && value - previous === 2) items.push(previous + 1);
    else if (index && value - previous > 2) {
      const targetPage = value <= page ? Math.max(1, page - 5) : Math.min(lastPage, page + 5);
      items.push({ key: `ellipsis-${previous}-${value}`, targetPage });
    }
    items.push(value);
  });
  return items;
}

function recommendationBadge(item, sortField, language, tr) {
  const locale = language === 'en' ? 'en' : 'es';
  const count = (value) =>
    value == null ? '' : new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  const date = (value) => {
    if (!value?.year) return '';
    const dateValue = new Date(Date.UTC(value.year, (value.month || 1) - 1, value.day || 1));
    return new Intl.DateTimeFormat(locale, {
      ...(value.day ? { day: 'numeric' } : {}),
      ...(value.month ? { month: 'short' } : {}),
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dateValue);
  };
  const timestampDate = (value) => {
    if (!value) return '';
    const dateValue = new Date(value * 1000);
    return date({
      year: dateValue.getUTCFullYear(),
      month: dateValue.getUTCMonth() + 1,
      day: dateValue.getUTCDate(),
    });
  };

  if (sortField === 'TRENDING') {
    const metric = count(item.trending);
    return { value: metric, icon: MousePointerClick, title: tr('Tendencia: {value}', { value: metric }) };
  }
  if (sortField === 'POPULARITY') {
    const metric = count(item.popularity);
    const value = metric ? `${tr('Pop.')} ${metric}` : '';
    return { value, title: tr('Popularidad: {value}', { value: metric }) };
  }
  if (sortField === 'SCORE') {
    const value = item.score == null ? '' : `${item.score}%`;
    return { value, title: tr('Puntuación: {value}', { value }) };
  }
  if (sortField === 'FAVOURITES') {
    const metric = count(item.favourites);
    const value = metric ? `♥ ${metric}` : '';
    return { value, title: tr('Favoritos: {value}', { value: metric }) };
  }
  if (sortField === 'UPDATED_AT') {
    const value = timestampDate(item.updatedAt);
    return { value, title: tr('Actualizado: {value}', { value }) };
  }
  return { value: '', title: '' };
}

function AniListRecommendations({ onSearch, canSearch = true, scale = 1, coverSize = 160, active = true }) {
  const { language, t: tr } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const [genre, setGenre] = useState(() => storedRecommendationFilter(location.search, 'genre'));
  const [status, setStatus] = useState(() => storedRecommendationFilter(location.search, 'status'));
  const [sortField, setSortField] = useState(() => storedRecommendationSort(location.search));
  const [sortDirection, setSortDirection] = useState(() =>
    storedRecommendationFilter(location.search, 'direction', 'DESC'),
  );
  const page = storedRecommendationPage(location.search);
  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [totalPages, setTotalPages] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const displayedDirection = sortField === 'UPDATED_AT' ? 'DESC' : sortDirection;
  const sort = sortField === 'UPDATED_AT' || sortDirection === 'DESC' ? `${sortField}_DESC` : sortField;
  const filterKey = recommendationFilterKey(genre, status, sort);
  const cardScale = coverSize / 160;
  const cardPx = (value, minimum) => Math.max(minimum, Math.round(value * cardScale));
  const visibleItems = items;
  const updateFilter = (key, value, defaultValue) => {
    const params = new URLSearchParams(location.search);
    if (key !== 'page') params.delete('page');
    if (value === defaultValue) params.delete(key);
    else params.set(key, value);
    persistRecommendationFilters(params.toString());
    navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : '' }, { replace: true });
  };

  const navigateToPage = (nextPage) => {
    if (nextPage < 1 || nextPage === page || (nextPage > page && !hasMore)) return;
    const main =
      Array.from(document.querySelectorAll('.catalog-page-scroll')).find((element) => element.offsetParent !== null) ||
      document.querySelector('main');
    if (main) main.scrollTop = 0;
    const params = new URLSearchParams(location.search);
    params.set('page', String(nextPage));
    persistRecommendationFilters(params.toString());
    navigate({ pathname: location.pathname, search: `?${params}` }, { replace: true });
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('sort') === 'START_DATE') {
      params.delete('sort');
      const search = params.toString();
      persistRecommendationFilters(search);
      navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true });
      return;
    }
    persistRecommendationFilters(location.search);
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    let current = true;
    const requestKey = recommendationPageKey(filterKey, page);
    setError('');
    const cached = recommendationCache.get(requestKey);
    if (cached) {
      setItems(cached.items);
      setHasMore(cached.hasMore);
      setTotalPages(cached.totalPages ?? null);
      setLoading(false);
      return () => {
        current = false;
      };
    }
    setLoading(true);
    setItems([]);
    setHasMore(false);
    setTotalPages(null);
    anilist
      .recommendations({ page, genre, status, sort })
      .then((result) => {
        if (!current) return;
        const hasNextPage = result.hasMore ?? !!result.pageInfo?.hasNextPage;
        const estimatedPages = estimatedRecommendationPages(result.pageInfo, page, hasNextPage);
        recommendationCache.set(requestKey, { items: result.items, hasMore: hasNextPage, totalPages: estimatedPages });
        setItems(result.items);
        setHasMore(hasNextPage);
        setTotalPages(estimatedPages);
      })
      .catch((requestError) => {
        if (current)
          setError(String(requestError?.message || tr('No se pudieron cargar las recomendaciones de AniList.')));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [genre, status, sort, page, retry, filterKey, tr]);

  useLayoutEffect(() => {
    if (!active || loading || !scrollMemory.restoreRecommendations) return;
    const main =
      Array.from(document.querySelectorAll('.catalog-page-scroll')).find((element) => element.offsetParent !== null) ||
      document.querySelector('main');
    if (!main) return;
    main.scrollTop = Math.min(scrollMemory.recommendations, Math.max(0, main.scrollHeight - main.clientHeight));
    scrollMemory.restoreRecommendations = false;
  }, [active, loading, items]);

  return (
    <section className="min-w-0" aria-label={tr('Descubrir mangas en AniList')}>
      <div className="mb-3 flex flex-wrap items-center justify-start gap-3">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={sortField === 'UPDATED_AT'}
            className="grid shrink-0 place-items-center rounded-lg text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              width: `${Math.max(27, Math.round(32 * scale))}px`,
              height: `${Math.max(27, Math.round(32 * scale))}px`,
            }}
            aria-label={tr(displayedDirection === 'DESC' ? 'Orden descendente' : 'Orden ascendente')}
            title={tr(displayedDirection === 'DESC' ? 'Orden descendente' : 'Orden ascendente')}
            onClick={() => {
              const nextDirection = sortDirection === 'DESC' ? 'ASC' : 'DESC';
              setSortDirection(nextDirection);
              updateFilter('direction', nextDirection, 'DESC');
            }}
          >
            <span
              className="relative grid place-items-center"
              style={{
                width: `${Math.max(14, Math.round(16 * scale))}px`,
                height: `${Math.max(14, Math.round(16 * scale))}px`,
              }}
            >
              <ArrowUp
                aria-hidden="true"
                className={`col-start-1 row-start-1 transition-all duration-200 ${displayedDirection === 'ASC' ? 'opacity-100 rotate-0' : 'opacity-0 -rotate-90'}`}
                style={{
                  width: `${Math.max(14, Math.round(16 * scale))}px`,
                  height: `${Math.max(14, Math.round(16 * scale))}px`,
                }}
              />
              <ArrowDown
                aria-hidden="true"
                className={`col-start-1 row-start-1 transition-all duration-200 ${displayedDirection === 'DESC' ? 'opacity-100 rotate-0' : 'opacity-0 rotate-90'}`}
                style={{
                  width: `${Math.max(14, Math.round(16 * scale))}px`,
                  height: `${Math.max(14, Math.round(16 * scale))}px`,
                }}
              />
            </span>
          </button>
          <Dropdown
            value={sortField}
            onChange={(value) => {
              setSortField(value);
              updateFilter('sort', value, 'SCORE');
            }}
            ariaLabel="Ordenar recomendaciones"
            options={[
              { value: 'SCORE', label: 'Puntuación' },
              { value: 'POPULARITY', label: 'Popularidad' },
              { value: 'TRENDING', label: 'Tendencias' },
              { value: 'FAVOURITES', label: 'Favoritos' },
              { value: 'UPDATED_AT', label: 'Fecha de actualización' },
            ]}
            className="w-56 shrink-0 max-[600px]:flex-1"
            buttonClassName="recommendation-sort-trigger rounded-none"
            buttonStyle={{ height: `${Math.round(36 * scale)}px` }}
            portal
            menuWidth
            menuMaxHeight={256}
          />
          <Dropdown
            value={genre}
            onChange={(value) => {
              setGenre(value);
              updateFilter('genre', value, '');
            }}
            ariaLabel="Filtrar por género"
            placeholder="Todos los géneros"
            options={[{ value: '', label: 'Todos los géneros' }, ...GENRES.map(([value, label]) => ({ value, label }))]}
            className="w-52 shrink-0 max-[600px]:flex-1"
            buttonStyle={{ height: `${Math.round(36 * scale)}px` }}
            portal
            menuWidth
            menuMaxHeight={320}
          />
          <Dropdown
            value={status}
            onChange={(value) => {
              setStatus(value);
              updateFilter('status', value, '');
            }}
            ariaLabel="Filtrar por estado"
            placeholder="Cualquier estado"
            options={[
              { value: '', label: 'Cualquier estado' },
              { value: 'RELEASING', label: 'En publicación' },
              { value: 'FINISHED', label: 'Finalizados' },
            ]}
            className="w-44 shrink-0 max-[600px]:flex-1"
            buttonStyle={{ height: `${Math.round(36 * scale)}px` }}
            portal
            menuWidth
            menuMaxHeight={256}
          />
        </div>
      </div>

      {error && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-destructive" role="alert">
          <span>{error}</span>
          {!loading && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                recommendationCache.delete(recommendationPageKey(filterKey, page));
                setRetry((value) => value + 1);
              }}
            >
              {tr('Reintentar')}
            </Button>
          )}
        </div>
      )}
      {loading ? (
        <div className="flex min-h-40 items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          {tr('Cargando recomendaciones…')}
        </div>
      ) : error ? null : visibleItems.length ? (
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${coverSize}px), 1fr))` }}
        >
          {visibleItems.map((item) => {
            const badge = recommendationBadge(item, sortField, language, tr);
            const BadgeIcon = badge.icon;
            return (
              <article
                key={item.id}
                data-recommendation-id={item.id}
                className="relative flex min-w-0 scroll-mt-3 flex-col border border-border bg-card"
              >
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  title={badge.title}
                  className="absolute z-10 inline-flex items-center gap-1 bg-background/90 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{
                    right: `${cardPx(8, 6)}px`,
                    top: `${cardPx(8, 6)}px`,
                    padding: `${cardPx(4, 3)}px ${cardPx(8, 6)}px`,
                    fontSize: `${cardPx(12, 9)}px`,
                  }}
                  aria-label={tr('Abrir en AniList: {title}. {badge}', { title: item.title, badge: badge.title })}
                >
                  {BadgeIcon && (
                    <BadgeIcon
                      aria-hidden="true"
                      style={{ width: `${cardPx(12, 9)}px`, height: `${cardPx(12, 9)}px` }}
                    />
                  )}
                  {badge.value || tr('Sin datos')}{' '}
                  <ExternalLink style={{ width: `${cardPx(12, 9)}px`, height: `${cardPx(12, 9)}px` }} />
                </a>
                <button
                  type="button"
                  disabled={!canSearch}
                  onClick={() => onSearch(item.title)}
                  className="group flex min-w-0 flex-1 cursor-pointer flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
                >
                  <span className="relative block aspect-[5/7] w-full overflow-hidden bg-muted">
                    {item.cover && (
                      <img
                        src={item.cover}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </span>
                  <span
                    className="flex min-h-0 flex-1 flex-col"
                    style={{ gap: `${cardPx(8, 6)}px`, padding: `${cardPx(12, 8)}px` }}
                  >
                    <span
                      className="line-clamp-2 min-h-10 font-semibold text-foreground"
                      style={{ minHeight: `${cardPx(40, 30)}px`, fontSize: `${cardPx(14, 10)}px` }}
                    >
                      {item.title}
                    </span>
                    <span
                      className="line-clamp-2 min-h-8 text-muted-foreground"
                      style={{ minHeight: `${cardPx(32, 24)}px`, fontSize: `${cardPx(12, 9)}px` }}
                    >
                      {item.genres
                        .slice(0, 3)
                        .map((value) => tr(GENRE_LABELS[value] || value))
                        .join(' · ') || tr('Manga')}
                    </span>
                  </span>
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {tr('No hay recomendaciones nuevas con estos filtros.')}
        </p>
      )}

      {(page > 1 || hasMore) && !loading && (
        <nav className="flex flex-wrap items-center justify-center gap-1.5 py-5 sm:gap-2" aria-label={tr('Paginación de recomendaciones')}>
          <Button
            type="button"
            variant="outline"
            className="h-10 min-h-10 rounded-full px-4"
            aria-label={tr('Página anterior')}
            disabled={page <= 1}
            onClick={() => navigateToPage(page - 1)}
          >
            <ChevronLeft aria-hidden="true" className="mr-1 h-4 w-4" />
            {tr('Anterior')}
          </Button>
          {visibleRecommendationPages(page, totalPages, hasMore).map((pageItem) => (
            typeof pageItem === 'number' ? (
              <Button
                key={pageItem}
                type="button"
                variant={pageItem === page ? 'default' : 'ghost'}
                className={pageItem === page
                  ? 'h-10 min-h-10 min-w-10 rounded-full px-3 font-semibold'
                  : 'h-10 min-h-10 min-w-10 rounded-full px-3 text-muted-foreground hover:bg-accent/70 hover:text-foreground'}
                aria-label={tr('Página {page}', { page: pageItem })}
                aria-current={pageItem === page ? 'page' : undefined}
                disabled={pageItem === page || (pageItem > page && !hasMore)}
                onClick={() => navigateToPage(pageItem)}
              >
                {pageItem}
              </Button>
            ) : (
              <Button
                key={pageItem.key}
                type="button"
                variant="ghost"
                className="h-10 min-h-10 min-w-10 rounded-full px-2 text-muted-foreground"
                aria-label={tr('Saltar a la página {page}', { page: pageItem.targetPage })}
                title={tr('Saltar a la página {page}', { page: pageItem.targetPage })}
                disabled={pageItem.targetPage > page && !hasMore}
                onClick={() => navigateToPage(pageItem.targetPage)}
              >
                …
              </Button>
            )
          ))}
          <Button
            type="button"
            variant="outline"
            className="h-10 min-h-10 rounded-full px-4"
            aria-label={tr('Página siguiente')}
            disabled={!hasMore}
            onClick={() => navigateToPage(page + 1)}
          >
            {tr('Siguiente')}
            <ChevronRight aria-hidden="true" className="ml-1 h-4 w-4" />
          </Button>
        </nav>
      )}
    </section>
  );
}

export default AniListRecommendations;
