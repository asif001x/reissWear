import { useState } from 'react';
import { useLocation } from 'react-router';

/**
 * Reads the one-time token from an email link (`/verify-email#token=…`). The token travels in
 * the URL fragment, which browsers never send to any server (not in requests, logs or Referer).
 * It is read once; the fragment is then removed from the address bar and history entry.
 */
export function useLinkToken() {
  const { hash } = useLocation();
  const [token] = useState(() => {
    const value = new URLSearchParams(hash.replace(/^#/, '')).get('token');
    if (value && typeof window !== 'undefined' && window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
    return value;
  });
  return token;
}
