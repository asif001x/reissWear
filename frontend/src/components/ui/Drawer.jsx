import { useId } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocus } from '../../hooks/useModalFocus.js';
import { cn } from '../../lib/cn.js';
import Icon from './Icon.jsx';

/**
 * Modal side panel (mobile menu, filters, bag). Rendered in a portal so sticky/blurred
 * ancestors cannot clip it. Escape and the backdrop close it; focus moves inside, is kept
 * inside while open, and returns to the trigger on close. The page behind does not scroll.
 */
export default function Drawer({ open, onClose, title, side = 'right', footer, children }) {
  const titleId = useId();
  const panelRef = useModalFocus(open, onClose);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div
        className="absolute inset-0 bg-stone-900/40 transition-opacity starting:opacity-0"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'absolute inset-y-0 flex w-full max-w-sm flex-col bg-white shadow-xl transition-transform duration-300',
          side === 'right'
            ? 'right-0 starting:translate-x-full'
            : 'left-0 starting:-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-stone-200 px-5">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 rounded-sm p-2 text-stone-500 hover:text-stone-900"
          >
            <Icon name="close" label="Close" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="border-t border-stone-200 px-5 py-5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
