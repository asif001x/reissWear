import Alert from './Alert.jsx';
import Button from './Button.jsx';
import Dialog from './Dialog.jsx';

/**
 * Confirmation for sensitive actions. Focus starts on Cancel, so pressing Enter never confirms
 * by accident. `error` (a normalised API error) is shown inside the dialog, which stays open.
 */
export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  tone = 'danger',
  loading = false,
  error,
  children,
}) {
  return (
    <Dialog
      open={open}
      onClose={loading ? () => {} : onClose}
      title={title}
      description={description}
      role="alertdialog"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading} data-autofocus>
            Cancel
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        {children}
        {error && <Alert tone="error">{error.message}</Alert>}
      </div>
    </Dialog>
  );
}
