import { motion, useReducedMotion } from 'framer-motion';

export function ReaderLoadingAnimation() {
  const reduceMotion = useReducedMotion();

  return (
    <div className="flex h-11 items-center justify-center gap-1.5" aria-hidden="true">
      {[0, 1, 2].map((dot) => (
        <motion.span
          key={dot}
          className="h-2 w-2 rounded-full bg-primary"
          animate={reduceMotion ? undefined : { opacity: [0.35, 1, 0.35], scale: [0.85, 1.15, 0.85] }}
          transition={reduceMotion ? undefined : { duration: 0.9, delay: dot * 0.15, repeat: Infinity, ease: 'easeInOut' }}
        />
      ))}
    </div>
  );
}
