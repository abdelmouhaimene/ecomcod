import { CheckoutView } from '../checkout-view';

/** Checkout of a single limited offer, independent from the bag. */
export default function OfferCheckoutPage() {
  return <CheckoutView mode="offer" />;
}
