const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const dateTimeSeconds = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'medium',
});

/** Locale date and time, or null for empty or invalid values. */
function formatDateTime(value, { seconds = false } = {}) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return (seconds ? dateTimeSeconds : dateTime).format(date);
}

/** `<time>` element with a machine-readable value. */
export function Time({ value, seconds }) {
  const text = formatDateTime(value, { seconds });
  return text ? <time dateTime={new Date(value).toISOString()}>{text}</time> : null;
}
