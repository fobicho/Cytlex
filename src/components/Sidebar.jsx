import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { usePerformanceMode } from '../lib/usePerformanceMode.js';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, ChevronsRight, Compass, Settings as SettingsIcon, UserRound } from 'lucide-react';
import { RESET_PAGE_EVENT } from '../App.jsx';
import { cn } from '../lib/utils.js';
import {
  exploreHomeRoute,
  exploreReturnRoute,
  libraryReturnRoute,
  MANGA_CATALOG_HOME_EVENT,
  SOURCE_CATALOG_HOME_EVENT,
  resetSubrouteScroll,
} from '../lib/searchState.js';
import { settings, SIDEBAR_WIDTH } from '../lib/settings.js';
import { useI18n } from '../lib/i18n.js';
import { cloudSync } from '../lib/cloudSync.js';
import { useScale, px, fontPx } from '../lib/useScale.js';
import CytlexLogoMark from './CytlexLogoMark.jsx';
import ChainsawRouteIcon from './ChainsawRouteIcon.jsx';
import MatrixCodeRain from './MatrixCodeRain.jsx';

const navItems = [
  { to: '/biblioteca', label: 'Biblioteca', icon: BookOpen },
  { to: '/explorar', label: 'Explorar', icon: Compass },
  { to: '/cuenta', label: 'Cuenta', icon: UserRound },
  { to: '/ajustes', label: 'Ajustes', icon: SettingsIcon },
];

const SIDEBAR_GLYPHS = '彼らのすべての機器と器具はまるで命があるかのようだった';
const SIDEBAR_CHINESE_GLYPHS = '药香宫廷医典草本珍珠兰花人参';
const SIDEBAR_GLYPH_EPOCH = Date.now();
const randomSidebarGlyphs = () =>
  Array.from({ length: 12 }, () => SIDEBAR_GLYPHS[Math.floor(Math.random() * SIDEBAR_GLYPHS.length)]).join('');
const randomSidebarChineseGlyphs = () =>
  Array.from(
    { length: 12 },
    () => SIDEBAR_CHINESE_GLYPHS[Math.floor(Math.random() * SIDEBAR_CHINESE_GLYPHS.length)],
  ).join('');
const randomInRange = (min, max) => min + Math.random() * (max - min);
const randomBinaryGlyphs = () => Array.from({ length: 28 }, () => (Math.random() < 0.5 ? '0' : '1')).join('');
const CONTENT_EASE = [0.23, 1, 0.32, 1];
const SIDEBAR_TRANSITION = { type: 'spring', duration: 0.38, bounce: 0 };
const SIDEBAR_SCALE_MIN = 0.72;

export function KusuriyaFallingHerbs({ reduceMotion, top, mobile = false }) {
  const leafCount = mobile ? 12 : 11;
  const [leaves] = useState(() =>
    Array.from({ length: leafCount }, (_, index) => {
      const windDirection = Math.random() < 0.5 ? -1 : 1;
      const rotationAxis = (Math.random() < 0.5 ? -1 : 1) * randomInRange(55, 105);
      return {
        left: mobile
          ? ((index + 0.5) / leafCount) * 100 + randomInRange(-4, 4)
          : ((index + 0.5) / leafCount) * 84 + 4 + randomInRange(-4, 4),
        duration: randomInRange(21, 34),
        delay: -((index / leafCount) * 28 + randomInRange(0, 3)),
        size: randomInRange(mobile ? 12 : 14, mobile ? 17 : 22),
        stillTop: randomInRange(18, 82),
        swayOne: windDirection * randomInRange(3, 8),
        swayTwo: -windDirection * randomInRange(4, 10),
        swayThree: windDirection * randomInRange(2, 6),
        swayDuration: randomInRange(9, 16),
        rotationAxis,
        rotationSway: randomInRange(6, 12) * (Math.random() < 0.5 ? -1 : 1),
        rockDuration: randomInRange(7, 13),
        flower: !mobile && index === 2,
        tone: (!mobile && index === 2) || index % 5 === 0 ? 'vermillion' : index % 3 === 0 ? 'gold' : 'jade',
      };
    }),
  );
  const visibleLeaves = reduceMotion ? leaves.filter((_, index) => index % 3 === 0) : leaves;

  return (
    <div aria-hidden="true" className={cn('kusuriya-falling-herbs', mobile && 'kusuriya-mobile-herbs')} style={{ top }}>
      {visibleLeaves.map((leaf, index) => (
        <span
          key={index}
          className={cn('kusuriya-falling-leaf', `kusuriya-falling-leaf-${leaf.tone}`, reduceMotion && 'kusuriya-falling-leaf-static')}
          style={{
            left: `${leaf.left}%`,
            width: `${leaf.size}px`,
            height: `${leaf.size * 1.55}px`,
            '--fall-duration': `${leaf.duration}s`,
            '--fall-delay': `${leaf.delay}s`,
            '--still-top': `${leaf.stillTop}%`,
            '--sway-one': `${leaf.swayOne}px`,
            '--sway-two': `${leaf.swayTwo}px`,
            '--sway-three': `${leaf.swayThree}px`,
            '--sway-duration': `${leaf.swayDuration}s`,
            '--rotation-axis': `${leaf.rotationAxis}deg`,
            '--rotation-sway': `${leaf.rotationSway}deg`,
            '--rock-duration': `${leaf.rockDuration}s`,
          }}
        >
          <svg className="kusuriya-falling-leaf-shape" viewBox="0 0 32 52" width="100%" height="100%">
          {leaf.flower ? (
            <g transform="translate(1 10)" fill="currentColor">
              <ellipse cx="15" cy="8" rx="4.5" ry="7" /><ellipse cx="15" cy="22" rx="4.5" ry="7" />
              <ellipse cx="8" cy="15" rx="7" ry="4.5" /><ellipse cx="22" cy="15" rx="7" ry="4.5" />
              <circle cx="15" cy="15" r="3" fill="hsl(var(--kusuriya-gold))" />
            </g>
          ) : (
            <>
              <path d="M16 3C30 11 33 30 16 49C-1 30 2 11 16 3Z" fill="currentColor" />
              <path d="M16 46C16 33 17 19 16 7M16 33l8-9M16 25l-7-8" fill="none" stroke="hsl(var(--sidebar-background))" strokeOpacity=".62" strokeWidth="1.2" strokeLinecap="round" />
            </>
          )}
          </svg>
        </span>
      ))}
    </div>
  );
}

function ActiveRouteLabel({
  label,
  active,
  centered = false,
  showGlyphs = false,
  glyphs,
  glyphLanguage = 'japanese',
  binaryGlyphs,
  glyphViewportHeight,
}) {
  const [glitchBurst, setGlitchBurst] = useState('');
  const [characterGlitch, setCharacterGlitch] = useState(null);
  const performanceMode = usePerformanceMode();
  const systemReducedMotion = useReducedMotion();
  const reduceMotion = performanceMode || systemReducedMotion;
  const matrixTheme = document.documentElement.dataset.theme === 'matrix';
  const tickerAnimationDelay = useMemo(() => {
    const duration = matrixTheme ? 24000 : 12000;
    return `${-((Date.now() - SIDEBAR_GLYPH_EPOCH) % duration) / 1000}s`;
  }, [glyphLanguage, matrixTheme]);

  useEffect(() => {
    if (!active || reduceMotion) {
      setGlitchBurst('');
      setCharacterGlitch(null);
      return undefined;
    }
    setCharacterGlitch(null);

    let burstTimer;
    let resetTimer;
    let burstQueue = [];
    let previousBurst = '';
    let stopped = false;

    const nextBurst = () => {
      if (burstQueue.length === 0) {
        burstQueue = matrixTheme ? ['upper', 'lower', 'center', 'character'] : ['upper', 'lower', 'center'];
        for (let index = burstQueue.length - 1; index > 0; index -= 1) {
          const swapIndex = Math.floor(Math.random() * (index + 1));
          [burstQueue[index], burstQueue[swapIndex]] = [burstQueue[swapIndex], burstQueue[index]];
        }
        if (burstQueue[0] === previousBurst) {
          [burstQueue[0], burstQueue[1]] = [burstQueue[1], burstQueue[0]];
        }
      }
      previousBurst = burstQueue.shift();
      return previousBurst;
    };

    const scheduleBurst = () => {
      burstTimer = window.setTimeout(
        () => {
          if (stopped) return;
          const burst = nextBurst();
          if (burst === 'character') {
            const characters = Array.from(label);
            const candidates = characters
              .map((character, index) => ({ character, index }))
              .filter(({ character }) => /\p{L}/u.test(character));
            const target = candidates[Math.floor(Math.random() * candidates.length)];
            const replacements = ['0', '1', '7', '#', '%', '@', '&'];
            setGlitchBurst('');
            setCharacterGlitch(
              target && {
                index: target.index,
                replacement: replacements[Math.floor(Math.random() * replacements.length)],
              },
            );
            resetTimer = window.setTimeout(() => {
              setCharacterGlitch(null);
              scheduleBurst();
            }, 500);
            return;
          }

          setCharacterGlitch(null);
          setGlitchBurst(burst);
          resetTimer = window.setTimeout(() => {
            setGlitchBurst('');
            scheduleBurst();
          }, 220);
        },
        350 + Math.random() * 1200,
      );
    };

    scheduleBurst();
    return () => {
      stopped = true;
      window.clearTimeout(burstTimer);
      window.clearTimeout(resetTimer);
    };
  }, [active, label, matrixTheme, reduceMotion]);

  useEffect(() => {
    if (!document.getElementById('cytlex-sidebar-noto-jp')) {
      const font = document.createElement('link');
      font.id = 'cytlex-sidebar-noto-jp';
      font.rel = 'stylesheet';
      font.href = 'https://cdn.jsdelivr.net/npm/@fontsource-variable/noto-sans-jp@5.3.1/wght.css';
      document.head.appendChild(font);
    }
  }, []);

  const characters = characterGlitch && active ? Array.from(label) : null;
  const glitchIndex = characterGlitch?.index;

  return (
    <span className={cn('sidebar-active-route-label', centered && 'justify-center')}>
      <AnimatePresence initial={false}>
        {active && showGlyphs && (
          <motion.span
            key="glyph-ticker"
            aria-hidden="true"
            className={cn('sidebar-glyph-viewport', showGlyphs && 'sidebar-active-route-glyph-ribbon z-[1]')}
            initial={false}
            animate={{ opacity: 0.68 }}
            exit={{ opacity: 0, transition: { duration: 0.16, ease: 'easeOut' } }}
            transition={{
              opacity: {
                duration: 0.2,
                ease: reduceMotion ? 'easeOut' : 'easeIn',
              },
            }}
            style={
              showGlyphs
                ? {
                    top: '50%',
                    bottom: 'auto',
                    height: `${glyphViewportHeight}px`,
                    transform: 'translateY(-50%)',
                    fontSize: '0.82rem',
                  }
                : undefined
            }
          >
            <span
              key={`glyph-track-${glyphLanguage}`}
              className={cn(
                `sidebar-glyph-track sidebar-glyph-track-${glyphLanguage}`,
                reduceMotion && 'sidebar-glyph-track-static',
              )}
              style={{ animationDelay: tickerAnimationDelay }}
            >
              {[0, 1, 2, 3].map((copy) => (
                <span key={copy}>{glyphs}</span>
              ))}
            </span>
            <span
              className={cn(
                'sidebar-glyph-track sidebar-glyph-track-binary',
                reduceMotion && 'sidebar-glyph-track-static',
              )}
              style={{ animationDelay: tickerAnimationDelay }}
            >
              {[0, 1, 2, 3].map((copy) => (
                <span key={copy}>{binaryGlyphs}</span>
              ))}
            </span>
          </motion.span>
        )}
      </AnimatePresence>
      <motion.span
        key="route-name"
        layout={false}
        transition={{ layout: { duration: 0.24, ease: [0.23, 1, 0.32, 1] } }}
        className={cn(
          'sidebar-active-route-name',
          active && 'sidebar-active-route-name-selected',
          active && glitchBurst && `sidebar-route-glitch-${glitchBurst}`,
          active && reduceMotion && 'sidebar-active-route-name-static',
        )}
        data-label={label}
      >
        {characters && Number.isInteger(glitchIndex) ? (
          <>
            {characters.slice(0, glitchIndex).join('')}
            <span className="sidebar-route-character-glitch">
              <span className="sidebar-route-character-glitch__source">{characters[glitchIndex]}</span>
              <span aria-hidden="true" className="sidebar-route-character-glitch__replacement">
                {characterGlitch.replacement}
              </span>
            </span>
            {characters.slice(glitchIndex + 1).join('')}
          </>
        ) : (
          label
        )}
      </motion.span>
    </span>
  );
}

function routeSection(location) {
  if (location.pathname === '/biblioteca') return '/biblioteca';
  if (location.pathname === '/explorar' || location.pathname === '/resultados') return '/explorar';
  if (location.pathname.startsWith('/manga')) {
    const from = new URLSearchParams(location.search).get('from');
    if (from === 'biblioteca') return '/biblioteca';
    if (from === 'explorar' || from === 'fuentes' || from === 'resultados') return '/explorar';
  }
  return '';
}

export default function Sidebar({ tutorialNavOnly = false }) {
  const { t, language } = useI18n();
  const [collapsed, setCollapsed] = useState(settings.get().sidebarCollapsed);
  const theme = useSyncExternalStore(
    settings.subscribe,
    () => settings.get().theme,
    () => settings.get().theme,
  );
  const [routeGlyphs] = useState(() => ({
    japanese: randomSidebarGlyphs(),
    chinese: randomSidebarChineseGlyphs(),
    binary: randomBinaryGlyphs(),
  }));
  const useChineseGlyphs = theme === 'kusuriya-no-hitorigoto';
  const sidebarGlyphs = useChineseGlyphs ? routeGlyphs.chinese : routeGlyphs.japanese;
  const sidebarGlyphLanguage = useChineseGlyphs ? 'chinese' : 'japanese';
  useEffect(() => {
    if (!useChineseGlyphs || document.getElementById('cytlex-sidebar-noto-sc')) return;
    const font = document.createElement('link');
    font.id = 'cytlex-sidebar-noto-sc';
    font.rel = 'stylesheet';
    font.href = 'https://cdn.jsdelivr.net/npm/@fontsource-variable/noto-sans-sc@5.3.1/wght.css';
    document.head.appendChild(font);
  }, [useChineseGlyphs]);
  const [glyphAnimationDelay] = useState(() => `${-((Date.now() - SIDEBAR_GLYPH_EPOCH) % 12000) / 1000}s`);
  const [routeTops, setRouteTops] = useState({});
  const [supportTop, setSupportTop] = useState(0);
  const activeUsersEnabled = useSyncExternalStore(
    cloudSync.subscribe,
    () => cloudSync.getState().configured,
    () => false,
  );
  const activeUsersCount = useSyncExternalStore(
    cloudSync.subscribe,
    () => cloudSync.getState().activeUsersCount ?? 0,
    () => 0,
  );
  const activeUsersStatus = activeUsersCount === 1 ? t('conectado') : t('conectados');
  const visibleNavItems = navItems;
  const location = useLocation();
  const navigate = useNavigate();
  const scale = useScale(SIDEBAR_SCALE_MIN);
  const performanceMode = usePerformanceMode();
  const systemReducedMotion = useReducedMotion();
  const reduceMotion = performanceMode || systemReducedMotion;
  const routeIconSize = Math.max(16, Math.round(20 * scale));
  const routeVerticalPadding = Math.max(7, Math.round(10 * scale));
  const routeHorizontalPadding = Math.max(6, Math.round(8 * scale));
  const routeHeight = routeIconSize + routeVerticalPadding * 2;
  const navigationPadding = Math.max(6, Math.round(12 * scale));
  const navigationGap = Math.max(2, Math.round(4 * scale));
  const routeLabelHeight = Math.round(Math.max(11, Math.round(14 * scale * 0.95)) * 1.5);
  const activeRouteIndex = visibleNavItems.findIndex(
    (item) => routeSection(location) === item.to || location.pathname === item.to,
  );

  useLayoutEffect(() => {
    if (theme !== 'chainsaw-man') return undefined;

    const sidebar = document.querySelector('.sidebar-navigation')?.closest('aside');
    const updatePosition = () => {
      const nav = sidebar?.querySelector('.sidebar-navigation');
      if (!sidebar || !nav) return;
      const sidebarTop = sidebar.getBoundingClientRect().top;
      const positions = [...nav.querySelectorAll('a[aria-label]')].map(
        (route) => route.getBoundingClientRect().top - sidebarTop,
      );
      const donationTop = nav.querySelector('.sidebar-donations-ribbon')?.getBoundingClientRect().top - sidebarTop;
      setRouteTops((current) =>
        positions.length === current.length && positions.every((top, index) => Math.abs(top - current[index]) < 0.5)
          ? current
          : positions,
      );
      if (Number.isFinite(donationTop)) {
        setSupportTop((current) => (Math.abs(donationTop - current) < 0.5 ? current : donationTop));
      }
    };

    updatePosition();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updatePosition);
    if (sidebar) observer?.observe(sidebar);
    const nav = sidebar?.querySelector('.sidebar-navigation');
    if (nav) {
      observer?.observe(nav);
      nav.addEventListener('scroll', updatePosition, { passive: true });
    }
    window.addEventListener('resize', updatePosition);
    return () => {
      observer?.disconnect();
      nav?.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
    };
  }, [collapsed, scale, theme]);

  useLayoutEffect(() => {
    const updateLabelMask = () => {
      if (collapsed) return;
      const activeRouteLabel = document.querySelector(
        '.sidebar-active-route-ribbon .sidebar-active-route-name-selected',
      );
      document.querySelectorAll('.sidebar-active-route-glyph-ribbon').forEach((ribbon) => {
        const donationButton = ribbon.closest('.sidebar-donations-ribbon');
        const label = donationButton?.querySelector('.sidebar-active-route-name-selected') || activeRouteLabel;
        if (!label) return;

        const ribbonRect = ribbon.getBoundingClientRect();
        const labelRect = label.getBoundingClientRect();
        if (!ribbonRect.width) return;

        const start = ((labelRect.left - ribbonRect.left - 4) / ribbonRect.width) * 100;
        const end = ((labelRect.right - ribbonRect.left + 4) / ribbonRect.width) * 100;
        const fade = (18 / ribbonRect.width) * 100;
        ribbon.style.setProperty('--active-route-label-start', `${start}%`);
        ribbon.style.setProperty('--active-route-label-end', `${end}%`);
        ribbon.style.setProperty('--active-route-label-fade-start', `${Math.max(12, start - fade)}%`);
        ribbon.style.setProperty('--active-route-label-fade-end', `${Math.min(88, end + fade)}%`);
      });
    };

    if (collapsed) return;
    updateLabelMask();
    const sidebar = document.querySelector('.sidebar-active-route-glyph-ribbon')?.closest('aside');
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateLabelMask) : null;
    if (sidebar) resizeObserver?.observe(sidebar);
    document
      .querySelectorAll('.sidebar-active-route-glyph-ribbon, .sidebar-active-route-ribbon, .sidebar-donations-ribbon')
      .forEach((element) => {
        resizeObserver?.observe(element);
      });
    window.addEventListener('resize', updateLabelMask);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updateLabelMask);
    };
  }, [activeRouteIndex, collapsed, language, scale]);
  const navIconCenter =
    Math.max(6, Math.round(12 * scale)) + Math.max(6, Math.round(8 * scale)) + Math.max(20, Math.round(32 * scale)) / 2;
  const ribbonLogoSize = Math.max(22, Math.round(30 * scale));
  const ribbonLogoOffset = navIconCenter - ribbonLogoSize / 2;
  const headerHeight = px(38, scale, 34);
  const sidebarTransition = reduceMotion ? { duration: 0 } : SIDEBAR_TRANSITION;
  const supportLabel = t('Donaciones');
  const renderLogoMark = (size) => (
    <CytlexLogoMark
      decorative
      reduceMotion={reduceMotion}
      strokeWidth={0}
      themeColor
      style={{ width: size, height: size }}
    />
  );
  const renderBrand = (key) => (
    <span key={key} className="sidebar-ribbon-brand flex shrink-0 items-center" style={{ gap: px(8, scale, 6) }}>
      {renderLogoMark(ribbonLogoSize)}
      <span
        className="sidebar-ribbon-brand-name whitespace-nowrap self-center font-brand font-semibold leading-[1.2] tracking-tight"
        style={{ fontSize: fontPx(18, scale) }}
      >
        Cytlex
      </span>
    </span>
  );
  const renderRibbonSegment = (copyIndex) => (
    <span key={copyIndex} className="sidebar-ribbon-segment flex shrink-0 items-center">
      {renderBrand(`${copyIndex}-a`)}
      <span className="sidebar-ribbon-separator" aria-hidden="true">
        ·
      </span>
      {renderBrand(`${copyIndex}-b`)}
      <span className="sidebar-ribbon-separator" aria-hidden="true">
        ·
      </span>
    </span>
  );

  useEffect(
    () =>
      settings.subscribe((s) => {
        setCollapsed(s.sidebarCollapsed);
      }),
    [],
  );

  const toggle = () => settings.set({ sidebarCollapsed: !collapsed });

  return (
    <motion.aside
      initial={false}
      animate={{ width: Math.round((collapsed ? SIDEBAR_WIDTH.collapsed : SIDEBAR_WIDTH.default) * scale) }}
      transition={sidebarTransition}
      className="sidebar-view-transition relative z-20 h-full flex flex-col border-r border-sidebar-border/70 bg-sidebar overflow-visible"
    >
      <div
        className="relative flex shrink-0 items-center overflow-hidden border-b border-border/70"
        style={{ height: headerHeight, minHeight: headerHeight, maxHeight: headerHeight }}
      >
        <AnimatePresence initial={false} mode="sync">
          {collapsed ? (
            <motion.div
              key="sidebar-brand-mark"
              initial={{ opacity: 0, transform: 'translateX(-2px)' }}
              animate={{ opacity: 1, transform: 'translateX(0)' }}
              exit={{ opacity: 0, transform: 'translateX(2px)' }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: CONTENT_EASE }}
              className="sidebar-ribbon-brand absolute inset-y-0 left-0 flex shrink-0 items-center"
              style={{ paddingLeft: ribbonLogoOffset }}
            >
              {renderLogoMark(ribbonLogoSize)}
            </motion.div>
          ) : (
            <motion.div
              key="sidebar-brand-ribbon"
              initial={{ opacity: 0, transform: 'translateX(-2px)' }}
              animate={{ opacity: 1, transform: 'translateX(0)' }}
              exit={{ opacity: 0, transform: 'translateX(2px)' }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: CONTENT_EASE, delay: 0.04 }}
              className="absolute inset-y-0 left-0 flex min-w-0 items-center"
              style={{ right: 0 }}
            >
              {reduceMotion ? (
                <span
                  role="img"
                  aria-label="Cytlex"
                  className="flex items-center"
                  style={{ paddingLeft: ribbonLogoOffset }}
                >
                  {renderBrand('static')}
                </span>
              ) : (
                <div className="sidebar-ribbon-viewport" style={{ paddingLeft: ribbonLogoOffset }}>
                  <div className="sidebar-ribbon-track" role="img" aria-label="Cytlex">
                    {[0, 1].map(renderRibbonSegment)}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <MatrixCodeRain reducedMotion={reduceMotion} top={headerHeight} />
      {theme === 'kusuriya-no-hitorigoto' && (
        <KusuriyaFallingHerbs reduceMotion={reduceMotion} top={headerHeight} />
      )}
      <nav
        aria-label={t('Navegación principal')}
        inert={tutorialNavOnly}
        className="sidebar-navigation relative z-[1] isolate flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col"
        style={{
          gap: `${navigationGap}px`,
          padding: `${navigationPadding}px`,
        }}
      >
        {visibleNavItems.map((item) => {
          const isActive = routeSection(location) === item.to || location.pathname === item.to;
          const isVisualActive = isActive;
          const destination =
            item.to === '/explorar'
              ? isActive
                ? exploreHomeRoute(location)
                : exploreReturnRoute()
              : item.to === '/biblioteca' && !isActive
                ? libraryReturnRoute()
                : item.to;
          const Icon = item.icon;
          const routeLabelDelay = collapsed ? 0 : 0.08;
          return (
            <NavLink
              key={item.to}
              aria-current={isActive ? 'page' : undefined}
              aria-label={t(item.label)}
              title={collapsed ? t(item.label) : undefined}
              className="relative block w-full rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              to={
                tutorialNavOnly && item.to === '/explorar'
                  ? '/explorar?tab=mangas'
                  : tutorialNavOnly && item.to === '/ajustes'
                    ? `/ajustes?tutorial=1&section=apariencia`
                    : destination
              }
              onClick={(event) => {
                if (
                  tutorialNavOnly ||
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                const libraryDetail =
                  location.pathname === '/manga' && new URLSearchParams(location.search).get('from') === 'biblioteca';
                if (item.to === '/biblioteca' && (location.pathname === '/biblioteca' || libraryDetail)) {
                  event.preventDefault();
                  resetSubrouteScroll('/biblioteca');
                  if (location.pathname === '/biblioteca') {
                    const main = document.querySelector('.library-page-scroll') || document.querySelector('main');
                    if (main?.scrollTop > 1) main.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
                  } else {
                    navigate('/biblioteca');
                  }
                  return;
                }
                if (item.to === '/explorar' && isActive && location.pathname === '/explorar') {
                  const searchParams = new URLSearchParams(location.search);
                  const isMangaCatalog =
                    destination === '/explorar?tab=mangas' &&
                    !searchParams.has('migrationFrom') &&
                    !searchParams.has('migrationSource') &&
                    !searchParams.has('migrationTargets');
                  if (isMangaCatalog) {
                    event.preventDefault();
                    window.dispatchEvent(new Event(MANGA_CATALOG_HOME_EVENT));
                    return;
                  }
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
                if (isActive) {
                  resetSubrouteScroll(destination);
                  if (destination === '/explorar?tab=fuentes')
                    window.dispatchEvent(new Event(SOURCE_CATALOG_HOME_EVENT));
                  window.dispatchEvent(new Event(RESET_PAGE_EVENT));
                }
                navigate(destination, { replace: isActive });
              }}
            >
              <div
                className={cn(
                  'relative flex items-center rounded-md',
                  'overflow-hidden',
                  isVisualActive && 'sidebar-active-route-ribbon',
                  isVisualActive && theme === 'kusuriya-no-hitorigoto' && 'kusuriya-active-route-ribbon',
                  isVisualActive
                    ? `transition-[gap,padding,border-color] ${theme === 'chainsaw-man' ? 'duration-200' : 'duration-300'} [transition-timing-function:cubic-bezier(0.77,0,0.175,1)]`
                    : `transition-[border-color] ${theme === 'chainsaw-man' ? 'duration-200' : 'duration-300'} [transition-timing-function:cubic-bezier(0.77,0,0.175,1)]`,
                  isVisualActive
                    ? theme === 'chainsaw-man' && !collapsed
                      ? 'bg-transparent font-semibold text-primary'
                      : 'bg-primary/10 font-semibold text-primary ring-1 ring-inset ring-primary/25'
                    : 'font-medium text-sidebar-foreground hover:bg-sidebar-accent/50',
                )}
                style={{
                  paddingTop: `${routeVerticalPadding}px`,
                  paddingBottom: `${routeVerticalPadding}px`,
                  justifyContent: 'center',
                  gap: isVisualActive && !collapsed ? `${Math.max(6, Math.round(8 * scale))}px` : 0,
                  paddingLeft: isVisualActive && !collapsed ? `${Math.max(6, Math.round(8 * scale))}px` : 0,
                  paddingRight: isVisualActive && !collapsed ? `${Math.max(6, Math.round(8 * scale))}px` : 0,
                  height: `${routeHeight}px`,
                  fontSize: fontPx(14, scale, 11),
                }}
              >
                {isVisualActive && (theme !== 'chainsaw-man' || collapsed) && (
                  <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-primary" />
                )}
                {isVisualActive ? (
                  <>
                    <AnimatePresence initial={false}>
                      {collapsed && (
                        <motion.div
                          key="active-route-icon"
                          aria-hidden="true"
                          className="absolute inset-0 grid place-items-center"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{
                            opacity: 0,
                            transition: reduceMotion ? { duration: 0 } : { duration: 0.16, ease: CONTENT_EASE },
                          }}
                          transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: CONTENT_EASE }}
                        >
                          <Icon
                            className="shrink-0"
                            aria-hidden="true"
                            strokeWidth={1.9}
                            style={{ width: `${routeIconSize}px`, height: `${routeIconSize}px` }}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                    <motion.span
                      animate={{
                        opacity: collapsed ? 0 : 1,
                        transform: collapsed ? 'translateX(-2px)' : 'translateX(0)',
                      }}
                      transition={
                        reduceMotion
                          ? { duration: 0 }
                          : { duration: 0.22, ease: CONTENT_EASE, delay: collapsed ? 0 : 0.08 }
                      }
                      className="relative z-[3] min-w-0 whitespace-nowrap overflow-hidden leading-normal"
                      style={{
                        flex: collapsed ? '0 1 0px' : '1 1 0px',
                        transitionProperty: 'flex',
                        transitionDuration: reduceMotion ? '0ms' : '320ms',
                        transitionTimingFunction: 'cubic-bezier(0.77, 0, 0.175, 1)',
                      }}
                    >
                      {!collapsed && (
                        <ActiveRouteLabel
                          label={t(item.label)}
                          active={isVisualActive}
                          centered
                        />
                      )}
                    </motion.span>
                  </>
                ) : (
                  <>
                    <AnimatePresence initial={false}>
                      {collapsed && (
                        <motion.div
                          key="collapsed-icon"
                          aria-hidden="true"
                          className="absolute inset-0 grid place-items-center"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{
                            opacity: 0,
                            transition: reduceMotion ? { duration: 0 } : { duration: 0.16, ease: CONTENT_EASE },
                          }}
                          transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: CONTENT_EASE }}
                        >
                          <Icon
                            className="shrink-0"
                            aria-hidden="true"
                            strokeWidth={1.9}
                            style={{ width: `${routeIconSize}px`, height: `${routeIconSize}px` }}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                    <span
                      className="absolute inset-y-0 flex min-w-0 items-center overflow-hidden"
                      style={{
                        left: collapsed ? 0 : `${Math.max(6, Math.round(8 * scale))}px`,
                        right: collapsed ? 0 : `${Math.max(6, Math.round(8 * scale))}px`,
                      }}
                    >
                      <motion.span
                        animate={{
                          opacity: collapsed ? 0 : 1,
                          transform: collapsed && !reduceMotion ? 'translateX(10px)' : 'translateX(0)',
                        }}
                        transition={
                          reduceMotion
                            ? { duration: 0 }
                            : { duration: 0.22, ease: CONTENT_EASE, delay: routeLabelDelay }
                        }
                        className="min-w-0 whitespace-nowrap leading-normal"
                      >
                        {!collapsed && <ActiveRouteLabel label={t(item.label)} active={false} />}
                      </motion.span>
                    </span>
                  </>
                )}
              </div>
            </NavLink>
          );
        })}
        <motion.span
          aria-hidden="true"
          className="sidebar-glyph-viewport sidebar-active-route-glyph-ribbon z-[1]"
          initial={false}
          animate={{ opacity: activeRouteIndex >= 0 && !collapsed ? 0.68 : 0 }}
          transition={
            reduceMotion || theme === 'chainsaw-man'
              ? { duration: 0 }
              : { opacity: { duration: 0.22, ease: CONTENT_EASE, delay: collapsed ? 0 : 0.08 } }
          }
          style={{
            top: `${navigationPadding + routeVerticalPadding + Math.round((routeIconSize - routeLabelHeight) / 2)}px`,
            left: `${navigationPadding + routeHorizontalPadding}px`,
            right: `${navigationPadding + routeHorizontalPadding}px`,
            bottom: 'auto',
            height: `${routeLabelHeight}px`,
            fontSize: '0.82rem',
            transform: `translate3d(0, ${Math.max(0, activeRouteIndex) * (routeHeight + navigationGap)}px, 0)`,
          }}
        >
          <span
            key={`active-route-glyphs-${sidebarGlyphLanguage}`}
            className={cn(
              `sidebar-glyph-track sidebar-glyph-track-${sidebarGlyphLanguage}`,
              reduceMotion && 'sidebar-glyph-track-static',
            )}
            style={{ animationDelay: glyphAnimationDelay }}
          >
            {[0, 1, 2, 3].map((copy) => (
              <span key={copy}>{sidebarGlyphs}</span>
            ))}
          </span>
          <span
            className={cn(
              'sidebar-glyph-track sidebar-glyph-track-binary',
              reduceMotion && 'sidebar-glyph-track-static',
            )}
            style={{ animationDelay: glyphAnimationDelay }}
          >
            {[0, 1, 2, 3].map((copy) => (
              <span key={copy}>{routeGlyphs.binary}</span>
            ))}
          </span>
        </motion.span>

        <div className="relative z-[1] mt-auto flex shrink-0 flex-col" style={{ gap: px(8, scale, 6) }}>
          {theme === 'kusuriya-no-hitorigoto' && !collapsed && (
            <div aria-hidden="true" className="kusuriya-apothecary">
              <img src="/kusuriya-maomao.png" alt="" draggable={false} />
            </div>
          )}
          {activeUsersEnabled && (
            <div className="relative">
              {theme === 'chainsaw-man' && (
                <motion.img
                  src="/yoru-pochita.png"
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  initial={false}
                  animate={{ width: Math.max(56, Math.round((collapsed ? 64 : 112) * scale)) }}
                  transition={sidebarTransition}
                  className="pointer-events-none absolute left-1/2 z-10 block select-none"
                  style={{
                    bottom: 'calc(100% + 6px)',
                    transform: 'translateX(-50%) rotate(-2deg)',
                    filter: 'drop-shadow(0 2px 3px rgba(0, 0, 0, 0.28))',
                  }}
                />
              )}
            <div
              title={`${activeUsersCount} ${activeUsersStatus}`}
              className="sidebar-active-users relative flex min-w-0 items-center overflow-hidden"
              style={{
                justifyContent: collapsed ? 'center' : 'flex-start',
                gap: `${Math.max(5, Math.round(6 * scale))}px`,
                paddingLeft: `${Math.max(6, Math.round(8 * scale))}px`,
                paddingRight: `${Math.max(6, Math.round(8 * scale))}px`,
                minHeight: `${Math.max(28, Math.round(30 * scale))}px`,
                fontSize: fontPx(12, scale, 10),
              }}
            >
              <span className={cn('flex shrink-0 items-center', collapsed && 'absolute inset-0 justify-center')} style={{ gap: `${Math.max(5, Math.round(6 * scale))}px` }}>
                <span className="sidebar-active-users-pulse" aria-hidden="true" />
                <span className="sidebar-active-users-count shrink-0 font-semibold tabular-nums">
                  {activeUsersCount}
                </span>
              </span>
              {collapsed && <span className="sr-only">{activeUsersStatus}</span>}
              <motion.span
                aria-hidden={collapsed}
                animate={{ opacity: collapsed ? 0 : 1 }}
                initial={false}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: CONTENT_EASE, delay: collapsed ? 0 : 0.08 }}
                className="min-w-0 whitespace-nowrap overflow-hidden leading-normal"
                style={{
                  flex: collapsed ? '0 1 0px' : '1 1 0px',
                  transitionProperty: 'flex',
                  transitionDuration: reduceMotion ? '0ms' : '320ms',
                  transitionTimingFunction: 'cubic-bezier(0.77, 0, 0.175, 1)',
                }}
              >
                {!collapsed && (
                  <span className="flex min-w-0 flex-1 items-center overflow-hidden">
                    <span className="sidebar-active-users-label min-w-0 truncate">{activeUsersStatus}</span>
                    <span aria-hidden="true" className="sidebar-active-users-glyphs">
                      <span
                        key={`active-users-glyphs-${sidebarGlyphLanguage}`}
                        className={cn(`sidebar-glyph-track sidebar-glyph-track-${sidebarGlyphLanguage}`, reduceMotion && 'sidebar-glyph-track-static')}
                        style={{ animationDelay: '0s' }}
                      >
                        {[0, 1, 2, 3].map((copy) => (
                          <span key={copy}>{sidebarGlyphs}</span>
                        ))}
                      </span>
                      <span
                        className={cn('sidebar-glyph-track sidebar-glyph-track-binary', reduceMotion && 'sidebar-glyph-track-static')}
                        style={{ animationDelay: glyphAnimationDelay }}
                      >
                        {[0, 1, 2, 3].map((copy) => (
                          <span key={copy}>{routeGlyphs.binary}</span>
                        ))}
                      </span>
                    </span>
                  </span>
                )}
              </motion.span>
            </div>
            </div>
          )}
          <div inert={tutorialNavOnly} className="shrink-0" style={{ padding: '0px' }}>
            <button
              type="button"
              onClick={() => navigate('/ajustes?section=apoyo')}
              title={supportLabel}
              aria-label={supportLabel}
              className={cn(
                'sidebar-donations-ribbon relative w-full flex items-center overflow-hidden rounded-md font-semibold',
                'transition-[gap,padding,color,background-color,border-color] duration-300 [transition-timing-function:cubic-bezier(0.77,0,0.175,1)]',
                `${theme === 'chainsaw-man' && !collapsed ? 'bg-transparent text-primary' : 'bg-primary/10 text-primary ring-1 ring-inset ring-primary/25'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset`,
              )}
              style={{
                justifyContent: 'center',
                gap: collapsed ? 0 : `${Math.max(6, Math.round(8 * scale))}px`,
                paddingTop: `${routeVerticalPadding}px`,
                paddingBottom: `${routeVerticalPadding}px`,
                paddingLeft: collapsed ? 0 : `${Math.max(6, Math.round(8 * scale))}px`,
                paddingRight: collapsed ? 0 : `${Math.max(6, Math.round(8 * scale))}px`,
                height: `${routeHeight}px`,
                fontSize: fontPx(14, scale, 11),
              }}
            >
              {(theme !== 'chainsaw-man' || collapsed) && (
                <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-primary" />
              )}
              <AnimatePresence initial={false}>
                {collapsed && (
                  <motion.div
                    key="support-icon"
                    initial={{ opacity: 0, transform: 'translateX(-10px)' }}
                    animate={{ opacity: 1, transform: 'translateX(0)' }}
                    exit={{
                      opacity: 0,
                      transform: 'translateX(-10px)',
                      transition: reduceMotion ? { duration: 0 } : { duration: 0.16, ease: CONTENT_EASE },
                    }}
                    transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: CONTENT_EASE }}
                    className="absolute inset-0 grid place-items-center"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden="true"
                      style={{
                        width: `${Math.max(14, Math.round(20 * scale))}px`,
                        height: `${Math.max(14, Math.round(20 * scale))}px`,
                      }}
                    >
                      <path d="M11.351 2.715c-2.7 0-4.986.025-6.83.26C2.078 3.285 0 5.154 0 8.61c0 3.506.182 6.13 1.585 8.493 1.584 2.701 4.233 4.182 7.662 4.182h.83c4.209 0 6.494-2.234 7.637-4a9.5 9.5 0 0 0 1.091-2.338C21.792 14.688 24 12.22 24 9.208v-.415c0-3.247-2.13-5.507-5.792-5.87-1.558-.156-2.65-.208-6.857-.208m0 1.947c4.208 0 5.09.052 6.571.182 2.624.311 4.13 1.584 4.13 4v.39c0 2.156-1.792 3.844-3.87 3.844h-.935l-.156.649c-.208 1.013-.597 1.818-1.039 2.546-.909 1.428-2.545 3.064-5.922 3.064h-.805c-2.571 0-4.831-.883-6.078-3.195-1.09-2-1.298-4.155-1.298-7.506 0-2.181.857-3.402 3.012-3.714 1.533-.233 3.559-.26 6.39-.26m6.547 2.287c-.416 0-.65.234-.65.546v2.935c0 .311.234.545.65.545 1.324 0 2.051-.754 2.051-2s-.727-2.026-2.052-2.026m-10.39.182c-1.818 0-3.013 1.48-3.013 3.142 0 1.533.858 2.857 1.949 3.897.727.701 1.87 1.429 2.649 1.896a1.47 1.47 0 0 0 1.507 0c.78-.467 1.922-1.195 2.623-1.896 1.117-1.039 1.974-2.364 1.974-3.897 0-1.662-1.247-3.142-3.039-3.142-1.065 0-1.792.545-2.338 1.298-.493-.753-1.246-1.298-2.312-1.298" />
                    </svg>
                  </motion.div>
                )}
              </AnimatePresence>
              <motion.span
                animate={{
                  opacity: collapsed ? 0 : 1,
                }}
                transition={
                  reduceMotion ? { duration: 0 } : { duration: 0.22, ease: CONTENT_EASE, delay: collapsed ? 0 : 0.08 }
                }
                className="min-w-0 whitespace-nowrap overflow-hidden leading-normal"
                style={{
                  flex: collapsed ? '0 1 0px' : '1 1 0px',
                  transitionProperty: 'flex',
                  transitionDuration: reduceMotion ? '0ms' : '320ms',
                  transitionTimingFunction: 'cubic-bezier(0.77, 0, 0.175, 1)',
                }}
              >
                {!collapsed && (
                  <ActiveRouteLabel
                    label={supportLabel}
                    active={true}
                    centered
                    showGlyphs
                    glyphs={sidebarGlyphs}
                    glyphLanguage={sidebarGlyphLanguage}
                    binaryGlyphs={routeGlyphs.binary}
                    glyphViewportHeight={routeLabelHeight}
                  />
                )}
              </motion.span>
            </button>
          </div>
        </div>
      </nav>

      {theme === 'chainsaw-man' && !collapsed && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[2] overflow-hidden">
          {activeRouteIndex >= 0 && (
            <div
              className="absolute left-0 overflow-visible"
              style={{
                top:
                  routeTops[activeRouteIndex] ??
                  headerHeight + navigationPadding + activeRouteIndex * (routeHeight + navigationGap),
                width: `calc(100% - ${navigationPadding * 2}px + ${px(20, scale, 16)}px)`,
                height: `${routeHeight}px`,
              }}
            >
              <ChainsawRouteIcon animate={!reduceMotion} />
            </div>
          )}
          <div
            className="absolute left-0 overflow-visible"
            style={{
              top: supportTop,
              width: `calc(100% - ${navigationPadding * 2}px + ${px(20, scale, 16)}px)`,
              height: `${routeHeight}px`,
            }}
          >
            <ChainsawRouteIcon animate={!reduceMotion} />
          </div>
        </div>
      )}

      <div
        inert={tutorialNavOnly}
        className="relative z-[1] shrink-0"
        style={{ padding: `0 ${Math.max(6, Math.round(12 * scale))}px ${Math.max(6, Math.round(12 * scale))}px` }}
      >
        <motion.button
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.94 }}
          onClick={toggle}
          aria-label={collapsed ? t('Expandir menu lateral') : t('Colapsar menu lateral')}
          aria-expanded={!collapsed}
          title={collapsed ? t('Expandir') : t('Colapsar')}
          className="mx-auto grid shrink-0 place-items-center bg-transparent text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          style={{
            width: `${Math.max(36, Math.round(40 * scale))}px`,
            height: `${Math.max(36, Math.round(40 * scale))}px`,
            padding: 0,
          }}
        >
          <motion.span
            className="flex items-center justify-center"
            animate={{ transform: `rotate(${collapsed ? 0 : 180}deg)` }}
            transition={reduceMotion ? { duration: 0 } : SIDEBAR_TRANSITION}
          >
            <ChevronsRight
              style={{
                width: `${Math.max(15, Math.round(18 * scale))}px`,
                height: `${Math.max(15, Math.round(18 * scale))}px`,
              }}
            />
          </motion.span>
        </motion.button>
      </div>
    </motion.aside>
  );
}
