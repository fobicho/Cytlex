import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, useAnimationControls } from 'framer-motion';
import { usePerformanceMode } from '../lib/usePerformanceMode.js';
import { BookOpen, Compass, Settings as SettingsIcon, UserRound } from 'lucide-react';
import { cn } from '../lib/utils.js';
import { useI18n } from '../lib/i18n.js';
import { exploreHomeRoute, exploreReturnRoute, libraryReturnRoute, MANGA_CATALOG_HOME_EVENT, SOURCE_CATALOG_HOME_EVENT, resetSubrouteScroll } from '../lib/searchState.js';

const RESET_PAGE_EVENT = 'cytlex:reset-page';

const items = [
  { to: '/biblioteca', label: 'Biblioteca', icon: BookOpen },
  { to: '/explorar', label: 'Explorar', icon: Compass },
  { to: '/cuenta', label: 'Cuenta', icon: UserRound },
  { to: '/ajustes', label: 'Ajustes', icon: SettingsIcon }
];
const ICON_EASE = [0.23, 1, 0.32, 1];
const underlineTeeth = [
  { x: 3, top: 2.8, bottom: 1.7, topLean: -0.8, bottomLean: 0.5 },
  { x: 11, top: 1.5, bottom: 3.2, topLean: 0.6, bottomLean: -0.8 },
  { x: 19, top: 3.8, bottom: 2.1, topLean: -0.4, bottomLean: -0.7 },
  { x: 28, top: 2.1, bottom: 3.6, topLean: 0.9, bottomLean: 0.3 },
  { x: 36, top: 3.2, bottom: 1.5, topLean: 0.3, bottomLean: -0.6 },
  { x: 44, top: 1.4, bottom: 2.8, topLean: -0.7, bottomLean: 0.8 },
  { x: 52, top: 2.6, bottom: 1.9, topLean: 0.5, bottomLean: -0.3 },
  { x: 61, top: 1.8, bottom: 3.3, topLean: -0.6, bottomLean: 0.7 },
  { x: 67, top: 3.1, bottom: 2.2, topLean: 0.5, bottomLean: -0.4 }
];

function ChainsawUnderline() {
  return (
    <svg aria-hidden="true" viewBox="0 0 70 10" className="h-full w-full overflow-visible" fill="none" stroke="hsl(var(--primary))" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
      <path d="M0 5H70" strokeWidth="1.7" />
      {underlineTeeth.map(({ x, top, bottom, topLean, bottomLean }) => (
        <g key={x}>
          <path d={`M${x - 2} 5L${x + topLean} ${5 - top}L${x + 2} 5Z`} fill="hsl(var(--primary))" stroke="none" />
          <path d={`M${x - 2} 5L${x + bottomLean} ${5 + bottom}L${x + 2} 5Z`} fill="hsl(var(--primary))" stroke="none" />
        </g>
      ))}
    </svg>
  );
}

function activeSection(location) {
  if (location.pathname === '/biblioteca') return '/biblioteca';
  if (location.pathname === '/explorar' || location.pathname === '/resultados') return '/explorar';
  if (location.pathname === '/ajustes') return '/ajustes';
  if (location.pathname === '/cuenta') return '/cuenta';
  if (location.pathname.startsWith('/manga')) {
    const from = new URLSearchParams(location.search).get('from');
    if (from === 'biblioteca') return '/biblioteca';
    if (from === 'explorar' || from === 'fuentes' || from === 'resultados') return '/explorar';
  }
  return '';
}

export default function BrowserMobileNav({ tutorialNavOnly = false }) {
  const { t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const active = activeSection(location);
  const activeIndex = items.findIndex(({ to }) => to.split('?')[0] === active);
  const reduceMotion = usePerformanceMode();
  const previousIndicatorIndex = useRef(activeIndex);
  const indicatorSequence = useRef(0);
  const indicatorControls = useAnimationControls();
  const [indicatorIndex, setIndicatorIndex] = useState(activeIndex);

  useEffect(() => {
    if (activeIndex === -1 || previousIndicatorIndex.current === activeIndex) return;
    previousIndicatorIndex.current = activeIndex;
    const sequence = ++indicatorSequence.current;

    if (reduceMotion) {
      setIndicatorIndex(activeIndex);
      indicatorControls.set({ scaleX: 1 });
      return;
    }

    const transitionIndicator = async () => {
      await indicatorControls.start({ scaleX: 0, transition: { duration: 0.12, ease: ICON_EASE } });
      if (sequence !== indicatorSequence.current) return;

      setIndicatorIndex(activeIndex);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (sequence !== indicatorSequence.current) return;

      indicatorControls.start({ scaleX: 1, transition: { duration: 0.16, ease: ICON_EASE } });
    };

    transitionIndicator();
  }, [activeIndex, reduceMotion, indicatorControls]);

  const handleRouteClick = (to, event, selected) => {
    if (tutorialNavOnly || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const destination = to === '/explorar'
      ? selected ? exploreHomeRoute(location) : exploreReturnRoute()
      : to === '/biblioteca' && !selected
        ? libraryReturnRoute()
      : to;
    const searchParams = new URLSearchParams(location.search);
    const isRegularMangaSearch = to === '/explorar'
      && selected
      && location.pathname === '/explorar'
      && destination === '/explorar?tab=mangas'
      && !searchParams.has('migrationFrom')
      && !searchParams.has('migrationSource')
      && !searchParams.has('migrationTargets');
    if (isRegularMangaSearch) {
      event.preventDefault();
      window.dispatchEvent(new Event(MANGA_CATALOG_HOME_EVENT));
      return;
    }
    const libraryDetail = location.pathname === '/manga'
      && new URLSearchParams(location.search).get('from') === 'biblioteca';
    if (to === '/biblioteca' && (location.pathname === '/biblioteca' || libraryDetail)) {
      event.preventDefault();
      resetSubrouteScroll('/biblioteca');
      if (location.pathname === '/biblioteca') {
        const main = document.querySelector('.library-page-scroll') || document.querySelector('main');
        if (main?.scrollTop > 1) main.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      } else {
        navigate('/biblioteca', { replace: selected });
      }
      return;
    }
    if (to === '/explorar' && selected && location.pathname === '/explorar') {
      event.preventDefault();
      if (`${location.pathname}${location.search}` !== destination) {
        navigate(destination, { replace: true });
      } else {
        resetSubrouteScroll(destination);
        const main = document.querySelector('.catalog-page-scroll') || document.querySelector('main');
        if (main?.scrollTop > 1) main.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      }
      return;
    }
    event.preventDefault();
    if (selected) {
      resetSubrouteScroll(destination);
      if (destination === '/explorar?tab=fuentes') window.dispatchEvent(new Event(SOURCE_CATALOG_HOME_EVENT));
      window.dispatchEvent(new Event(RESET_PAGE_EVENT));
    }
    navigate(destination, { replace: selected });
  };

  return (
    <nav inert={tutorialNavOnly} data-tutorial-nav-only={tutorialNavOnly || undefined} className="browser-mobile-nav md:hidden" aria-label={t('Navegación principal')}>
      {activeIndex !== -1 && (
        <motion.span
          aria-hidden="true"
          className="browser-mobile-nav__indicator"
          initial={false}
          animate={{ x: `${indicatorIndex * 100}%` }}
          transition={{ duration: 0 }}
        >
          <motion.span
            className="browser-mobile-nav__indicator-content"
            initial={false}
            animate={indicatorControls}
            style={{ transformOrigin: '50% 50%' }}
          >
            <span className="browser-mobile-nav__default-underline" />
            <span className="browser-mobile-nav__chainsaw-underline">
              <ChainsawUnderline />
            </span>
          </motion.span>
        </motion.span>
      )}
      {items.map(({ to, label, icon: Icon }, index) => {
        const selected = activeIndex === index;
        return (
          <Link
            key={to}
            to={to === '/explorar'
              ? selected ? exploreHomeRoute(location) : exploreReturnRoute()
              : to === '/biblioteca' && !selected
                ? libraryReturnRoute()
              : to}
            aria-current={selected ? 'page' : undefined}
            className={cn('browser-mobile-nav__item', selected && 'is-active')}
            onClick={(event) => handleRouteClick(to, event, selected)}
          >
            <span aria-hidden="true" className="grid h-[19px] w-[19px] place-items-center">
              <Icon className="browser-mobile-nav__glyph" />
            </span>
            <span>{t(label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
