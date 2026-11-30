/**
 * Errors raised by carrier adapters. Services translate them to HTTP errors,
 * so adapters never throw Nest exceptions themselves.
 */
export class CarrierError extends Error {
  constructor(
    readonly carrierCode: string,
    message: string,
    /** Parsed carrier response, kept for debugging. Never contains our secrets. */
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** Credentials refused (401/403). */
export class CarrierAuthError extends CarrierError {}

/** Carrier quota exceeded; retry after `retryAfterMs` when known. */
export class CarrierRateLimitError extends CarrierError {
  constructor(
    carrierCode: string,
    message: string,
    readonly retryAfterMs: number | null,
    details?: unknown,
  ) {
    super(carrierCode, message, details);
  }
}

/** Carrier rejected our input (4xx other than auth/rate limit). */
export class CarrierRequestError extends CarrierError {
  constructor(
    carrierCode: string,
    message: string,
    readonly status: number,
    details?: unknown,
  ) {
    super(carrierCode, message, details);
  }
}

/** Network error, timeout or 5xx: safe to retry later. */
export class CarrierUnavailableError extends CarrierError {}

/** The adapter does not support this operation (yet). */
export class CarrierNotSupportedError extends CarrierError {}

/** Webhook signature missing or wrong: the call did not come from the carrier. */
export class CarrierWebhookSignatureError extends CarrierError {}
