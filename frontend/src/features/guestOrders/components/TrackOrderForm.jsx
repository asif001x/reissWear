import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { guestOrderLookupBody } from '@shop/shared/schemas/commerce';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import { useSession } from '../../auth/useSession.js';
import { useLazyGetMyOrderQuery, useLookupGuestOrderMutation } from '../../orders/ordersApi.js';
import { saveGuestOrderKey } from '../guestOrderKeys.js';
import OrderTrackingStatus from './OrderTrackingStatus.jsx';

/**
 * Find an order by its number and phone. A signed-in customer's own order opens in their
 * account. A guest order (placed without an account): the API returns a new private key, saved
 * in this browser, and the order page opens. An order placed with an account: the API returns
 * its status only, shown here; the full order and every action need signing in.
 */
export default function TrackOrderForm({ defaultOrderNumber = '' }) {
  const navigate = useNavigate();
  const [lookup, { isLoading, error, reset: resetLookup }] = useLookupGuestOrderMutation();
  // An account order found by number + phone: its status only (no details, no actions).
  const [tracking, setTracking] = useState(null);
  const [findMine, mine] = useLazyGetMyOrderQuery();
  const { isAuthenticated, user } = useSession();
  const customer = isAuthenticated && user?.accountType === ACCOUNT_TYPES.CUSTOMER;
  const {
    register,
    handleSubmit,
    reset: resetForm,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(guestOrderLookupBody),
    defaultValues: { orderNumber: defaultOrderNumber, phone: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (customer) {
      // One of the customer's own orders (scoped by the API to their account)?
      const own = await findMine(values.orderNumber);
      if (own.data) {
        navigate(`/account/orders/${own.data.orderNumber ?? values.orderNumber}`);
        return;
      }
    }
    const result = await lookup(values);
    if (result.data?.access === 'status') {
      setTracking(result.data.tracking);
      return;
    }
    if (result.data) {
      const { order, guestKey } = result.data;
      saveGuestOrderKey(order.orderNumber, guestKey);
      navigate(`/orders/track/${order.orderNumber}`, { replace: true });
    }
  });

  if (tracking) {
    return (
      <OrderTrackingStatus
        tracking={tracking}
        onReset={() => {
          setTracking(null);
          resetLookup();
          resetForm({ orderNumber: '', phone: '' });
        }}
      />
    );
  }

  return (
    <form noValidate onSubmit={onSubmit} aria-label="Find your order" className="space-y-4">
      {error && (
        <Alert tone="error">
          {error.status === 404 ? (
            <>
              <p>
                We could not find an order with this number and phone number. Check both and try
                again: use the phone number given with the order.
              </p>
              {customer && (
                <p className="mt-2">
                  <Link to="/account/orders" className="font-medium underline underline-offset-4">
                    See your orders
                  </Link>
                </p>
              )}
            </>
          ) : (
            error.message
          )}
        </Alert>
      )}
      <Input
        label="Order number"
        placeholder="ORD-261129-7KX2QZ"
        autoComplete="off"
        error={errors.orderNumber?.message}
        {...register('orderNumber')}
      />
      <Input
        label="Phone number"
        type="tel"
        autoComplete="tel"
        hint="The phone number you gave with the order."
        error={errors.phone?.message}
        {...register('phone')}
      />
      <Button
        type="submit"
        variant="dark"
        className="w-full rounded-none"
        loading={isLoading || mine.isFetching}
      >
        Find order
      </Button>
    </form>
  );
}
