import { cn } from '../../lib/cn.js';
import Icon from './Icon.jsx';

const buttonClass =
  'flex h-full w-10 items-center justify-center text-stone-700 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-30';

/** − value + stepper. `label` names the control for screen readers. */
export default function QuantitySelector({
  value,
  onChange,
  min = 1,
  max,
  label = 'Quantity',
  size = 'md',
  disabled = false,
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'inline-flex items-center border border-stone-300',
        size === 'sm' ? 'h-9' : 'h-12',
      )}
    >
      <button
        type="button"
        className={buttonClass}
        onClick={() => onChange(value - 1)}
        disabled={disabled || value <= min}
        aria-label="Decrease quantity"
      >
        <Icon name="minus" className="size-4" />
      </button>
      <output aria-live="polite" className="w-8 text-center text-sm tabular-nums">
        {value}
      </output>
      <button
        type="button"
        className={buttonClass}
        onClick={() => onChange(value + 1)}
        disabled={disabled || (max !== undefined && value >= max)}
        aria-label="Increase quantity"
      >
        <Icon name="plus" className="size-4" />
      </button>
    </div>
  );
}
