import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { adminLoginBody } from '@shop/shared/schemas/auth';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import PasswordInput from '../../../components/ui/PasswordInput.jsx';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useAdminLoginMutation } from '../../auth/authApi.js';
import { useSession } from '../../auth/useSession.js';
import { adminDestination } from '../adminDestination.js';
import AdminAuthCard from '../components/AdminAuthCard.jsx';

const MESSAGES = {
  [ERROR_CODES.INVALID_CREDENTIALS]: 'Incorrect email or password.',
  [ERROR_CODES.ACCOUNT_SUSPENDED]:
    'This staff account has been suspended. Contact a Super Admin if you think this is a mistake.',
  [ERROR_CODES.RATE_LIMITED]: 'Too many sign-in attempts. Wait a minute and try again.',
};

/**
 * Staff sign-in (POST /auth/admin/login). Uses the same httpOnly session cookies as the
 * storefront (ADR-013); the response user (with role and permissions) starts the session.
 */
export default function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, user } = useSession();
  const [adminLogin, { isLoading, error }] = useAdminLoginMutation();
  const destination = adminDestination(location.state?.from);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(adminLoginBody),
    defaultValues: { email: '', password: '' },
  });

  const isStaff = user?.accountType === ACCOUNT_TYPES.STAFF;
  if (isAuthenticated && isStaff && !isLoading) return <Navigate to={destination} replace />;

  const onSubmit = async (values) => {
    const result = await adminLogin(values);
    if (!result.error) {
      navigate(destination, { replace: true });
      return;
    }
    applyServerErrors(result.error, setError, ['email', 'password']);
  };

  const showError = error && error.code !== ERROR_CODES.VALIDATION_ERROR;

  return (
    <AdminAuthCard
      title="Staff sign in"
      description="Sign in with the staff account you were invited to."
      footer={
        <Link to="/" className="font-medium text-slate-700 hover:underline">
          Back to the store
        </Link>
      }
    >
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {location.state?.notice === 'invite-accepted' && !error && (
          <Alert tone="success" title="Your staff account is ready">
            Sign in with your email address and the password you just chose.
          </Alert>
        )}
        {isAuthenticated && !isStaff && (
          <Alert tone="info">
            You are signed in to a customer account. Signing in with a staff account signs you out
            of it.
          </Alert>
        )}
        {showError && <Alert tone="error">{MESSAGES[error.code] ?? error.message}</Alert>}
        <Input
          label="Email"
          type="email"
          autoComplete="username"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Button type="submit" size="lg" loading={isLoading} className="w-full">
          Sign in
        </Button>
        <p className="text-xs text-slate-500">
          Forgot your password? Ask a Super Admin to help you regain access.
        </p>
      </form>
    </AdminAuthCard>
  );
}
