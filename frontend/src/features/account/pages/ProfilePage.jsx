import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { profileUpdateBody } from '@shop/shared/schemas/account';
import { changePasswordBody } from '@shop/shared/schemas/auth';
import ErrorState from '../../../components/common/ErrorState.jsx';
import LoadingState from '../../../components/common/LoadingState.jsx';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Input from '../../../components/ui/Input.jsx';
import PasswordInput from '../../../components/ui/PasswordInput.jsx';
import { applyServerErrors } from '../../../lib/formErrors.js';
import { useChangePasswordMutation } from '../../auth/authApi.js';
import { useGetProfileQuery, useUpdateProfileMutation } from '../accountApi.js';
import StoreTitle from '../../store/StoreTitle.jsx';

const sectionTitle = 'font-display text-2xl text-stone-900';

function ProfileForm({ profile }) {
  const [update, { isLoading, isSuccess, error, reset }] = useUpdateProfileMutation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    // Raw values: an empty phone is sent as "" (meaning "remove"), the API normalises it.
    resolver: zodResolver(profileUpdateBody, undefined, { raw: true }),
    defaultValues: {
      name: profile.name,
      phone: profile.phone ?? '',
      marketingOptIn: profile.marketingOptIn,
    },
  });

  const onSubmit = async (values) => {
    const result = await update(values);
    if (result.error) applyServerErrors(result.error, setError, ['name', 'phone']);
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      onChange={() => isSuccess && reset()}
      className="max-w-lg space-y-5"
    >
      {isSuccess && <Alert tone="success">Your profile has been saved.</Alert>}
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
        value={profile.email}
        readOnly
        disabled
        hint="Changing your email address is not available yet."
      />
      <Input
        label="Phone (optional)"
        type="tel"
        autoComplete="tel"
        error={errors.phone?.message}
        {...register('phone')}
      />
      <Checkbox {...register('marketingOptIn')}>Email me about new arrivals and offers</Checkbox>
      <Button type="submit" variant="dark" loading={isLoading} className="rounded-none">
        Save profile
      </Button>
    </form>
  );
}

function ChangePasswordForm() {
  const [changePassword, { isLoading, isSuccess, error, reset }] = useChangePasswordMutation();
  const {
    register,
    handleSubmit,
    setError,
    reset: resetForm,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(changePasswordBody),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = async (values) => {
    const result = await changePassword(values);
    if (!result.error) {
      resetForm();
      return;
    }
    applyServerErrors(result.error, setError, [
      'currentPassword',
      'newPassword',
      'confirmPassword',
    ]);
  };

  const fieldErrorCodes = new Set(['VALIDATION_ERROR', ERROR_CODES.INVALID_CURRENT_PASSWORD]);

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      onChange={() => isSuccess && reset()}
      className="max-w-lg space-y-5"
    >
      {isSuccess && (
        <Alert tone="success">Password changed. Your other devices have been signed out.</Alert>
      )}
      {error && !fieldErrorCodes.has(error.code) && <Alert tone="error">{error.message}</Alert>}
      <PasswordInput
        label="Current password"
        autoComplete="current-password"
        error={errors.currentPassword?.message}
        {...register('currentPassword')}
      />
      <PasswordInput
        label="New password"
        autoComplete="new-password"
        hint="At least 8 characters."
        error={errors.newPassword?.message}
        {...register('newPassword')}
      />
      <PasswordInput
        label="Confirm new password"
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        {...register('confirmPassword')}
      />
      <Button type="submit" variant="dark" loading={isLoading} className="rounded-none">
        Change password
      </Button>
    </form>
  );
}

export default function ProfilePage() {
  const { data: profile, isLoading, error, refetch } = useGetProfileQuery();

  return (
    <div className="space-y-14">
      <StoreTitle title={`Profile & security`} />
      <section aria-labelledby="profile-title" className="space-y-6">
        <h1 id="profile-title" className={sectionTitle}>
          Profile
        </h1>
        {isLoading && <LoadingState label="Loading your profile…" />}
        {error && <ErrorState title="Couldn't load your profile" error={error} onRetry={refetch} />}
        {profile && <ProfileForm profile={profile} />}
      </section>
      <section
        aria-labelledby="password-title"
        className="space-y-6 border-t border-stone-200 pt-10"
      >
        <h2 id="password-title" className={sectionTitle}>
          Change password
        </h2>
        <ChangePasswordForm />
      </section>
    </div>
  );
}
