import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { z } from 'zod';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { ORDER_LIMITS } from '@shop/shared/constants/commerce';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { ACCOUNT_TYPES } from '@shop/shared/constants/roles';
import { MAX_ADDRESSES } from '@shop/shared/schemas/account';
import { email as emailSchema } from '@shop/shared/schemas/common';
import ErrorState from '../../../components/common/ErrorState.jsx';
import PageLoader from '../../../components/common/PageLoader.jsx';
import Alert from '../../../components/ui/Alert.jsx';
import Button from '../../../components/ui/Button.jsx';
import Checkbox from '../../../components/ui/Checkbox.jsx';
import Container from '../../../components/ui/Container.jsx';
import Input from '../../../components/ui/Input.jsx';
import Select from '../../../components/ui/Select.jsx';
import Skeleton from '../../../components/ui/Skeleton.jsx';
import Textarea from '../../../components/ui/Textarea.jsx';
import { cn } from '../../../lib/cn.js';
import { formatMoney } from '../../../lib/formatMoney.js';
import { useGetAddressesQuery } from '../../account/accountApi.js';
import { useSession } from '../../auth/useSession.js';
import { guestBagCleared, selectCartLines } from '../../cart/cartSlice.js';
import { saveGuestOrderKey } from '../../guestOrders/guestOrderKeys.js';
import { useGuestCheckout } from '../../store/storeIdentity.js';
import { AddressLines } from '../../account/components/AddressCard.jsx';
import { OrderItemsList, TotalsList } from '../../orders/components/OrderSummaryParts.jsx';
import PaymentInstructions from '../../payments/components/PaymentInstructions.jsx';
import SimpleAddressForm from '../components/SimpleAddressForm.jsx';
import { EMPTY_CONTACT, toAddress } from '../contact.js';
import {
  useGetCheckoutQuoteQuery,
  useGetGuestCheckoutQuoteQuery,
  usePlaceGuestOrderMutation,
  usePlaceOrderMutation,
} from '../checkoutApi.js';
import StoreTitle from '../../store/StoreTitle.jsx';
import ShopImage from '../../../components/ui/ShopImage.jsx';

const NEW = 'new';
// Quotes from before Phase 8 (and test fixtures) list no payment methods: cash on delivery.
const COD_ONLY = [
  {
    code: 'cod',
    kind: 'cash_on_delivery',
    displayName: 'Cash on delivery',
    description: 'Pay the courier when your order arrives.',
    instructions: '',
  },
];
const PAYMENT_ISSUES = new Set(['payment_method_required', 'payment_method_unavailable']);
const radioCard = (checked) =>
  cn(
    'flex cursor-pointer gap-3 border p-4 text-sm transition-colors',
    checked ? 'border-stone-900 ring-1 ring-stone-900' : 'border-stone-300 hover:border-stone-500',
  );

function Section({ title, step, children }) {
  return (
    <section aria-labelledby={`step-${step}`} className="space-y-4">
      <h2 id={`step-${step}`} className="font-display text-xl">
        <span className="mr-2 text-stone-400">{step}.</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

const ACTIONS = {
  [ERROR_CODES.PRICE_CHANGED]: 'review',
  [ERROR_CODES.CART_NEEDS_REVIEW]: 'cart',
  [ERROR_CODES.INSUFFICIENT_STOCK]: 'cart',
  [ERROR_CODES.PRODUCT_UNAVAILABLE]: 'cart',
  [ERROR_CODES.CART_EMPTY]: 'cart',
};

function SubmitError({ error, currency }) {
  const action = ACTIONS[error.code];
  if (action === 'review') {
    const total = error.details?.[0]?.grandTotal;
    return (
      <Alert tone="warning" title="The total has changed">
        {typeof total === 'number'
          ? `The new total is ${formatMoney(total, currency)}. Check the summary, then place your order again.`
          : 'Check the summary, then place your order again.'}
      </Alert>
    );
  }
  if (error.code === ERROR_CODES.ORDER_LIMIT_REACHED) {
    const retryAt = error.details?.[0]?.retryAt;
    return (
      <Alert tone="warning" title="Order limit reached">
        <p>{error.message}</p>
        {retryAt && (
          <p className="mt-1">
            You can place your next order after{' '}
            <strong>
              {new Intl.DateTimeFormat('en-GB', {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(new Date(retryAt))}
            </strong>
            . Your bag is kept until then.
          </p>
        )}
      </Alert>
    );
  }
  if (action === 'cart') {
    return (
      <Alert tone="error" title="Your bag needs attention">
        <p>{error.message}</p>
        <Link to="/cart" className="mt-2 inline-block font-medium underline underline-offset-4">
          Review your bag
        </Link>
      </Alert>
    );
  }
  const unknown = !error.status || error.status >= 500 || error.code === ERROR_CODES.NETWORK_ERROR;
  return (
    <Alert tone="error" title="Your order was not placed">
      <p>{error.message}</p>
      {unknown && (
        <p className="mt-1">
          If you try again, the order is placed at most once, so you will never be charged twice.
        </p>
      )}
    </Alert>
  );
}

const guestEmailSchema = z.union([z.literal(''), emailSchema]);

/**
 * The checkout steps. A signed-in customer orders from their server cart (saved addresses,
 * "save this address"). A guest (`guest`: no customer account, or a staff session) orders from
 * the browser bag with a new address and an optional email; the API returns the order's private
 * key, kept in this browser, and the bag is emptied.
 */
/** `value`, updated only after it stopped changing for `ms` (typing → fewer quotes). */
function useDebounced(value, ms = 400) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

// The simple form is for Bangladesh: delivery options are quoted for it before the address is
// complete, so the delivery area can be chosen first.
const COUNTRY = 'BD';

function CheckoutView({ guest = false }) {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const bagLines = useSelector(selectCartLines);
  const addresses = useGetAddressesQuery(undefined, { skip: guest });
  const addressesReady = guest || addresses.isSuccess;
  const saved = guest ? [] : (addresses.data ?? []);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState(null);
  const [addressChoice, setAddressChoice] = useState(null); // address id or NEW
  const [contact, setContact] = useState(EMPTY_CONTACT); // the simple form (new address)
  const [touched, setTouched] = useState({});
  const [showAll, setShowAll] = useState(false); // show every form error (after "confirm")
  const [saveAddress, setSaveAddress] = useState(false);
  const [methodChoice, setMethodChoice] = useState(null);
  const [paymentChoice, setPaymentChoice] = useState(null);
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [attempt, setAttempt] = useState(null); // { payload, key }: one key per distinct order
  const [submitError, setSubmitError] = useState(null);
  const [placeCustomerOrder, customerPlacing] = usePlaceOrderMutation();
  const [placeGuestOrder, guestPlacing] = usePlaceGuestOrderMutation();
  const placing = guest ? guestPlacing.isLoading : customerPlacing.isLoading;
  const emptyBag = guest && bagLines.length === 0;

  const fallback = saved.find((a) => a.isDefault) ?? saved[0];
  const choice = guest
    ? NEW
    : (addressChoice ?? (addresses.isSuccess ? (fallback?.id ?? NEW) : null));
  const typed = useDebounced(contact);
  const address = choice === NEW ? toAddress(typed) : choice ? { addressId: choice } : undefined;
  const items = bagLines.map(({ slug, sku, quantity }) => ({ slug, sku, quantity }));

  // The first quote lists the delivery options; until one is chosen the first is used. A guest's
  // quote carries the bag lines; a customer's is built from their server cart.
  const quoteArgs = (shippingMethod) => ({
    ...(guest && { items }),
    ...(address ? { address } : { country: COUNTRY }),
    shippingMethod,
  });
  const customerQuote = useGetCheckoutQuoteQuery(quoteArgs(methodChoice ?? undefined), {
    skip: guest || !addressesReady,
  });
  const guestQuote = useGetGuestCheckoutQuoteQuery(quoteArgs(methodChoice ?? undefined), {
    skip: !guest || emptyBag,
  });
  const quote = guest ? guestQuote : customerQuote;
  const firstMethod = quote.data?.shippingMethods?.[0]?.code;
  const method = methodChoice ?? firstMethod;
  const skipWithMethod = !addressesReady || !method || Boolean(methodChoice);
  const customerWithMethod = useGetCheckoutQuoteQuery(quoteArgs(method), {
    skip: guest || skipWithMethod,
  });
  const guestWithMethod = useGetGuestCheckoutQuoteQuery(quoteArgs(method), {
    skip: !guest || emptyBag || skipWithMethod,
  });
  const withMethod = guest ? guestWithMethod : customerWithMethod;
  const current = methodChoice || !method ? quote : withMethod;
  const q = current.data ?? quote.data;
  const updating = quote.isFetching || withMethod.isFetching;

  if (emptyBag && !placing) {
    return (
      <div className="space-y-4 py-16 text-center">
        <p className="font-display text-2xl">Your bag is empty</p>
        <p className="text-sm text-stone-600">Add something to your bag before checking out.</p>
        <Link
          to="/products"
          className="inline-block text-sm font-medium underline underline-offset-4"
        >
          Continue shopping
        </Link>
      </div>
    );
  }
  if (!guest && addresses.error) {
    return (
      <ErrorState
        title="We couldn't load your addresses"
        error={addresses.error}
        onRetry={addresses.refetch}
      />
    );
  }
  if (quote.error && !q) {
    return (
      <ErrorState
        title="We couldn't prepare checkout"
        error={quote.error}
        onRetry={quote.refetch}
      />
    );
  }
  if (!q) {
    return (
      <div role="status" aria-label="Preparing checkout" className="space-y-4">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  if (q.issues.some((i) => i.code === 'cart_empty') && !placing) {
    return (
      <div className="space-y-4 py-16 text-center">
        <p className="font-display text-2xl">Your bag is empty</p>
        <p className="text-sm text-stone-600">Add something to your bag before checking out.</p>
        <Link
          to="/products"
          className="inline-block text-sm font-medium underline underline-offset-4"
        >
          Continue shopping
        </Link>
      </div>
    );
  }

  // Payment (Phase 8): chosen here and sent with the order; the server checks it again. The
  // quote's payment issues describe its own default, so they are replaced by this choice.
  const paymentMethods = q.paymentMethods ?? COD_ONLY;
  const payment =
    paymentMethods.find((m) => m.code === paymentChoice) ??
    paymentMethods.find((m) => m.code === 'cod') ??
    paymentMethods[0] ??
    null;
  const issues = q.issues.filter((i) => !PAYMENT_ISSUES.has(i.code));
  const lineProblems = issues.filter((i) => i.sku);
  const otherProblems = issues.filter((i) => !i.sku);
  // A missing address is not a reason to disable the button: pressing it shows what is missing.
  const blocking = issues.filter((i) => i.code !== 'address_required');
  const ready = blocking.length === 0 && !updating && method && payment;

  const submit = async () => {
    setSubmitError(null);
    setEmailError(null);
    // The form as typed now (not the debounced copy), so nothing typed last is lost.
    const finalAddress = choice === NEW ? toAddress(contact) : address;
    if (!finalAddress) {
      setShowAll(true);
      return;
    }
    if (guest && !guestEmailSchema.safeParse(email.trim()).success) {
      setEmailError('Enter a valid email address, or leave it empty');
      return;
    }
    const body = {
      ...(guest && { items }),
      address: finalAddress,
      ...(guest && email.trim() && { email: email.trim() }),
      shippingMethod: method,
      expectedTotal: q.totals.grandTotal,
      paymentMethod: payment.code,
      ...(deliveryInstructions.trim() && { deliveryInstructions: deliveryInstructions.trim() }),
      ...(customerNote.trim() && { customerNote: customerNote.trim() }),
      ...(!guest && choice === NEW && saveAddress && { saveAddress: true }),
    };
    // The same order retried (e.g. after a timeout) keeps its key, so it is placed at most once.
    const payload = JSON.stringify(body);
    const key = attempt?.payload === payload ? attempt.key : crypto.randomUUID();
    setAttempt({ payload, key });
    if (guest) {
      const result = await placeGuestOrder({ body, idempotencyKey: key });
      if (result.data) {
        const { order, guestKey } = result.data;
        saveGuestOrderKey(order.orderNumber, guestKey);
        dispatch(guestBagCleared());
        navigate(`/orders/track/${order.orderNumber}#key=${guestKey}`, {
          replace: true,
          state: { placed: true },
        });
      } else {
        setSubmitError(result.error);
      }
      return;
    }
    const result = await placeCustomerOrder({ body, idempotencyKey: key });
    if (result.data) {
      navigate(`/checkout/complete/${result.data.orderNumber}`, { replace: true });
    } else {
      setSubmitError(result.error);
    }
  };

  const areaSelect = (
    <Select
      label="Select Area"
      value={method ?? ''}
      onChange={(e) => setMethodChoice(e.target.value)}
      disabled={q.shippingMethods.length === 0}
      error={q.shippingMethods.length === 0 ? 'এই এলাকায় এখন ডেলিভারি নেই' : undefined}
    >
      {q.shippingMethods.length === 0 && <option value="">Select One</option>}
      {q.shippingMethods.map((m) => (
        <option key={m.code} value={m.code}>
          {m.name} ({m.fee === 0 ? 'Free' : formatMoney(m.fee, q.totals.currency)})
        </option>
      ))}
    </Select>
  );

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_24rem] lg:gap-14">
      <div className="space-y-10">
        <section aria-labelledby="step-1" className="space-y-5">
          <h2 id="step-1" className="text-center text-lg leading-relaxed text-stone-800">
            অর্ডারটি কনফার্ম করতে আপনার নাম, ঠিকানা, মোবাইল নাম্বার লিখে{' '}
            <span className="text-red-700">অর্ডার কনফার্ম করুন</span> বাটনে ক্লিক করুন
          </h2>
          {saved.length > 0 && (
            <fieldset className="space-y-3">
              <legend className="sr-only">Choose a delivery address</legend>
              {saved.map((a) => (
                <label key={a.id} className={radioCard(choice === a.id)}>
                  <input
                    type="radio"
                    name="address"
                    className="mt-1 accent-stone-900"
                    checked={choice === a.id}
                    onChange={() => setAddressChoice(a.id)}
                    aria-label={`Deliver to ${a.fullName}, ${a.line1}`}
                  />
                  <AddressLines address={a} />
                </label>
              ))}
              <label className={radioCard(choice === NEW)}>
                <input
                  type="radio"
                  name="address"
                  className="accent-stone-900"
                  checked={choice === NEW}
                  onChange={() => setAddressChoice(NEW)}
                />
                নতুন ঠিকানা (Use a new address)
              </label>
            </fieldset>
          )}
          {choice === NEW ? (
            <SimpleAddressForm
              value={contact}
              onChange={setContact}
              touched={touched}
              onTouch={(field) => setTouched((t) => ({ ...t, [field]: true }))}
              showAll={showAll}
              areaSelect={areaSelect}
            />
          ) : (
            <div className="max-w-xs">{areaSelect}</div>
          )}
          {!guest && choice === NEW && saved.length < MAX_ADDRESSES && (
            <Checkbox checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)}>
              এই ঠিকানা আমার account-এ সেভ করুন
            </Checkbox>
          )}
          {guest && (
            <Input
              label="ইমেইল (ঐচ্ছিক)"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={emailError}
            />
          )}
        </section>

        <Section step={2} title="Payment">
          {paymentMethods.length === 0 ? (
            <Alert tone="warning">
              No payment method is available right now. Please try later.
            </Alert>
          ) : (
            <fieldset className="space-y-3">
              <legend className="sr-only">Choose a payment method</legend>
              {paymentMethods.map((m) => (
                <label key={m.code} className={radioCard(payment?.code === m.code)}>
                  <input
                    type="radio"
                    name="paymentMethod"
                    className="mt-1 accent-stone-900"
                    checked={payment?.code === m.code}
                    onChange={() => setPaymentChoice(m.code)}
                  />
                  <span className="flex flex-1 items-start justify-between gap-4">
                    <span>
                      <span className="block font-medium text-stone-900">{m.displayName}</span>
                      <span className="block text-stone-600">
                        {m.kind === 'manual'
                          ? m.description ||
                            'Send the money yourself, then submit the transaction details.'
                          : m.description ||
                            'Pay the courier when your order arrives. Nothing is charged online.'}
                      </span>
                    </span>
                    {m.logo?.url && (
                      <ShopImage
                        src={m.logo.url}
                        sizes="96px"
                        maxWidth={256}
                        alt=""
                        className="h-8 w-auto shrink-0 object-contain"
                      />
                    )}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {payment?.kind === 'manual' && q.totals.grandTotal !== null && (
            <PaymentInstructions
              method={payment}
              amount={q.totals.grandTotal}
              currency={q.totals.currency}
            />
          )}
        </Section>

        <Section step={3} title="Notes (optional)">
          <Textarea
            label="Delivery instructions"
            rows={2}
            maxLength={ORDER_LIMITS.DELIVERY_INSTRUCTIONS_MAX}
            value={deliveryInstructions}
            onChange={(e) => setDeliveryInstructions(e.target.value)}
            hint="For the courier, e.g. a gate code."
          />
          <Textarea
            label="Note for the store"
            rows={2}
            maxLength={ORDER_LIMITS.CUSTOMER_NOTE_MAX}
            value={customerNote}
            onChange={(e) => setCustomerNote(e.target.value)}
          />
        </Section>
      </div>

      <aside
        aria-labelledby="review-title"
        className="space-y-5 bg-canvas p-6 lg:sticky lg:top-28 lg:self-start"
      >
        <h2 id="review-title" className="font-display text-xl">
          Order summary
        </h2>
        <OrderItemsList items={q.items.filter((i) => i.available)} currency={q.totals.currency} />
        {lineProblems.length > 0 && (
          <Alert tone="error" title="Some items need attention">
            <ul className="list-disc pl-4">
              {lineProblems.map((i) => (
                <li key={`${i.sku}-${i.code}`}>
                  {i.sku}: {i.message}
                </li>
              ))}
            </ul>
            <Link to="/cart" className="mt-2 inline-block font-medium underline underline-offset-4">
              Review your bag
            </Link>
          </Alert>
        )}
        <div aria-live="polite" aria-busy={updating || undefined}>
          <TotalsList totals={q.totals} />
          {updating && <p className="mt-2 text-xs text-stone-500">Updating totals…</p>}
        </div>
        {address &&
          otherProblems
            .filter((i) => i.code !== 'address_required')
            .map((i) => (
              <Alert key={i.code} tone="warning">
                {i.message}
              </Alert>
            ))}
        {submitError && <SubmitError error={submitError} currency={q.totals.currency} />}
        <Button
          variant="dark"
          size="lg"
          className="w-full rounded-none"
          disabled={!ready}
          loading={placing}
          onClick={submit}
        >
          {placing ? 'অর্ডার হচ্ছে…' : 'অর্ডার কনফার্ম করুন'}
        </Button>
        <p className="text-xs text-stone-500">
          Prices, delivery and the total are calculated by the store.{' '}
          {payment?.kind === 'manual'
            ? `After ordering, send the total with ${payment.displayName} and submit the transaction details. We verify every payment by hand.`
            : 'You pay on delivery.'}
        </p>
      </aside>
    </div>
  );
}

/**
 * Who checks out: a signed-in customer uses their account; anyone else (no session, or a staff
 * session) checks out as a guest when the store allows it (/admin/settings), and is sent to
 * sign in otherwise. The API enforces the same rule when the order is placed.
 */
function CheckoutGate() {
  const { status, user, error, retry } = useSession();
  const guestCheckout = useGuestCheckout();
  const location = useLocation();

  if (status === 'unknown') {
    if (error) {
      return <ErrorState title="We couldn't check your session" error={error} onRetry={retry} />;
    }
    return <PageLoader />;
  }
  if (status === 'authenticated' && user?.accountType === ACCOUNT_TYPES.CUSTOMER) {
    return <CheckoutView />;
  }
  if (guestCheckout.isLoading) return <PageLoader />;
  const staff = status === 'authenticated';
  if (!guestCheckout.allowed) {
    if (staff) {
      return (
        <Alert tone="info" title="Orders need a customer account">
          You are signed in with a staff account. Sign out and sign in with a customer account to
          place an order.
        </Alert>
      );
    }
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return (
    <div className="space-y-8">
      {staff ? (
        <Alert tone="info">
          You are signed in with a staff account: this order is placed as a guest (no account).
        </Alert>
      ) : (
        <p className="text-sm text-stone-600">
          No account needed.{' '}
          <Link
            to="/login"
            state={{ from: '/checkout' }}
            className="font-medium underline underline-offset-4"
          >
            Sign in
          </Link>{' '}
          to use your saved addresses and see the order in your account.
        </p>
      )}
      <CheckoutView guest />
    </div>
  );
}

/** /checkout: customers, and guests when guest checkout is on. */
export default function CheckoutPage() {
  return (
    <Container className="py-10 lg:py-14">
      <StoreTitle title={`Checkout`} />
      <h1 className="mb-8 font-display text-3xl sm:text-4xl">Checkout</h1>
      <CheckoutGate />
    </Container>
  );
}
