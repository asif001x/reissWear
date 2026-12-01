import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../../components/ui/Icon.jsx';
import { cn } from '../../lib/cn.js';
import { NoticesContext } from './useNotify.js';

const TONES = {
  success: 'border-green-200 bg-green-50 text-green-900',
  error: 'border-red-200 bg-red-50 text-red-900',
  info: 'border-slate-200 bg-white text-slate-900',
};

/**
 * Short-lived feedback after an action ("Invitation sent"). Announced politely to screen
 * readers; each notice can be dismissed and disappears after a few seconds.
 */
export function NoticesProvider({ children, timeoutMs = 6000 }) {
  const [notices, setNotices] = useState([]);
  const nextId = useRef(0);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    setNotices((list) => list.filter((n) => n.id !== id));
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  const notify = useCallback(
    ({ tone = 'success', message }) => {
      nextId.current += 1;
      const id = nextId.current;
      setNotices((list) => [...list.slice(-2), { id, tone, message }]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), timeoutMs),
      );
    },
    [dismiss, timeoutMs],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  return (
    <NoticesContext value={notify}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:right-6 sm:left-auto sm:items-end"
      >
        {notices.map((notice) => (
          <div
            key={notice.id}
            className={cn(
              'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg',
              TONES[notice.tone],
            )}
          >
            <p className="flex-1">{notice.message}</p>
            <button
              type="button"
              onClick={() => dismiss(notice.id)}
              className="-m-1 rounded p-1 opacity-70 hover:opacity-100"
            >
              <Icon name="close" label="Dismiss" className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </NoticesContext>
  );
}
