import { useEffect, useId, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router';
import Icon from '../../../components/ui/Icon.jsx';
import { useLogoutMutation } from '../../auth/authApi.js';
import { selectCurrentUser } from '../../auth/authSlice.js';
import { RoleBadge } from './AdminStatusBadge.jsx';

const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || '?';

/**
 * Signed-in staff member, role and sign-out. A disclosure menu: the button toggles it, Escape
 * and clicks outside close it, and focus returns to the button.
 */
export default function ProfileMenu() {
  const user = useSelector(selectCurrentUser);
  const navigate = useNavigate();
  const [logout, { isLoading }] = useLogoutMutation();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef(null);
  const buttonRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  const signOut = async () => {
    await logout();
    navigate('/admin/login', { replace: true });
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-md p-1 text-left hover:bg-slate-100"
      >
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white"
        >
          {initials(user.name)}
        </span>
        <span className="hidden min-w-0 sm:block">
          <span className="block max-w-40 truncate text-sm font-medium text-slate-900">
            {user.name}
          </span>
          <span className="block max-w-40 truncate text-xs text-slate-500">
            {user.roleName ?? 'No role'}
          </span>
        </span>
        <span className="sr-only sm:hidden">Account menu for {user.name}</span>
        <Icon name="chevronDown" className="hidden size-4 text-slate-500 sm:block" />
      </button>
      {open && (
        <div
          id={menuId}
          className="absolute right-0 z-40 mt-2 w-72 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
        >
          <div className="space-y-1 border-b border-slate-100 px-3 pt-2 pb-3">
            <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
            <RoleBadge name={user.roleName} slug={user.role} />
          </div>
          <button
            type="button"
            onClick={signOut}
            disabled={isLoading}
            className="mt-1 flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            <Icon name="logout" className="size-4" />
            {isLoading ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}
