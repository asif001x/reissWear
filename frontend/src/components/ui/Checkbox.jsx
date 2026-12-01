import { useId } from 'react';

/** Checkbox with a label (children) and an accessible error message. register()-compatible. */
export default function Checkbox({ error, id, children, ref, ...props }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-3">
        <input
          id={inputId}
          ref={ref}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? messageId : undefined}
          className="mt-0.5 size-4 shrink-0 accent-stone-900"
          {...props}
        />
        <label htmlFor={inputId} className="text-sm leading-snug text-stone-700">
          {children}
        </label>
      </div>
      {error && (
        <p id={messageId} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
