import { cn } from '../../lib/cn.js';

const TONES = {
  neutral: 'bg-white/90 text-stone-800 ring-1 ring-stone-200',
  sale: 'bg-clay-600 text-white',
  muted: 'bg-stone-900/80 text-white',
};

export default function Badge({ tone = 'neutral', className, children }) {
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 text-[11px] font-semibold tracking-wider uppercase',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
