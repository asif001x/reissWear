import { cn } from '../../lib/cn.js';

/** Placeholder block for loading layouts. Purely visual: pair it with an accessible status. */
export default function Skeleton({ className }) {
  return <div aria-hidden="true" className={cn('animate-pulse bg-stone-200/70', className)} />;
}
