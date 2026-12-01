import { useId, useRef } from 'react';
import Button from '../../../../components/ui/Button.jsx';
import Icon from '../../../../components/ui/Icon.jsx';
import { ACCEPT_IMAGES, imageFileProblem } from '../catalogueLabels.js';

/**
 * "Choose image" button over a hidden file input. Checks type and size first and reports a
 * problem through `onProblem` instead of uploading. The input is labelled, so it is reachable
 * by screen readers and testable by label.
 */
export default function ImageFileButton({
  onFile,
  onProblem,
  label = 'Upload image',
  disabled,
  loading,
  variant = 'secondary',
  size = 'sm',
}) {
  const id = useId();
  const inputRef = useRef(null);
  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ACCEPT_IMAGES}
        className="sr-only"
        tabIndex={-1}
        aria-label={label}
        disabled={disabled || loading}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Reset so choosing the same file again still fires a change.
          event.target.value = '';
          if (!file) return;
          const problem = imageFileProblem(file);
          if (problem) onProblem?.(problem);
          else onFile(file);
        }}
      />
      <Button
        variant={variant}
        size={size}
        disabled={disabled}
        loading={loading}
        onClick={() => inputRef.current?.click()}
      >
        <Icon name="upload" className="size-4" />
        {loading ? 'Uploading…' : label}
      </Button>
    </>
  );
}
