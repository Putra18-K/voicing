export const MOTION = {
  // Emil Kowalski calibrated curves (strong ease-out + iOS drawer curve)
  ease: [0.23, 1, 0.32, 1] as const,
  easeInOut: [0.77, 0, 0.175, 1] as const,
  easeDrawer: [0.32, 0.72, 0, 1] as const,
  springPop: { type: 'spring' as const, stiffness: 440, damping: 28, mass: 0.8 },
  durations: {
    instant: 0.12,
    quick: 0.14,
    standard: 0.2,
    drawer: 0.26,
    calm: 0.28,
    slow: 0.36,
  },
};

export const backdropFade = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.16, ease: MOTION.ease } },
  exit: { opacity: 0, transition: { duration: 0.12, ease: MOTION.ease } },
};

export const modalSurface = {
  initial: { opacity: 0, scale: 0.96, y: 10 },
  animate: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.22, ease: MOTION.ease } },
  exit: { opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.14, ease: MOTION.ease } },
};

export const sheetSurface = {
  initial: { opacity: 0, y: 18 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.24, ease: MOTION.easeDrawer } },
  exit: { opacity: 0, y: 12, transition: { duration: 0.15, ease: MOTION.ease } },
};

export const riseItem = {
  initial: { opacity: 0, y: 5 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.2, ease: MOTION.ease } },
  exit: { opacity: 0, y: -3, transition: { duration: 0.12, ease: MOTION.ease } },
};

export const staggerContainer = {
  animate: {
    transition: {
      staggerChildren: 0.035,
    },
  },
};
