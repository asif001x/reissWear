import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';

/**
 * Where the header's person icon leads: sign-in for visitors, the account area for customers
 * and the admin for staff (staff accounts have no customer account area).
 */
export function accountLink(isAuthenticated, user, { long = false } = {}) {
  if (!isAuthenticated) {
    return { to: '/login', label: long ? 'Sign in or create an account' : 'Sign in' };
  }
  if (user?.accountType === ACCOUNT_TYPES.STAFF) {
    return { to: '/admin', label: 'Admin dashboard' };
  }
  return { to: '/account', label: 'Your account' };
}
