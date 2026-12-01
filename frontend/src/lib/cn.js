import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Conditional class names with Tailwind conflict resolution (later classes win). */
export const cn = (...inputs) => twMerge(clsx(inputs));
