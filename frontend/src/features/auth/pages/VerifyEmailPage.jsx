import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import ErrorState from '../../../components/common/ErrorState.jsx';
import LoadingState from '../../../components/common/LoadingState.jsx';
import { useResendVerificationMutation, useVerifyEmailMutation } from '../authApi.js';
import AuthCard from '../components/AuthCard.jsx';
import EmailRequestForm from '../components/EmailRequestForm.jsx';
import { useLinkToken } from '../linkToken.js';

const signInLink = (
  <Link
    to="/login"
    className="inline-flex h-12 w-full items-center justify-center bg-stone-900 text-sm font-medium text-white hover:bg-stone-800"
  >
    Sign in
  </Link>
);

const resendForm = (
  <EmailRequestForm
    mutation={useResendVerificationMutation}
    submitLabel="Send a new confirmation link"
    successMessage={(email) =>
      `If ${email} belongs to an account that still needs confirming, a new link is on its way.`
    }
  />
);

const LINK_STATES = {
  [ERROR_CODES.LINK_USED]: {
    title: 'Link already used',
    description:
      'This confirmation link has already been used. If your email is confirmed, sign in.',
    body: signInLink,
  },
  [ERROR_CODES.LINK_EXPIRED]: {
    title: 'This link has expired',
    description: 'Confirmation links are valid for 24 hours. Enter your email to get a new one.',
    body: resendForm,
  },
  [ERROR_CODES.LINK_INVALID]: {
    title: 'This link is invalid',
    description: 'It may be incomplete or replaced by a newer email. Request a new link below.',
    body: resendForm,
  },
};

/** /verify-email#token=… Confirms the email address once, automatically, on arrival. */
export default function VerifyEmailPage() {
  const token = useLinkToken();
  const [verify, { isUninitialized, isLoading, isSuccess, error, reset }] =
    useVerifyEmailMutation();
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true; // the link is single-use: never send it twice (e.g. StrictMode)
    verify(token);
  }, [token, verify]);

  if (!token) {
    return <AuthCard {...LINK_STATES[ERROR_CODES.LINK_INVALID]}>{resendForm}</AuthCard>;
  }
  if (isUninitialized || isLoading) {
    return (
      <AuthCard title="Confirming your email">
        <LoadingState label="Confirming your email address…" />
      </AuthCard>
    );
  }
  if (isSuccess) {
    return (
      <AuthCard
        title="Email confirmed"
        description="Thank you. Your account is active and you can now sign in."
      >
        {signInLink}
      </AuthCard>
    );
  }

  const state =
    LINK_STATES[error?.code] ??
    (error?.code === 'VALIDATION_ERROR' ? LINK_STATES[ERROR_CODES.LINK_INVALID] : null);
  if (state) {
    return (
      <AuthCard title={state.title} description={state.description}>
        {state.body}
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Something went wrong">
      <ErrorState
        error={error}
        onRetry={() => {
          reset();
          verify(token);
        }}
      />
    </AuthCard>
  );
}
