import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/utils.js';

const MATRIX_GLYPHS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz@#$%&*+-=<>?{}[]/\\|~';
const MATRIX_CODE_LANES = [4, 18, 30, 45, 59, 73, 87, 97];
const randomGlyph = (exclude = '') => {
  let glyph = '';
  do { glyph = MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)]; }
  while (glyph === exclude);
  return glyph;
};

function glitchText(text) {
  const glyphs = text.split('');
  const positions = new Set();
  const changes = Math.min(glyphs.length, 2 + Math.floor(Math.random() * 2));
  while (positions.size < changes) {
    positions.add(Math.floor(Math.random() * glyphs.length));
  }
  positions.forEach((index) => {
    glyphs[index] = randomGlyph(glyphs[index]);
  });
  return glyphs.join('');
}

function getMinimumRibbonGap(width) {
  return Math.min(8.5, Math.max(3, (32 / width) * 100));
}

function createRibbonPositions(count, width) {
  const minGap = getMinimumRibbonGap(width);
  const extraSpace = Math.max(0, 92 - (count - 1) * minGap);
  const weights = Array.from({ length: count - 1 }, () => 0.35 + Math.random() ** 2 * 3);
  const totalWeight = weights.reduce((total, weight) => total + weight, 0) || 1;
  const positions = [4];
  for (let index = 0; index < count - 1; index += 1) {
    positions.push(positions[index] + minGap + extraSpace * (weights[index] / totalWeight));
  }
  return positions;
}

const MATRIX_CODE_STREAMS = MATRIX_CODE_LANES.map((position, index) => {
  const depth = [0, 2, 1, 0, 2, 1, 0, 2][index];
  const sizeRange = [[6, 8], [8, 10], [10, 13]][depth];
  const glitchIndex = depth > 0 ? 4 + Math.floor(Math.random() * 56) : -1;
  return {
    left: `${position}%`,
    depth,
    duration: `${([30, 24, 18][depth] + (index % 3) * 1.5) * 1.15}s`,
    delay: `${-((index * 7 + 3) % 23)}s`,
    opacity: [0.075, 0.11, 0.16][depth],
    glyphs: Array.from({ length: 64 }, (_, glyphIndex) => {
      const character = randomGlyph();
      const glitch = glyphIndex === glitchIndex;
      return {
        character,
        glitchCharacter: glitch ? randomGlyph(character) : '',
        size: sizeRange[0] + Math.floor(Math.random() * (sizeRange[1] - sizeRange[0] + 1)),
        opacity: Number((0.35 + Math.random() * 0.5).toFixed(2)),
        glitch,
        glitchDelay: `${-(Math.random() * 8).toFixed(2)}s`,
        glitchDuration: `${(7 + Math.random() * 4).toFixed(2)}s`
      };
    })
  };
});
const TUTORIAL_STREAMS = Array.from({ length: 10 }, (_, index) => {
  const stream = MATRIX_CODE_STREAMS[index % MATRIX_CODE_STREAMS.length];
  return {
    ...stream,
    opacity: [0.18, 0.28, 0.4][stream.depth],
    text: stream.glyphs.map(({ character }) => character).join('')
  };
});

export default function MatrixCodeRain({ reducedMotion, top = 0, className = '', variant = 'sidebar', active = true }) {
  const rainRef = useRef(null);
  const [tutorialPositions, setTutorialPositions] = useState(() => createRibbonPositions(
    TUTORIAL_STREAMS.length,
    typeof window === 'undefined' ? 1440 : window.innerWidth
  ));
  const tutorialPositionsRef = useRef(tutorialPositions);
  const [wideTutorial, setWideTutorial] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia?.('(min-width: 768px)').matches
  ));
  useEffect(() => {
    if (variant !== 'tutorial') return undefined;
    const media = window.matchMedia('(min-width: 768px)');
    const update = () => setWideTutorial(media.matches);
    update();
    media.addEventListener?.('change', update);
    let resizeTimer;
    const resize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        const width = rainRef.current?.getBoundingClientRect().width || window.innerWidth;
        const positions = createRibbonPositions(TUTORIAL_STREAMS.length, width);
        tutorialPositionsRef.current = positions;
        setTutorialPositions(positions);
      }, 160);
    };
    window.addEventListener('resize', resize);
    return () => {
      media.removeEventListener?.('change', update);
      window.removeEventListener('resize', resize);
      window.clearTimeout(resizeTimer);
    };
  }, [variant]);

  useEffect(() => {
    if (variant !== 'tutorial' || reducedMotion || !active) return undefined;
    let timer;
    const restoreTimers = new Map();
    const triggerGlitch = () => {
      const rain = rainRef.current;
      const visibleStreams = [...(rain?.querySelectorAll('.sidebar-matrix-rain-stream') || [])]
        .filter((stream) => {
          const bounds = stream.getBoundingClientRect();
          return bounds.bottom > 0 && bounds.top < window.innerHeight;
        });
      if (visibleStreams.length) {
        const stream = visibleStreams[Math.floor(Math.random() * visibleStreams.length)];
        const target = stream.querySelector('.onboarding-matrix-rain-copy[data-original-text], .sidebar-matrix-glyph-glitch[data-original-character]');
        if (target) {
          const original = target.dataset.originalText || target.dataset.originalCharacter;
          const changed = target.dataset.originalText ? glitchText(original) : randomGlyph(original);
          target.textContent = changed;
          if (target.dataset.originalText) target.dataset.glitchText = changed;
          else target.dataset.glitchCharacter = changed;
          target.classList.add('onboarding-matrix-glitch-active');
          let restoreTimer;
          restoreTimer = window.setTimeout(() => {
            target.textContent = original;
            target.classList.remove('onboarding-matrix-glitch-active');
            restoreTimers.delete(restoreTimer);
          }, 220);
          restoreTimers.set(restoreTimer, { target, original });
        }
      }
      timer = window.setTimeout(triggerGlitch, 4500 + Math.random() * 3500);
    };
    timer = window.setTimeout(triggerGlitch, 1800 + Math.random() * 1800);
    return () => {
      window.clearTimeout(timer);
      restoreTimers.forEach(({ target, original }, restoreTimer) => {
        window.clearTimeout(restoreTimer);
        target.textContent = original;
        target.classList.remove('onboarding-matrix-glitch-active');
      });
    };
  }, [active, reducedMotion, variant]);

  const streams = variant === 'tutorial' ? TUTORIAL_STREAMS : MATRIX_CODE_STREAMS;
  const glyphCount = variant === 'tutorial' && !wideTutorial ? 28 : 64;
  const glyphScale = variant === 'tutorial' ? 1.5 : 1;
  const respawnStream = (event) => {
    if (variant !== 'tutorial') return;
    const stream = event.currentTarget;
    const index = Number(stream.dataset.streamIndex);
    const positions = tutorialPositionsRef.current;
    const current = positions[index];
    const width = rainRef.current?.getBoundingClientRect().width || window.innerWidth;
    const minGap = getMinimumRibbonGap(width);
    const occupied = positions.filter((_, otherIndex) => otherIndex !== index);
    const freePositions = Array.from({ length: 185 }, (_, candidateIndex) => 4 + candidateIndex * 0.5)
      .filter((position) => occupied.every((other) => Math.abs(position - other) >= minGap));
    const candidates = freePositions.filter((position) => Math.abs(position - current) >= 12);
    const nextCandidates = candidates.length
      ? candidates
      : freePositions.filter((position) => Math.abs(position - current) >= minGap);
    if (nextCandidates.length) {
      const nextPositions = [...positions];
      nextPositions[index] = nextCandidates[Math.floor(Math.random() * nextCandidates.length)];
      tutorialPositionsRef.current = nextPositions;
      setTutorialPositions(nextPositions);
    }
  };

  return (
    <div
      aria-hidden="true"
      ref={rainRef}
      className={cn(
        'sidebar-matrix-rain',
        reducedMotion && 'sidebar-matrix-rain-static',
        !active && 'sidebar-matrix-rain-paused',
        className
      )}
      style={{ top }}
    >
      {streams.map((stream, index) => (
        <span
          key={index}
          className="sidebar-matrix-rain-stream"
          data-stream-index={index}
          onAnimationIteration={respawnStream}
          style={{
            left: variant === 'tutorial' ? `${tutorialPositions[index]}%` : stream.left,
            opacity: stream.opacity,
            '--onboarding-stream-opacity': stream.opacity,
            animationDuration: stream.duration,
            animationDelay: stream.delay
          }}
        >
          {variant === 'tutorial' && wideTutorial
            ? [0, 1].map((copy) => (
              <span
                key={copy}
                className="onboarding-matrix-rain-copy"
                data-glitch-text={copy === 0 ? stream.text : undefined}
                data-original-text={copy === 0 ? stream.text : undefined}
                style={{ fontSize: `${[11, 15, 19][stream.depth]}px` }}
              >
                {stream.text}
              </span>
            ))
            : [0, 1].flatMap((copy) => stream.glyphs.slice(0, glyphCount).map((glyph, glyphIndex) => (
              <span key={`${copy}-${glyphIndex}`} style={{
                fontSize: `${glyph.size * glyphScale}px`,
                opacity: variant === 'tutorial' ? Math.max(glyph.opacity, 0.55) : glyph.opacity
              }}>
                {glyph.glitch ? (
                  <span
                    className={cn('sidebar-matrix-glyph-glitch', reducedMotion && 'sidebar-matrix-glyph-static')}
                    data-glitch-character={glyph.glitchCharacter}
                    data-original-character={glyph.character}
                    style={{
                      animationDelay: glyph.glitchDelay,
                      animationDuration: glyph.glitchDuration
                    }}
                  >
                    {glyph.character}
                  </span>
                ) : glyph.character}
              </span>
            )))}
        </span>
      ))}
    </div>
  );
}
