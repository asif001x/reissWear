import Container from '../../../components/ui/Container.jsx';
import StoreTitle from '../../store/StoreTitle.jsx';

/** Centered card used by every sign-in / account-recovery page, inside the store layout. */
export default function AuthCard({ title, description, footer, children }) {
  return (
    <Container className="flex justify-center py-14 sm:py-20">
      <StoreTitle title={`${title}`} />
      <div className="w-full max-w-md">
        <div className="border border-stone-200 bg-white px-6 py-8 shadow-sm sm:px-10 sm:py-10">
          <div className="mb-8 space-y-2 text-center">
            <h1 className="font-display text-3xl text-stone-900">{title}</h1>
            {description && <p className="text-sm leading-relaxed text-stone-600">{description}</p>}
          </div>
          {children}
        </div>
        {footer && <div className="mt-6 text-center text-sm text-stone-600">{footer}</div>}
      </div>
    </Container>
  );
}
