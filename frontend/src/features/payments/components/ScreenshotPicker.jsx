import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Icon from '../../../components/ui/Icon.jsx';
import { cn } from '../../../lib/cn.js';

const SCREENSHOT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

const sizeLabel = (bytes) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.ceil(bytes / 1024)} KB`;

/** A local preview URL for the chosen image (none where the browser cannot make one). */
function usePreview(file) {
  const url = useMemo(
    () => (file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null),
    [file],
  );
  // Released when the file changes or the form goes away.
  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  return url;
}

/**
 * Payment screenshot: a clear drop area ("Choose a screenshot" or drag it here), then a preview
 * with the file name and size and buttons to change or remove it. The native file input stays
 * in the page (visually hidden), so the label, keyboard and screen readers work as usual. Only
 * the type is checked here; the API checks the size and the actual image.
 */
export default function ScreenshotPicker({
  label,
  file,
  onChange,
  error,
  methodName,
  required = false,
}) {
  const id = useId();
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [typeError, setTypeError] = useState(null);
  const preview = usePreview(file);
  const message = typeError ?? error;
  const messageId = `${id}-message`;

  const pick = (next) => {
    if (next && !SCREENSHOT_TYPES.includes(next.type)) {
      setTypeError('Choose a JPEG, PNG, WebP or AVIF image');
      return;
    }
    setTypeError(null);
    onChange(next ?? null);
  };
  const clear = () => {
    pick(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-stone-700">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={SCREENSHOT_TYPES.join(',')}
        required={required}
        aria-invalid={message ? true : undefined}
        aria-describedby={messageId}
        onChange={(event) => pick(event.target.files?.[0] ?? null)}
        className="peer sr-only"
      />

      {file ? (
        <div className="flex items-center gap-4 border border-stone-300 bg-white p-3">
          <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden bg-stone-100">
            {preview ? (
              <img src={preview} alt="" className="size-full object-cover" />
            ) : (
              <Icon name="image" className="size-6 text-stone-400" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-medium text-stone-900">
              <Icon name="check" className="size-4 shrink-0 text-brand-600" />
              <span className="truncate">{file.name}</span>
            </p>
            <p className="text-xs text-stone-500">{sizeLabel(file.size)} · ready to send</p>
          </div>
          <div className="flex shrink-0 flex-col gap-1 sm:flex-row sm:gap-3">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="text-sm font-medium text-stone-900 underline underline-offset-4 hover:text-brand-700"
            >
              Change
            </button>
            <button
              type="button"
              onClick={clear}
              className="text-sm font-medium text-red-700 underline underline-offset-4 hover:text-red-800"
            >
              Remove
            </button>
          </div>
        </div>
      ) : (
        // Mouse and touch: the whole area opens the file picker. Keyboard: the (hidden) input
        // itself takes focus, and the area shows the focus ring.
        <div
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            pick(event.dataTransfer.files?.[0] ?? null);
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center gap-3 border-2 border-dashed px-4 py-8 text-center transition-colors hover:border-stone-500',
            'peer-focus-visible:border-brand-600 peer-focus-visible:bg-brand-50',
            dragging ? 'border-brand-600 bg-brand-50' : 'border-stone-300 bg-stone-50',
            message && 'border-red-400',
          )}
        >
          <span className="flex size-12 items-center justify-center rounded-full bg-white text-brand-600 shadow-sm">
            <Icon name="upload" className="size-6" />
          </span>
          <div className="space-y-1">
            <p className="text-sm text-stone-700">
              <span className="font-semibold text-stone-900 underline underline-offset-4">
                Choose a screenshot
              </span>{' '}
              or drag it here
            </p>
            <p className="text-xs text-stone-500">
              The confirmation screen{methodName ? ` from your ${methodName} app` : ''}, showing the
              amount and transaction ID.
            </p>
          </div>
        </div>
      )}

      <p id={messageId} className={message ? 'text-sm text-red-700' : 'text-xs text-stone-500'}>
        {message ?? 'JPEG, PNG, WebP or AVIF. Only our payment team can see it.'}
      </p>
    </div>
  );
}
