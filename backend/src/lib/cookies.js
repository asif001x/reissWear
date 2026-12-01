/**
 * Reads one cookie from the Cookie header. Our cookie values are base64url/JWT strings,
 * so no general-purpose parser (and no extra dependency) is needed.
 * @returns {string | undefined}
 */
export function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1 || part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return value ? decodeURIComponent(value) : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
