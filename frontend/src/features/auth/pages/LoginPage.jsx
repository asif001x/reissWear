import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { loginBody } from '@shop/shared/schemas/auth';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Input from '../../../components/ui/Input.jsx';
import PasswordInput from '../../../components/ui/PasswordInput.jsx';
import { applyServerErrors, safeRedirect } from '../../../lib/formErrors.js';
import { useLoginMutation, useResendVerificationMutation } from '../authApi.js';
import AuthCard from '../components/AuthCard.jsx';
import { useSession } from '../useSession.js';

function UnverifiedNotice({ email }) {
  const [resend, { isLoading, isSuccess, error }] = useResendVerificationMutation();
  return (
    <Alert tone="warning" title="Please confirm your email address">
      <p>We sent a confirmation link when you registered. Open it to activate your account.</p>
      {isSuccess ? (
        <p className="mt-2 font-medium">A new link is on its way if the account still needs it.</p>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          className="mt-3"
          loading={isLoading}
          onClick={() => resend(email)}
        >
          Send a new confirmation link
        </Button>
      )}
      {error && <p className="mt-2">{error.message}</p>}
    </Alert>
  );
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated } = useSession();
  const [login, { isLoading, error }] = useLoginMutation();
  const [unverifiedEmail, setUnverifiedEmail] = useState(null);
  const destination = safeRedirect(location.state?.from);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(loginBody),
    defaultValues: { email: '', password: '', rememberMe: false },
  });

  if (isAuthenticated && !isLoading) return <Navigate to={destination} replace />;

  const onSubmit = async (values) => {
    setUnverifiedEmail(null);
    const result = await login(values);
    if (!result.error) {
      navigate(destination, { replace: true });
      return;
    }
    if (result.error.code === ERROR_CODES.EMAIL_NOT_VERIFIED) setUnverifiedEmail(values.email);
    applyServerErrors(result.error, setError, ['email', 'password']);
  };

  const showError =
    error && error.code !== ERROR_CODES.EMAIL_NOT_VERIFIED && error.code !== 'VALIDATION_ERROR';

  return (
    <AuthCard
      title="Sign in"
      description="Welcome back. Sign in to see your account, addresses and saved details."
      footer={
        <>
          New here?{' '}
          <Link to="/register" className="font-medium text-stone-900 underline underline-offset-4">
            Create an account
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {showError && <Alert tone="error">{error.message}</Alert>}
        {unverifiedEmail && <UnverifiedNotice email={unverifiedEmail} />}
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <div className="flex items-center justify-between gap-4">
          <Checkbox {...register('rememberMe')}>Keep me signed in</Checkbox>
          <Link
            to="/forgot-password"
            className="shrink-0 text-sm text-stone-700 underline underline-offset-4"
          >
            Forgot password?
          </Link>
        </div>
        <Button
          type="submit"
          variant="dark"
          size="lg"
          loading={isLoading}
          className="w-full rounded-none"
        >
          Sign in
        </Button>
      </form>
    </AuthCard>
  );
}
