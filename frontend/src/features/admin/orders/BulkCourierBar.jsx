import { useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import ConfirmDialog from '../../../components/ui/ConfirmDialog.jsx';
import Dialog from '../../../components/ui/Dialog.jsx';
import { useBulkSendToSteadfastMutation } from '../api/ordersApi.js';
import { Pill } from '../components/AdminStatusBadge.jsx';

const OUTCOMES = {
  submitted: { label: 'Sent', tone: 'green' },
  failed: { label: 'Refused', tone: 'red' },
  uncertain: { label: 'No clear answer', tone: 'amber' },
  skipped: { label: 'Skipped', tone: 'slate' },
};

/** Per-order results of a bulk send: what was sent, refused, unclear or skipped, and why. */
function BulkResults({ result, onClose }) {
  const { summary, results } = result;
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="Steadfast bulk send"
      description={`${summary.submitted} sent, ${summary.failed} refused, ${summary.uncertain} without a clear answer, ${summary.skipped} skipped.`}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {summary.uncertain > 0 && (
        <Alert tone="warning" className="mb-3">
          Orders without a clear answer may already be at Steadfast. Open each one and use “Check
          with Steadfast” before sending it again.
        </Alert>
      )}
      <ul
        aria-label="Results"
        className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-sm"
      >
        {results.map((r) => (
          <li key={r.orderId} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2">
            <Pill tone={OUTCOMES[r.outcome].tone}>{OUTCOMES[r.outcome].label}</Pill>
            {r.orderNumber ? (
              <Link
                to={`/admin/orders/${r.orderId}`}
                className="font-medium text-slate-900 hover:underline"
              >
                {r.orderNumber}
              </Link>
            ) : (
              <span className="text-slate-500">Unknown order</span>
            )}
            {r.trackingCode && <span className="text-slate-600">Tracking {r.trackingCode}</span>}
            {r.reason && <p className="w-full text-slate-600">{r.reason}</p>}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** Selected orders → Steadfast. The API checks and sends each order on its own. */
export default function BulkCourierBar({ selected, onClear }) {
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState(null);
  const [sendBulk, state] = useBulkSendToSteadfastMutation();
  if (!selected.length && !result) return null;

  const run = async () => {
    const response = await sendBulk(selected);
    if (!response.error) {
      setConfirming(false);
      setResult(response.data);
      onClear();
    }
  };

  return (
    <>
      {selected.length > 0 && (
        <div
          role="region"
          aria-label="Bulk actions"
          className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-brand-50 px-4 py-2.5 text-sm"
        >
          <span className="font-medium text-slate-900">{selected.length} selected</span>
          <Button size="sm" onClick={() => setConfirming(true)}>
            Send to Steadfast
          </Button>
          <Button size="sm" variant="ghost" onClick={onClear}>
            Clear selection
          </Button>
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          open
          onClose={() => {
            setConfirming(false);
            state.reset();
          }}
          onConfirm={run}
          tone="primary"
          title={`Send ${selected.length} order(s) to Steadfast?`}
          description="Each order is checked again. Orders that cannot be sent are skipped with the reason; the others become Shipped. You see the result for every order."
          confirmLabel="Send to Steadfast"
          loading={state.isLoading}
          error={state.error}
        />
      )}
      {result && <BulkResults result={result} onClose={() => setResult(null)} />}
    </>
  );
}
