/**
 * Dashboard surfaces: white cards lifted off the tinted page by a soft, layered shadow (a hint
 * of depth without borders). Shared so every widget sits at the same height.
 */
export const CARD_SURFACE =
  'rounded-2xl bg-white ring-1 ring-slate-900/[0.04] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-14px_rgba(15,23,42,0.20)]';

/** Link cards rise slightly on hover. */
export const CARD_LIFT =
  'transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_2px_4px_rgba(15,23,42,0.05),0_20px_40px_-16px_rgba(15,23,42,0.28)] motion-reduce:transition-none motion-reduce:hover:translate-y-0';

/** Raised icon badges: a gradient disc with a soft coloured glow. */
export const ICON_TONES = {
  violet: 'bg-linear-to-br from-violet-400 to-indigo-600 shadow-indigo-500/30 ring-violet-50',
  sky: 'bg-linear-to-br from-sky-400 to-blue-600 shadow-blue-500/30 ring-sky-50',
  amber: 'bg-linear-to-br from-amber-300 to-orange-500 shadow-orange-500/30 ring-amber-50',
  emerald: 'bg-linear-to-br from-emerald-400 to-teal-600 shadow-teal-500/30 ring-emerald-50',
};

/** Sparkline stroke per tone. */
export const LINE_COLORS = {
  violet: '#6d5dfc',
  sky: '#2563eb',
  amber: '#f97316',
  emerald: '#0d9488',
};
