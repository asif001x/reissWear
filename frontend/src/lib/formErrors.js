/**
 * Shows API validation errors next to their fields (CONVENTIONS.md §4 Forms).
 * API detail paths look like "body.email"; only fields the form knows about are mapped.
 * @param {{ details?: Array<{ path: string, message: string }> } | undefined} error normalised API error
 * @param {(name: string, error: { type: string, message: string }) => void} setError react-hook-form setError
 * @param {string[]} fields form field names
 * @param {Record<string, string>} [aliases] API field name → form field name, where they differ
 * @returns {boolean} whether any field error was set
 */
export function applyServerErrors(error, setError, fields, aliases = {}) {
  let applied = false;
  for (const detail of Array.isArray(error?.details) ? error.details : []) {
    const apiField = String(detail.path ?? '').replace(/^body\./, '');
    const field = aliases[apiField] ?? apiField;
    if (fields.includes(field)) {
      setError(field, { type: 'server', message: detail.message });
      applied = true;
    }
  }
  return applied;
}

/** Only internal paths are allowed as post-login destinations (no open redirects). */
export function safeRedirect(path, fallback = '/account') {
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')
    ? path
    : fallback;
}
