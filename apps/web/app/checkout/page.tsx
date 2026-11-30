import { CheckoutView } from './checkout-view';

/** Checkout of the regular bag (limited offers are ordered on their own). */
export default function CheckoutPage() {
  return <CheckoutView mode="bag" />;
}
