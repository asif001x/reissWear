import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { inventoryAdjustBody } from '@shop/shared/schemas/catalogue';
import Alert from '../../../../components/ui/Alert.jsx';
import Button from '../../../../components/ui/Button.jsx';
import Dialog from '../../../../components/ui/Dialog.jsx';
import Input from '../../../../components/ui/Input.jsx';
import Select from '../../../../components/ui/Select.jsx';
import Textarea from '../../../../components/ui/Textarea.jsx';
import { applyServerErrors } from '../../../../lib/formErrors.js';
import { useAdjustStockMutation } from '../../api/inventoryApi.js';
import { useNotify } from '../../useNotify.js';
import { INVENTORY_REASON_LABELS } from '../catalogueLabels.js';
import { apiResolver } from '../forms.js';

/** What the staff member wants to do, and the reasons that fit it. */
const ACTIONS = {
  add: { label: 'Add stock', reasons: ['restock', 'return', 'correction'] },
  remove: { label: 'Remove stock', reasons: ['damaged', 'lost', 'correction'] },
  set: { label: 'Set to a counted quantity', reasons: ['correction'] },
};

const toBody = (target) => (values) => {
  const quantity = values.quantity === '' ? Number.NaN : Number(values.quantity);
  const body = {
    productId: target.productId,
    variantId: target.variantId,
    reason: values.reason,
    ...(values.note?.trim() ? { note: values.note.trim() } : {}),
  };
  if (values.action === 'set') body.setTo = quantity;
  else body.delta = values.action === 'remove' ? -quantity : quantity;
  return body;
};

/**
 * Records a stock change for one variant (POST /admin/inventory/adjust). Stock is never typed
 * over: the change and its reason become a movement in the stock history. The same request
 * sent twice (a retry after a timeout) reuses its Idempotency-Key, so it is applied once.
 * `target`: { productId, variantId, sku, label, stock }.
 */
export default function InventoryAdjustmentDialog({ target, onClose }) {
  const formId = useId();
  const notify = useNotify();
  const [adjustStock, { isLoading }] = useAdjustStockMutation();
  const [formError, setFormError] = useState(null);
  // The last request sent and its key: an identical retry reuses the key.
  const [attempt, setAttempt] = useState(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: apiResolver(inventoryAdjustBody, toBody(target)),
    defaultValues: { action: 'add', quantity: '', reason: 'restock', note: '' },
  });
  const [action, quantity] = useWatch({ control, name: ['action', 'quantity'] });
  const amount = Number.parseInt(quantity, 10);
  const after = Number.isInteger(amount)
    ? action === 'set'
      ? amount
      : target.stock + (action === 'remove' ? -amount : amount)
    : null;

  const onSubmit = async (body) => {
    setFormError(null);
    const payload = JSON.stringify(body);
    const key = attempt?.payload === payload ? attempt.key : crypto.randomUUID();
    setAttempt({ key, payload });
    const result = await adjustStock({ idempotencyKey: key, ...body });
    if (!result.error) {
      const { variant, replayed } = result.data;
      notify({
        message: replayed
          ? `This adjustment was already applied. ${target.sku} has ${variant.stock} in stock.`
          : `Stock for ${target.sku} is now ${variant.stock}.`,
      });
      onClose();
      return;
    }
    const mapped = applyServerErrors(result.error, setError, ['quantity', 'reason', 'note'], {
      delta: 'quantity',
      setTo: 'quantity',
    });
    if (!mapped) setFormError(result.error);
  };

  return (
    <Dialog
      open
      onClose={isLoading ? () => {} : onClose}
      title={`Adjust stock: ${target.sku}`}
      description={target.label}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isLoading}>
            Save adjustment
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {formError && <Alert tone="error">{formError.message}</Alert>}
        <p className="text-sm text-slate-700">
          In stock now: <strong className="tabular-nums">{target.stock}</strong>
          {after !== null && (
            <>
              {' '}
              → after this change: <strong className="tabular-nums">{after}</strong>
            </>
          )}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Change"
            {...register('action', {
              onChange: (event) => setValue('reason', ACTIONS[event.target.value].reasons[0]),
            })}
          >
            {Object.entries(ACTIONS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Input
            label={action === 'set' ? 'Counted quantity' : 'Quantity'}
            type="number"
            inputMode="numeric"
            min={action === 'set' ? 0 : 1}
            step={1}
            error={errors.quantity?.message ?? errors.delta?.message ?? errors.setTo?.message}
            {...register('quantity')}
          />
          <Select label="Reason" error={errors.reason?.message} {...register('reason')}>
            {ACTIONS[action].reasons.map((reason) => (
              <option key={reason} value={reason}>
                {INVENTORY_REASON_LABELS[reason]}
              </option>
            ))}
          </Select>
        </div>
        <Textarea
          label="Note"
          rows={2}
          maxLength={300}
          hint="Optional, e.g. a delivery note number. Kept in the stock history."
          error={errors.note?.message}
          {...register('note')}
        />
      </form>
    </Dialog>
  );
}
