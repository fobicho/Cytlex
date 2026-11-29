const PREMIUM_PARTICLES = [
  { left: '-4%', top: '66%', dx: '12px', dy: '-8px', delay: '0s', duration: '3.8s' },
  { left: '24%', top: '-18%', dx: '10px', dy: '10px', delay: '-1.1s', duration: '4.2s' },
  { left: '77%', top: '-14%', dx: '-10px', dy: '11px', delay: '-2.4s', duration: '4s' },
  { left: '104%', top: '61%', dx: '-12px', dy: '-7px', delay: '-0.6s', duration: '4.4s' },
];

export default function SubrouteTabLabel({ children, active, premium = false }) {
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
            <span aria-hidden="true" className="subroute-tab-label__effects">
              {PREMIUM_PARTICLES.map((particle, index) => (
                <span
                  key={index}
                  className="subroute-tab-label__particle"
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
          </span>
        ) : children}
      </span>
    </span>
  );
}
