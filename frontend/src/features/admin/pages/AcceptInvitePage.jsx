import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { acceptInviteBody } from '@shop/shared/schemas/auth';
import { linkToken } from '@shop/shared/schemas/common';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import PasswordInput from '../../../components/ui/PasswordInput.jsx';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useAcceptInviteMutation } from '../../auth/authApi.js';
import { useLinkToken } from '../../auth/linkToken.js';
import AdminAuthCard from '../components/AdminAuthCard.jsx';

// What each link error means here. The token itself is never shown or logged.
const LINK_ERRORS = {
  [ERROR_CODES.LINK_INVALID]: {
    title: 'This invitation link is not valid',
    text: 'The link may be incomplete, or the invitation was cancelled or replaced by a newer one. Ask the person who invited you to send it again.',
  },
  [ERROR_CODES.LINK_EXPIRED]: {
    title: 'This invitation has expired',
    text: 'Invitations are valid for 72 hours. Ask the person who invited you to send a new one.',
  },
  [ERROR_CODES.LINK_USED]: {
    title: 'This invitation was already used',
    text: 'Your staff account is already set up. Sign in with the password you chose.',
  },
};

const signInLink = (
  <Link
    to="/admin/login"
    className="inline-flex h-10 w-full items-center justify-center rounded-md bg-brand-600 text-sm font-medium text-white hover:bg-brand-700"
  >
    Go to staff sign in
  </Link>
);

/**
 * /admin/accept-invite#token=… (the link in the invitation email). The token is read from the
 * URL fragment once and removed from the address bar (useLinkToken), so it never reaches a
 * server log or a Referer header. Success does not sign in: the new staff member signs in next.
 */
export default function AcceptInvitePage() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const [acceptInvite, { isLoading, error }] = useAcceptInviteMutation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(acceptInviteBody),
    defaultValues: { token: token ?? '', password: '', confirmPassword: '' },
  });

  if (!linkToken.safeParse(token).success) {
    return (
      <AdminAuthCard
        title={LINK_ERRORS[ERROR_CODES.LINK_INVALID].title}
        description="Open the link from your invitation email again. If it still does not work, ask for a new invitation."
      >
        {signInLink}
      </AdminAuthCard>
    );
  }

  const linkError = error && LINK_ERRORS[error.code];
  if (linkError) {
    return (
      <AdminAuthCard title={linkError.title} description={linkError.text}>
        {signInLink}
      </AdminAuthCard>
    );
  }

  const onSubmit = async (values) => {
    const result = await acceptInvite(values);
    if (!result.error) {
      navigate('/admin/login', { replace: true, state: { notice: 'invite-accepted' } });
      return;
    }
    applyServerErrors(result.error, setError, ['password', 'confirmPassword']);
  };

  const showError = error && error.code !== ERROR_CODES.VALIDATION_ERROR;

  return (
    <AdminAuthCard
      title="Set up your staff account"
      description="You have been invited to the store admin. Choose a password to activate your account."
    >
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {showError && (
          <Alert tone="error">
            {error.code === ERROR_CODES.RATE_LIMITED
              ? 'Too many attempts. Wait a minute and try again.'
              : error.message}
          </Alert>
        )}
        <PasswordInput
          label="Password"
          autoComplete="new-password"
          hint="At least 8 characters. Avoid common passwords."
          error={errors.password?.message}
          {...register('password')}
        />
        <PasswordInput
          label="Confirm password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        <Button type="submit" size="lg" loading={isLoading} className="w-full">
          Activate account
        </Button>
      </form>
    </AdminAuthCard>
  );
}
