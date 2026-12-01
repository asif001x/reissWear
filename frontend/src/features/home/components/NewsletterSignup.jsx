import { zodResolver } from '@hookform/resolvers/zod';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import {
  newsletterSignupForm,
  newsletterSubscribeBody,
  toNewsletterBody,
} from '@shop/shared/schemas/newsletter';
import { useSubscribeToNewsletterMutation } from '../newsletterApi.js';

/** Shown after a successful sign-up: a check mark that pops in and draws itself. */
function SignupSuccess({ channel, onAgain }) {
  return (
    <div role="status" className="flex items-center gap-4">
      <span className="flex size-12 shrink-0 animate-pop-in items-center justify-center rounded-full bg-brand-500 motion-reduce:animate-none">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="24"
          className="size-6 animate-draw text-white motion-reduce:animate-none"
          aria-hidden="true"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
      <div className="animate-fade-up space-y-1 motion-reduce:animate-none">
        <p className="font-medium text-white">Thanks! You&apos;re on the list.</p>
        <p className="text-sm text-stone-300">
          We&apos;ll keep you posted by {channel === 'phone' ? 'phone' : 'email'}.{' '}
          <button
            type="button"
            onClick={onAgain}
            className="underline underline-offset-4 hover:text-white"
          >
            Sign up another
          </button>
        </p>
      </div>
    </div>
  );
}

/**
 * Newsletter sign-up (POST /newsletter/subscribers) with an email address or a phone number in
 * one field (an `@` means email). Saved and listed in /admin/newsletter. `content` is the
 * admin's `homeNewsletter` setting (heading, text, button).
 */
export default function NewsletterSignup({ content }) {
  const id = useId();
  const [subscribe, { isLoading, isSuccess, error, reset, originalArgs }] =
    useSubscribeToNewsletterMutation();
  const {
    register,
    handleSubmit,
    reset: resetForm,
    formState: { errors },
  } = useForm({ resolver: zodResolver(newsletterSignupForm), defaultValues: { contact: '' } });
  const messageId = `${id}-message`;

  const onSubmit = async ({ contact }) => {
    // The same normalisation the API applies (trimmed, lower-cased email; phone digits).
    const result = await subscribe(newsletterSubscribeBody.parse(toNewsletterBody(contact)));
    if (!result.error) resetForm();
  };
  const problem = errors.contact?.message ?? error?.message;

  return (
    <section aria-labelledby={`${id}-title`} className="bg-stone-900 text-white">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8 lg:py-20">
        <div className="space-y-3">
          <h2 id={`${id}-title`} className="font-display text-3xl sm:text-4xl">
            {content.title}
          </h2>
          {content.body && (
            <p className="max-w-md text-sm leading-relaxed whitespace-pre-line text-stone-300">
              {content.body}
            </p>
          )}
        </div>

        <div className="min-h-20">
          {isSuccess ? (
            <SignupSuccess channel={originalArgs?.phone ? 'phone' : 'email'} onAgain={reset} />
          ) : (
            <>
              <form
                noValidate
                onSubmit={handleSubmit(onSubmit)}
                className="flex flex-col gap-3 sm:flex-row"
              >
                <label htmlFor={id} className="sr-only">
                  Email or phone number
                </label>
                <input
                  id={id}
                  type="text"
                  autoComplete="email"
                  placeholder="Email or phone number"
                  aria-invalid={errors.contact ? true : undefined}
                  aria-describedby={problem ? messageId : undefined}
                  className="h-12 flex-1 border border-stone-600 bg-transparent px-4 text-sm text-white placeholder:text-stone-400 focus:border-white focus:outline-none"
                  {...register('contact', { onChange: () => error && reset() })}
                />
                <button
                  type="submit"
                  disabled={isLoading}
                  className="h-12 bg-white px-8 text-sm font-medium text-stone-900 transition-colors hover:bg-stone-200 disabled:opacity-60"
                >
                  {isLoading ? 'Subscribing…' : content.buttonLabel}
                </button>
              </form>
              <p id={messageId} role="alert" className="mt-3 min-h-5 text-sm text-amber-300">
                {problem}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
