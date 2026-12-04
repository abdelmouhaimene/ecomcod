import { ApiError } from './api';

/**
 * Why an order was refused, as a key of the `checkout` messages. Known API
 * reasons get a translated sentence; any other reason is shown as the API
 * wrote it (`errorWithMessage`), so the customer never sees a vague message
 * that hides the cause.
 */
export type CheckoutErrorKey =
  | 'errorNetwork'
  | 'errorGeneric'
  | 'errorWithMessage'
  | 'errorOutOfStock'
  | 'errorItemUnavailable'
  | 'errorOfferInvalid'
  | 'errorDeliveryUnavailable'
  | 'errorDeliveryDown'
  | 'errorTooManyOrders'
  | 'phoneInvalid'
  | 'deliveryRequired'
  | 'communeRequired'
  | 'firstNameRequired';

export interface CheckoutError {
  key: CheckoutErrorKey;
  /** The API's own wording, for `errorWithMessage`. */
  message?: string;
}

/** Ordered: the first matching rule wins. */
const RULES: Array<[RegExp, CheckoutErrorKey]> = [
  [/shipping service is unavailable/i, 'errorDeliveryDown'],
  [/delivery option is (unavailable|not available)/i, 'errorDeliveryUnavailable'],
  [/choose a delivery option/i, 'deliveryRequired'],
  [/wilaya and a commune|does not belong to the selected wilaya/i, 'communeRequired'],
  [/phone number is required|valid algerian mobile/i, 'phoneInvalid'],
  [/first name and last name/i, 'firstNameRequired'],
  [/insufficient stock|requested quantity/i, 'errorOutOfStock'],
  [/no longer available|skus? (were )?not found|sku product not found/i, 'errorItemUnavailable'],
  [/\boffers?\b|has expired|is not active yet/i, 'errorOfferInvalid'],
];

export function checkoutError(cause: unknown): CheckoutError {
  // fetch rejects with a TypeError when the API cannot be reached at all.
  if (!(cause instanceof ApiError)) return { key: 'errorNetwork' };
  if (cause.status === 409) return { key: 'errorOutOfStock' };
  // Rate limit on orders (per connection and per phone number).
  if (cause.status === 429) return { key: 'errorTooManyOrders' };
  if (cause.status === 503) return { key: 'errorDeliveryDown' };

  const message = cause.message.trim();
  const rule = RULES.find(([pattern]) => pattern.test(message));
  if (rule) return { key: rule[1] };
  // Server faults carry nothing useful for the customer.
  if (cause.status >= 500 || !message) return { key: 'errorGeneric' };
  return { key: 'errorWithMessage', message };
}
