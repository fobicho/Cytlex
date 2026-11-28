import { useMemo } from 'react';

export default function SubrouteTabLabel({ children, active, premium = false, reduceMotion = false }) {
  const particles = useMemo(() => premium ? Array.from({ length: 8 }, (_, index) => {
    const angle = Math.random() * Math.PI * 2;
    const duration = 1.8 + Math.random() * 1.8;
    const distance = 12 + Math.random() * 13;
    return {
      id: index,
      left: `${50 + Math.cos(angle) * 58}%`,
      top: `${50 + Math.sin(angle) * 82}%`,
      dx: `${-Math.sin(angle) * distance}px`,
      dy: `${Math.cos(angle) * distance * 0.45}px`,
      size: `${1.5 + Math.random() * 1.5}px`,
      duration: `${duration}s`,
      delay: `${-Math.random() * duration}s`,
      pale: Math.random() > 0.5,
    };
  }) : [], [premium]);
  return (
    <span className="subroute-tab-label grid whitespace-nowrap">
      <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-bold">
        {children}
      </span>
      <span
        className={`${active
          ? 'col-start-1 row-start-1 font-bold text-primary'
          : 'col-start-1 row-start-1 font-medium text-muted-foreground group-hover:text-foreground'}${premium ? ' subroute-tab-label__premium' : ''}`}
      >
        {premium ? (
          <span className="subroute-tab-label__premium-title">
            {children}
            {!reduceMotion && (
              <span aria-hidden="true" className="subroute-tab-label__effects">
                {particles.map((particle) => (
                  <span
                    key={particle.id}
                    className={`subroute-tab-label__particle${particle.pale ? ' is-pale' : ''}`}
                    style={{
                      left: particle.left,
                      top: particle.top,
                      width: particle.size,
                      height: particle.size,
                      '--particle-dx': particle.dx,
                      '--particle-dy': particle.dy,
                      animationDuration: particle.duration,
                      animationDelay: particle.delay,
                    }}
                  />
                ))}
              </span>
            )}
          </span>
        ) : children}
      </span>
    </span>
  );
}
