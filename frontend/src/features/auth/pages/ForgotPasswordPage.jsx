import { Link } from 'react-router';
import { useForgotPasswordMutation } from '../authApi.js';
import AuthCard from '../components/AuthCard.jsx';
import EmailRequestForm from '../components/EmailRequestForm.jsx';

export default function ForgotPasswordPage() {
  return (
    <AuthCard
      title="Reset your password"
      description="Enter the email address of your account and we'll email you a link to choose a new password."
      footer={
        <Link to="/login" className="font-medium text-stone-900 underline underline-offset-4">
          Back to sign in
        </Link>
      }
    >
      <EmailRequestForm
        mutation={useForgotPasswordMutation}
        submitLabel="Email me a reset link"
        successMessage={(email) =>
          `If an account exists for ${email}, you'll receive a reset link shortly. It expires in 30 minutes.`
        }
      />
    </AuthCard>
  );
}
