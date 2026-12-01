import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { emailBody } from '@shop/shared/schemas/common';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import { applyServerErrors } from '../../../lib/formErrors.js';

/**
 * One email field + submit, for "resend confirmation" and "forgot password". The API answers
 * the same way whether or not an account exists, and so does this form.
 */
export default function EmailRequestForm({ mutation, submitLabel, successMessage }) {
  const [send, { isLoading, isSuccess, error, originalArgs }] = mutation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(emailBody), defaultValues: { email: '' } });

  if (isSuccess) {
    return (
      <Alert tone="success" title="Check your inbox">
        {successMessage(originalArgs)}
      </Alert>
    );
  }

  const onSubmit = async ({ email }) => {
    const result = await send(email);
    if (result.error) applyServerErrors(result.error, setError, ['email']);
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-5">
      {error && error.code !== 'VALIDATION_ERROR' && <Alert tone="error">{error.message}</Alert>}
      <Input
        label="Email"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...register('email')}
      />
      <Button
        type="submit"
        variant="dark"
        size="lg"
        loading={isLoading}
        className="w-full rounded-none"
      >
        {submitLabel}
      </Button>
    </form>
  );
}
