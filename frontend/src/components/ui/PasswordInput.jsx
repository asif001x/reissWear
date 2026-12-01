import { useId, useState } from 'react';
import { cn } from '../../lib/cn.js';

/**
 * Labelled password field with a show/hide toggle. Works with react-hook-form's register()
 * (the ref is forwarded as a prop in React 19).
 */
export default function PasswordInput({ label, error, hint, id, className, ref, ...props }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;
  const message = error ?? hint;
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className="block text-sm font-medium text-stone-700">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          ref={ref}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? messageId : undefined}
          className={cn(
            'block h-11 w-full border border-stone-300 bg-white pr-16 pl-3 text-sm',
            'focus:border-stone-900 focus:ring-1 focus:ring-stone-900 focus:outline-none',
            error && 'border-red-600 focus:border-red-600 focus:ring-red-600',
            className,
          )}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-controls={inputId}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-stone-600 hover:text-stone-900"
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      {message && (
        <p id={messageId} className={cn('text-sm', error ? 'text-red-700' : 'text-stone-500')}>
          {message}
        </p>
      )}
    </div>
  );
}
