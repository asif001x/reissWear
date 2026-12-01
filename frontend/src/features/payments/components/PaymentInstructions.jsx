import { useState } from 'react';
import { formatMoney } from '../../../lib/formatMoney.js';
import { ACCOUNT_TYPE_LABELS } from '../../orders/orderLabels.js';

/**
 * How to pay with a manual method (Phase 8): the exact amount, the receiving account (with a
 * copy button) and the steps. Shown at checkout (before ordering) and on the order while it
 * still needs paying. All values come from the API; nothing is hard-coded here.
 * @param {{ method: object, amount: number, currency: string, afterOrder?: boolean }} props
 */
export default function PaymentInstructions({ method, amount, currency, afterOrder = false }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(method.accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const steps = [
    `Send exactly ${formatMoney(amount, currency)} to the ${method.displayName} number below.`,
    `Complete the payment in your ${method.displayName} app.`,
    method.requireTransactionId
      ? 'Note the transaction ID (TrxID) from the confirmation.'
      : 'Take a screenshot of the confirmation.',
    ...(method.requireSenderPhone ? ['Note the number you sent the money from.'] : []),
    ...(method.screenshotPolicy === 'required'
      ? ['Take a screenshot of the confirmation (required).']
      : []),
    afterOrder
      ? 'Submit the details below. Our team verifies them and confirms your payment.'
      : 'Place your order, then submit these details on the next page. Our team verifies them before your order ships.',
  ];

  return (
    <div
      className="space-y-4 border border-stone-200 bg-canvas p-5 text-sm"
      data-testid="payment-instructions"
    >
      <dl className="grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-stone-500">Amount to send</dt>
          <dd className="text-lg font-semibold text-stone-900">{formatMoney(amount, currency)}</dd>
        </div>
        <div>
          <dt className="text-stone-500">
            {method.displayName} number
            {method.accountType &&
              ` (${ACCOUNT_TYPE_LABELS[method.accountType] ?? method.accountType})`}
          </dt>
          <dd className="flex items-center gap-3">
            <span className="font-mono text-lg font-semibold tracking-wide text-stone-900">
              {method.accountNumber}
            </span>
            <button
              type="button"
              onClick={copy}
              className="border border-stone-300 px-2 py-1 text-xs font-medium hover:border-stone-900"
              aria-label={`Copy the ${method.displayName} number`}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </dd>
          {method.accountName && <dd className="text-stone-600">{method.accountName}</dd>}
        </div>
      </dl>
      {method.instructions && (
        <p className="whitespace-pre-line text-stone-700">{method.instructions}</p>
      )}
      <ol className="list-decimal space-y-1 pl-5 text-stone-700">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className="text-xs text-stone-500">
        Payments are checked by our team by hand. Your order is not paid until we confirm it.
      </p>
    </div>
  );
}
