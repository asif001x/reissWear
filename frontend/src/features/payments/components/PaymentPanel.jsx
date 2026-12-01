import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { PAYMENT_STATUSES } from '@shop/shared/constants/commerce';
import { paymentSubmissionBody } from '@shop/shared/schemas/payments';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import { config } from '../../../lib/config.js';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import {
  CUSTOMER_PAYMENT_BADGES,
  SUBMISSION_STATUS_LABELS,
  formatOrderDateTime,
} from '../../orders/orderLabels.js';
import { useSubmitPaymentMutation, useWithdrawPaymentMutation } from '../../orders/ordersApi.js';
import PaymentInstructions from './PaymentInstructions.jsx';
import ScreenshotPicker from './ScreenshotPicker.jsx';

const BADGE_TONES = {
  [PAYMENT_STATUSES.PAID]: 'success',
  [PAYMENT_STATUSES.REJECTED]: 'error',
  [PAYMENT_STATUSES.SUBMITTED]: 'info',
  [PAYMENT_STATUSES.UNDER_REVIEW]: 'info',
};

/** Client-side rules from the method's configuration; the API applies the same ones. */
const formSchema = (method) =>
  paymentSubmissionBody.superRefine((v, ctx) => {
    if (method.requireTransactionId && !v.transactionId) {
      ctx.addIssue({
        code: 'custom',
        path: ['transactionId'],
        message: 'Enter the transaction ID',
      });
    }
    if (method.requireSenderPhone && !v.senderPhone) {
      ctx.addIssue({
        code: 'custom',
        path: ['senderPhone'],
        message: 'Enter the number you sent the money from',
      });
    }
  });

function SubmissionForm({ orderNumber, method, guestKey }) {
  const [submitPayment, { isLoading, error }] = useSubmitPaymentMutation();
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState(null);
  const [done, setDone] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(formSchema(method), undefined, { raw: true }),
    defaultValues: { transactionId: '', senderPhone: '', reference: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFileError(null);
    if (method.screenshotPolicy === 'required' && !file) {
      setFileError('Attach a screenshot of the payment');
      return;
    }
    const result = await submitPayment({ orderNumber, ...values, file, guestKey });
    if (result.error) {
      if (result.error.details?.some((d) => d.path === 'file')) {
        setFileError(result.error.details.find((d) => d.path === 'file').message);
      }
      applyServerErrors(result.error, setError, ['transactionId', 'senderPhone', 'reference']);
    } else {
      setDone(true);
    }
  });

  if (done) return null;
  return (
    <form noValidate onSubmit={onSubmit} aria-label="Submit payment details" className="space-y-4">
      {error && !error.details?.length && <Alert tone="error">{error.message}</Alert>}
      <Input
        label={`Transaction ID (TrxID)${method.requireTransactionId ? '' : ' (optional)'}`}
        autoComplete="off"
        spellCheck={false}
        error={errors.transactionId?.message}
        {...register('transactionId')}
      />
      <Input
        label={`Sender phone number${method.requireSenderPhone ? '' : ' (optional)'}`}
        type="tel"
        autoComplete="tel"
        hint="The number you sent the money from."
        error={errors.senderPhone?.message}
        {...register('senderPhone')}
      />
      <Input
        label="Reference (optional)"
        hint="Anything that helps us find your payment."
        error={errors.reference?.message}
        {...register('reference')}
      />
      {method.screenshotPolicy !== 'none' && (
        <ScreenshotPicker
          label={`Payment screenshot${method.screenshotPolicy === 'required' ? '' : ' (optional)'}`}
          file={file}
          onChange={(next) => {
            setFile(next);
            setFileError(null);
          }}
          error={fileError}
          methodName={method.displayName}
        />
      )}
      <Button type="submit" variant="dark" loading={isLoading} className="rounded-none">
        Submit payment details
      </Button>
    </form>
  );
}

function SubmissionHistory({ orderNumber, submissions, guestKey }) {
  const [withdraw, { isLoading }] = useWithdrawPaymentMutation();
  if (!submissions.length) return null;
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-stone-900">Payment submissions</h3>
      <ul className="space-y-3">
        {submissions.map((s) => (
          <li key={s.id} className="border border-stone-200 p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">
                {SUBMISSION_STATUS_LABELS[s.status] ?? s.status} · {s.method.displayName}
              </span>
              <span className="text-stone-500">{formatOrderDateTime(s.submittedAt)}</span>
            </div>
            <dl className="mt-2 grid gap-x-6 gap-y-1 text-stone-700 sm:grid-cols-2">
              {s.transactionId && (
                <div>
                  <dt className="inline text-stone-500">Transaction ID: </dt>
                  <dd className="inline font-mono">{s.transactionId}</dd>
                </div>
              )}
              {s.senderPhone && (
                <div>
                  <dt className="inline text-stone-500">Sent from: </dt>
                  <dd className="inline">{s.senderPhone}</dd>
                </div>
              )}
              <div>
                <dt className="inline text-stone-500">Amount: </dt>
                <dd className="inline">{formatMoney(s.amount, s.currency)}</dd>
              </div>
              {/* A link cannot carry a guest order's key: guests see their screenshot noted only. */}
              {s.hasScreenshot && !guestKey && (
                <div>
                  <dt className="sr-only">Screenshot</dt>
                  <dd>
                    <a
                      className="underline underline-offset-4"
                      href={`${config.apiUrl}/orders/${orderNumber}/payments/${s.id}/screenshot`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View screenshot
                    </a>
                  </dd>
                </div>
              )}
            </dl>
            {s.status === 'rejected' && s.rejectionReason && (
              <p className="mt-2 text-red-800">Reason: {s.rejectionReason}</p>
            )}
            {s.status === 'submitted' && (
              <Button
                variant="secondary"
                size="sm"
                className="mt-3 rounded-none"
                loading={isLoading}
                onClick={() => withdraw({ orderNumber, submissionId: s.id, guestKey })}
              >
                Withdraw these details
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The payment part of a customer's order (confirmation page and order details). COD orders get
 * a one-line note; manual methods get the status banner, instructions, the submission form
 * when a submission is accepted, and the history with any rejection reason.
 * @param {{ order: object, guestKey?: string }} props an order from GET /orders/:orderNumber
 *   (with `payment`); `guestKey`: a guest order's private key (no account)
 */
export default function PaymentPanel({ order, guestKey = null }) {
  const payment = order.payment;
  if (!payment || order.paymentKind !== 'manual') return null;
  const status = order.paymentStatus;
  const latestRejected = payment.submissions.find((s) => s.status === 'rejected');

  return (
    <section aria-labelledby="manual-payment-title" className="space-y-5">
      <h2 id="manual-payment-title" className="font-display text-xl">
        Payment · {order.paymentMethodName}
      </h2>
      <Alert
        tone={BADGE_TONES[status] ?? 'warning'}
        title={CUSTOMER_PAYMENT_BADGES[status] ?? status}
      >
        {status === PAYMENT_STATUSES.UNPAID &&
          `Send ${formatMoney(payment.amountDue, payment.currency)} and submit the transaction details below.`}
        {[PAYMENT_STATUSES.SUBMITTED, PAYMENT_STATUSES.UNDER_REVIEW].includes(status) &&
          'We have your details and will confirm the payment soon. You do not need to do anything else.'}
        {status === PAYMENT_STATUSES.REJECTED &&
          `${latestRejected?.rejectionReason ? `${latestRejected.rejectionReason}. ` : ''}Check the details and submit them again below.`}
        {status === PAYMENT_STATUSES.PAID && 'Thank you. Your payment has been confirmed.'}
      </Alert>
      {payment.methodUnavailable && (
        <Alert tone="warning">
          This payment method is not available right now. Contact us to complete your payment.
        </Alert>
      )}
      {payment.canSubmit && payment.method && (
        <>
          <PaymentInstructions
            method={payment.method}
            amount={payment.amountDue}
            currency={payment.currency}
            afterOrder
          />
          <SubmissionForm
            orderNumber={order.orderNumber}
            method={payment.method}
            guestKey={guestKey}
          />
        </>
      )}
      <SubmissionHistory
        orderNumber={order.orderNumber}
        submissions={payment.submissions}
        guestKey={guestKey}
      />
    </section>
  );
}
