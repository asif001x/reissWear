import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, Navigate } from 'react-router';
import { registerBody } from '@shop/shared/schemas/auth';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Input from '../../../components/ui/Input.jsx';
import PasswordInput from '../../../components/ui/PasswordInput.jsx';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useRegisterMutation, useResendVerificationMutation } from '../authApi.js';
import AuthCard from '../components/AuthCard.jsx';
import { useSession } from '../useSession.js';

const FIELDS = ['name', 'email', 'password', 'confirmPassword', 'acceptTerms', 'marketingOptIn'];

function CheckInbox({ email }) {
  const [resend, { isLoading, isSuccess, error }] = useResendVerificationMutation();
  return (
    <AuthCard
      title="Check your inbox"
      description="One more step: confirm your email address to activate your account."
    >
      <div className="space-y-5 text-sm text-stone-700">
        <p>
          We sent a confirmation link to <strong className="text-stone-900">{email}</strong>. The
          link expires in 24 hours.
        </p>
        <p>Can&apos;t find it? Check your spam folder, or ask for a new link.</p>
        {isSuccess && (
          <Alert tone="success">
            If the account still needs confirming, a new link is on its way.
          </Alert>
        )}
        {error && <Alert tone="error">{error.message}</Alert>}
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            variant="outline"
            loading={isLoading}
            onClick={() => resend(email)}
            className="rounded-none"
          >
            Send a new link
          </Button>
          <Link
            to="/login"
            className="inline-flex h-10 items-center justify-center bg-stone-900 px-4 text-sm font-medium text-white hover:bg-stone-800"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    </AuthCard>
  );
}

/** Email verification is OFF (the store setting): the account can be used right away. */
function AccountReady({ email }) {
  return (
    <AuthCard title="Your account is ready" description="You can sign in now.">
      <div className="space-y-5 text-sm text-stone-700">
        <p>
          Sign in with <strong className="text-stone-900">{email}</strong> and the password you
          chose.
        </p>
        <Link
          to="/login"
          className="inline-flex h-10 items-center justify-center bg-stone-900 px-4 text-sm font-medium text-white hover:bg-stone-800"
        >
          Go to sign in
        </Link>
      </div>
    </AuthCard>
  );
}

export default function RegisterPage() {
  const { isAuthenticated } = useSession();
  const [registerAccount, { isLoading, error, isSuccess, originalArgs, data }] =
    useRegisterMutation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(registerBody),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
      acceptTerms: false,
      marketingOptIn: false,
    },
  });

  if (isAuthenticated) return <Navigate to="/account" replace />;
  // The API says whether the store requires email verification (same answer for every email).
  if (isSuccess && data?.verificationRequired === false) {
    return <AccountReady email={originalArgs.email} />;
  }
  if (isSuccess) return <CheckInbox email={originalArgs.email} />;

  const onSubmit = async (values) => {
    const result = await registerAccount(values);
    if (result.error) applyServerErrors(result.error, setError, FIELDS);
  };

  return (
    <AuthCard
      title="Create an account"
      description="Save your details and addresses for faster checkout later."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-stone-900 underline underline-offset-4">
            Sign in
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
        <Input
          label="Full name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordInput
          label="Password"
          autoComplete="new-password"
          hint="At least 8 characters. A short phrase is easier to remember and harder to guess."
          error={errors.password?.message}
          {...register('password')}
        />
        <PasswordInput
          label="Confirm password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        <Checkbox error={errors.acceptTerms?.message} {...register('acceptTerms')}>
          I agree to the terms of service and privacy policy.
        </Checkbox>
        <Checkbox {...register('marketingOptIn')}>
          Send me occasional emails about new arrivals. (Optional)
        </Checkbox>
        <Button
          type="submit"
          variant="dark"
          size="lg"
          loading={isLoading}
          className="w-full rounded-none"
        >
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}
