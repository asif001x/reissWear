import { useId } from 'react';
import { cn } from '../../lib/cn.js';

/** Labelled native select with an accessible hint/error. register()-compatible. */
export default function Select({ label, error, hint, id, className, children, ref, ...props }) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const messageId = `${selectId}-message`;
  const message = error ?? hint;
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={selectId} className="block text-sm font-medium text-slate-700">
          {label}
        </label>
      )}
      <select
        id={selectId}
        ref={ref}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        className={cn(
          'block h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm',
          'focus:border-brand-600 focus:ring-1 focus:ring-brand-600 focus:outline-none',
          'disabled:bg-slate-50 disabled:text-slate-500',
          error && 'border-red-600 focus:border-red-600 focus:ring-red-600',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {message && (
        <p id={messageId} className={cn('text-sm', error ? 'text-red-700' : 'text-slate-500')}>
          {message}
        </p>
      )}
    </div>
  );
}
