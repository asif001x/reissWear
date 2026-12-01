import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { linkToken } from '@shop/shared/schemas/common';
import { resetPasswordBody } from '@shop/shared/schemas/auth';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import PasswordInput from '../../../components/ui/PasswordInput.jsx';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useResetPasswordMutation } from '../authApi.js';
import AuthCard from '../components/AuthCard.jsx';
import { useLinkToken } from '../linkToken.js';

const LINK_ERRORS = new Set(['LINK_INVALID', 'LINK_EXPIRED', 'LINK_USED']);

const requestNewLink = (
  <Link
    to="/forgot-password"
    className="inline-flex h-12 w-full items-center justify-center bg-stone-900 text-sm font-medium text-white hover:bg-stone-800"
  >
    Request a new link
  </Link>
);

/** /reset-password#token=… */
export default function ResetPasswordPage() {
  const token = useLinkToken();
  const [resetPassword, { isLoading, error }] = useResetPasswordMutation();
  // Kept locally: success ends the session, which also resets RTK Query's mutation state.
  const [isDone, setIsDone] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(resetPasswordBody),
    defaultValues: { token: token ?? '', password: '', confirmPassword: '' },
  });

  if (!linkToken.safeParse(token).success) {
    return (
      <AuthCard
        title="This link is invalid"
        description="Reset links are single-use and expire after 30 minutes. Request a new one."
      >
        {requestNewLink}
      </AuthCard>
    );
  }

  if (isDone) {
    return (
      <AuthCard
        title="Password updated"
        description="Your password has been changed and you were signed out everywhere. Sign in with your new password."
      >
        <Link
          to="/login"
          className="inline-flex h-12 w-full items-center justify-center bg-stone-900 text-sm font-medium text-white hover:bg-stone-800"
        >
          Sign in
        </Link>
      </AuthCard>
    );
  }

  if (error && LINK_ERRORS.has(error.code)) {
    return (
      <AuthCard title="This link can't be used" description={error.message}>
        {requestNewLink}
      </AuthCard>
    );
  }

  const onSubmit = async (values) => {
    const result = await resetPassword(values);
    if (!result.error) setIsDone(true);
    else applyServerErrors(result.error, setError, ['password', 'confirmPassword']);
  };

  return (
    <AuthCard title="Choose a new password" description="You'll be signed out of all devices.">
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
        <PasswordInput
          label="New password"
          autoComplete="new-password"
          hint="At least 8 characters."
          error={errors.password?.message}
          {...register('password')}
        />
        <PasswordInput
          label="Confirm new password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        <Button
          type="submit"
          variant="dark"
          size="lg"
          loading={isLoading}
          className="w-full rounded-none"
        >
          Update password
        </Button>
      </form>
    </AuthCard>
  );
}
