/** Only admin pages (never the sign-in page itself) are valid destinations after sign-in. */
export function adminDestination(from) {
  return typeof from === 'string' &&
    /^\/admin(\/|$|\?)/.test(from) &&
    !from.startsWith('/admin/login') &&
    !from.startsWith('/admin/accept-invite')
    ? from
    : '/admin';
}
