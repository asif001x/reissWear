import { useId } from 'react';
import { cn } from '../../lib/cn.js';

/** Labelled input with an accessible error message. Works with react-hook-form's register(). */
export default function Input({ label, error, hint, id, className, ref, ...props }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;
  const message = error ?? hint;

  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={inputId} className="block text-sm font-medium text-stone-700">
          {label}
        </label>
      )}
      <input
        id={inputId}
        ref={ref}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        className={cn(
          'block h-11 w-full border border-stone-300 bg-white px-3 text-sm',
          'placeholder:text-stone-400 focus:border-stone-900 focus:ring-1 focus:ring-stone-900 focus:outline-none',
          'disabled:bg-stone-50 disabled:text-stone-500',
          error && 'border-red-600 focus:border-red-600 focus:ring-red-600',
          className,
        )}
        {...props}
      />
      {message && (
        <p id={messageId} className={cn('text-sm', error ? 'text-red-700' : 'text-stone-500')}>
          {message}
        </p>
      )}
    </div>
  );
}
