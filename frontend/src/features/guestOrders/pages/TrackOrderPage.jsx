import { Link } from 'react-router';
import Container from '../../../components/ui/Container.jsx';
import StoreTitle from '../../store/StoreTitle.jsx';
import TrackOrderForm from '../components/TrackOrderForm.jsx';

/**
 * /orders/track: find an order by number + phone. Guest orders open in full; orders placed with
 * an account show their status only.
 */
export default function TrackOrderPage() {
  return (
    <Container className="py-10 lg:py-14">
      <StoreTitle title="Track your order" />
      <div className="mx-auto max-w-md space-y-6">
        <div className="space-y-2">
          <h1 className="font-display text-3xl">Track your order</h1>
          <p className="text-sm text-stone-600">
            Enter the order number and the phone number you gave with the order to see where it is.
          </p>
        </div>
        <TrackOrderForm />
        <p className="text-sm text-stone-600">
          Have an account?{' '}
          <Link to="/account/orders" className="underline underline-offset-4">
            See all your orders
          </Link>
        </p>
      </div>
    </Container>
  );
}
