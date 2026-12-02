import { memo } from 'react';

const straightTeeth = [
  { x: 23, top: 4, bottom: 5 }, { x: 34, top: 7, bottom: 3 },
  { x: 45, top: 3, bottom: 7 }, { x: 56, top: 8, bottom: 5 },
  { x: 67, top: 4, bottom: 8 }, { x: 78, top: 6, bottom: 4 },
  { x: 89, top: 3, bottom: 6 }, { x: 100, top: 7, bottom: 5 },
  { x: 111, top: 4, bottom: 8 }, { x: 122, top: 8, bottom: 3 },
  { x: 133, top: 5, bottom: 7 }, { x: 144, top: 3, bottom: 5 },
  { x: 155, top: 6, bottom: 7 }, { x: 166, top: 4, bottom: 6 },
  { x: 177, top: 7, bottom: 4 }, { x: 188, top: 5, bottom: 8 },
  { x: 199, top: 4, bottom: 6 }
];

const curveToothSegments = [
  { start: 0, end: 0.14, length: 4 }, { start: 0.17, end: 0.31, length: 6 },
  { start: 0.34, end: 0.48, length: 4 }, { start: 0.51, end: 0.65, length: 6 },
  { start: 0.68, end: 0.82, length: 4 }, { start: 0.85, end: 1, length: 5 }
];
const CHAIN_PATH = 'M21 8H205C219 8 233 16 233 28S219 48 205 48H21A10 20 0 0 1 21 8Z';
const VISIBLE_CHAIN_PATH = 'M21 8H205C219 8 233 16 233 28S219 48 205 48H21';
const CHAIN_DURATION = 3.6;
const MOVING_TOOTH_LENGTHS = [5, 7, 4, 8, 6, 5, 7, 4];

const curveToothPath = (start, end, length, side) => {
  const point = (t) => {
    const inverse = 1 - t;
    return {
      x: inverse ** 3 * 205 + 3 * inverse ** 2 * t * 219 + 3 * inverse * t ** 2 * 233 + t ** 3 * 233,
      y: inverse ** 3 * 8 + 3 * inverse ** 2 * t * 8 + 3 * inverse * t ** 2 * 16 + t ** 3 * 28
    };
  };
  const derivative = (t) => {
    const inverse = 1 - t;
    return {
      x: 3 * inverse ** 2 * 14 + 6 * inverse * t * 14,
      y: 6 * inverse * t * 8 + 3 * t ** 2 * 12
    };
  };
  const from = point(start);
  const to = point(end);
  const middle = point((start + end) / 2);
  const tangent = derivative((start + end) / 2);
  const magnitude = Math.hypot(tangent.x, tangent.y);
  const normal = side === 'top'
    ? { x: tangent.y / magnitude, y: -tangent.x / magnitude }
    : { x: tangent.y / magnitude, y: tangent.x / magnitude };
  const tip = {
    x: middle.x + normal.x * length,
    y: (side === 'top' ? middle.y : 56 - middle.y) + normal.y * length
  };
  return `M${from.x} ${side === 'top' ? from.y : 56 - from.y}L${tip.x} ${tip.y}L${to.x} ${side === 'top' ? to.y : 56 - to.y}`;
};

const curvedTeeth = curveToothSegments.map(({ start, end, length }) => ({
  top: curveToothPath(start, end, length, 'top'),
  bottom: curveToothPath(start, end, length, 'bottom')
}));

function ChainsawRouteIcon({ animate = false }) {
  return (
    <svg viewBox="0 0 200 56" preserveAspectRatio="none" className="h-full w-full overflow-visible">
      <path
        d={VISIBLE_CHAIN_PATH}
        fill="none"
        stroke="hsl(var(--primary) / 0.34)"
        strokeWidth="0.9"
      />
      {animate ? (
        Array.from({ length: 44 }, (_, tooth) => (
          <g key={tooth} fill="none" stroke="#c7b6ad" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" opacity="0.78">
            <path d={`M-4 0L0 -${MOVING_TOOTH_LENGTHS[tooth % MOVING_TOOTH_LENGTHS.length]}L4 0`} />
            <animateMotion
              path={CHAIN_PATH}
              rotate="auto"
              dur={`${CHAIN_DURATION}s`}
              begin={tooth === 0 ? '0s' : `-${(tooth * CHAIN_DURATION) / 44}s`}
              repeatCount="indefinite"
            />
          </g>
        ))
      ) : (
        <>
          {straightTeeth.map(({ x, top, bottom }, tooth) => (
            <g key={tooth} fill="none" stroke="#c7b6ad" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" opacity="0.72">
              <path d={`M${x} 8L${x + 3.2} ${8 - top}L${x + 8} 8`} />
              <path d={`M${x} 48L${x + 3.2} ${48 + bottom}L${x + 8} 48`} />
            </g>
          ))}
          {curvedTeeth.map(({ top, bottom }, tooth) => (
            <g key={`curve-${tooth}`} fill="none" stroke="#c7b6ad" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" opacity="0.72">
              <path d={top} />
              <path d={bottom} />
            </g>
          ))}
        </>
      )}
      <path
        d={VISIBLE_CHAIN_PATH}
        pathLength="480"
        fill="none"
        stroke="#e1d4ce"
        strokeWidth="1.4"
        strokeDasharray="2 12"
        opacity="0.38"
      >
        {animate && <animate attributeName="stroke-dashoffset" from="0" to="-480" dur={`${CHAIN_DURATION}s`} repeatCount="indefinite" />}
      </path>
      <g transform="translate(-28 0)">
        <g transform="translate(8 0)">
          <path d="M7 17C2 5 8 1 17 1H25C33 1 37 7 34 17" fill="none" stroke="#b9a9a0" strokeWidth="3.4" strokeLinecap="round" />
          <path d="M10 16C6 7 10 4 17 4H25C30 4 33 8 31 14" fill="none" stroke="hsl(var(--sidebar-background))" strokeWidth="1.5" strokeLinecap="round" />
        </g>
        <path d="M-10 20Q-10 11 -3 9L7 8Q13 3 22 7L33 10Q38 11 41 19L50 22V36L40 40Q39 51 30 52H1Q-9 51 -10 42Z" fill="hsl(var(--sidebar-background))" stroke="hsl(var(--primary) / 0.82)" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M33 5H47Q50 5 50 9V47Q50 51 47 51H33Z" fill="hsl(var(--sidebar-background))" stroke="#b9a9a0" strokeWidth="1.3" strokeLinejoin="round" />
        <circle cx="8" cy="29" r="9" fill="hsl(var(--sidebar-background))" stroke="#c7b6ad" strokeWidth="1.5" />
        <circle cx="8" cy="29" r="5.4" fill="none" stroke="hsl(var(--primary) / 0.74)" strokeWidth="1.2" />
        <path d="M5 21V19M8 20V18M11 21V19M5 37V39M8 38V40M11 37V39" stroke="#c7b6ad" strokeWidth="1.1" strokeLinecap="round" />
        <path d="M22 19H33M21 24H35M22 29H34" stroke="hsl(var(--primary) / 0.54)" strokeWidth="1.1" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export default memo(ChainsawRouteIcon);
