import { Logger } from '@nestjs/common';
import {
  CarrierAuthError,
  CarrierRateLimitError,
  CarrierRequestError,
  CarrierUnavailableError,
} from './carrier-errors.js';

export type QueryValue = string | number | boolean | null | undefined;

export interface CarrierRequestOptions {
  query?: Record<string, QueryValue | QueryValue[]>;
  /** Serialized as JSON unless `form` is true. */
  body?: unknown;
  form?: boolean;
  headers?: Record<string, string>;
  /** Overrides the client default. Only use >0 for idempotent calls. */
  retries?: number;
  /** `buffer` returns the raw bytes (PDF labels) instead of parsed JSON. */
  responseType?: 'json' | 'buffer';
}

export interface CarrierResponse<T> {
  status: number;
  data: T;
  headers: Headers;
}

export interface CarrierHttpClientOptions {
  carrierCode: string;
  baseUrl: string;
  /** Auth headers etc. Values are never logged. */
  headers?: Record<string, string>;
  timeoutMs: number;
  /** Default retry count for GET requests on 429/5xx/network errors. */
  retries?: number;
  /**
   * Minimum gap between two requests to this carrier, shared by every client
   * of the same carrier in the process (per-second quotas).
   */
  minIntervalMs?: number;
  fetchImpl?: typeof fetch;
}

const MAX_BACKOFF_MS = 10_000;

/** Next free request slot per carrier code. */
const nextSlotByCarrier = new Map<string, number>();

async function waitForSlot(carrierCode: string, minIntervalMs: number): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlotByCarrier.get(carrierCode) ?? 0);
  nextSlotByCarrier.set(carrierCode, slot + minIntervalMs);
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

/**
 * Thin fetch wrapper shared by every adapter: base URL, timeout, JSON/form
 * bodies, and mapping of HTTP failures to typed carrier errors.
 */
export class CarrierHttpClient {
  private readonly logger: Logger;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: CarrierHttpClientOptions) {
    this.logger = new Logger(`CarrierHttp:${options.carrierCode}`);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  get<T>(path: string, options: CarrierRequestOptions = {}) {
    return this.request<T>('GET', path, options);
  }

  post<T>(path: string, options: CarrierRequestOptions = {}) {
    return this.request<T>('POST', path, options);
  }

  patch<T>(path: string, options: CarrierRequestOptions = {}) {
    return this.request<T>('PATCH', path, options);
  }

  delete<T>(path: string, options: CarrierRequestOptions = {}) {
    return this.request<T>('DELETE', path, options);
  }

  async request<T>(
    method: string,
    path: string,
    options: CarrierRequestOptions = {},
  ): Promise<CarrierResponse<T>> {
    const retries = options.retries ?? (method === 'GET' ? (this.options.retries ?? 2) : 0);
    let attempt = 0;
    for (;;) {
      try {
        return await this.send<T>(method, path, options);
      } catch (error) {
        const retryable =
          error instanceof CarrierUnavailableError || error instanceof CarrierRateLimitError;
        if (!retryable || attempt >= retries) throw error;
        const delay =
          error instanceof CarrierRateLimitError && error.retryAfterMs !== null
            ? error.retryAfterMs
            : 500 * 2 ** attempt;
        if (delay > MAX_BACKOFF_MS) throw error;
        attempt += 1;
        this.logger.warn(`${method} ${path} failed (${error.message}); retry ${attempt} in ${delay}ms`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  buildUrl(path: string, query?: CarrierRequestOptions['query']): string {
    const base = this.options.baseUrl.replace(/\/+$/, '');
    const url = new URL(`${base}/${path.replace(/^\/+/, '')}`);
    for (const [key, raw] of Object.entries(query ?? {})) {
      const values = Array.isArray(raw) ? raw : [raw];
      for (const value of values) {
        if (value === undefined || value === null) continue;
        url.searchParams.append(key, String(value));
      }
    }
    return url.toString();
  }

  private async send<T>(
    method: string,
    path: string,
    options: CarrierRequestOptions,
  ): Promise<CarrierResponse<T>> {
    const { carrierCode, minIntervalMs } = this.options;
    if (minIntervalMs) await waitForSlot(carrierCode, minIntervalMs);
    const url = this.buildUrl(path, options.query);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...this.options.headers,
      ...options.headers,
    };

    let body: string | undefined;
    if (options.body !== undefined) {
      if (options.form) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        body = new URLSearchParams(
          Object.entries(options.body as Record<string, unknown>)
            .filter(([, value]) => value !== undefined && value !== null)
            .map(([key, value]) => [key, String(value)]),
        ).toString();
      } else {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(options.body);
      }
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new CarrierUnavailableError(carrierCode, `${method} ${path}: ${reason}`);
    }

    if (response.ok && options.responseType === 'buffer') {
      const bytes = Buffer.from(await response.arrayBuffer());
      return { status: response.status, data: bytes as T, headers: response.headers };
    }

    const text = await response.text();
    const data = parseBody(text);

    if (response.ok) {
      return { status: response.status, data: data as T, headers: response.headers };
    }

    const message = `${method} ${path} -> HTTP ${response.status}${describe(data)}`;
    if (response.status === 401 || response.status === 403) {
      throw new CarrierAuthError(carrierCode, message, data);
    }
    if (response.status === 429) {
      throw new CarrierRateLimitError(carrierCode, message, retryAfterMs(response.headers), data);
    }
    if (response.status >= 500) {
      throw new CarrierUnavailableError(carrierCode, message, data);
    }
    throw new CarrierRequestError(carrierCode, message, response.status, data);
  }
}

function parseBody(text: string): unknown {
  // Some carriers prefix JSON with a byte-order mark or whitespace.
  const cleaned = text.replace(/^﻿/, '').trim();
  if (!cleaned) return null;
  try {
    const parsed: unknown = JSON.parse(cleaned);
    // Some carriers JSON-encode their error body twice.
    if (typeof parsed === 'string' && /^\s*[{[]/.test(parsed)) return parseBody(parsed);
    return parsed;
  } catch {
    return cleaned;
  }
}

function describe(data: unknown): string {
  if (data === null || data === undefined) return '';
  if (typeof data === 'string') {
    // Malformed JSON bodies: still surface the carrier's own message.
    const message = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(data)?.[1];
    return `: ${(message ?? data).replace(/\\"/g, '"').slice(0, 200)}`;
  }
  if (typeof data === 'object') {
    const record = data as Record<string, unknown>;
    const message = record.message ?? record.error ?? record.errors;
    if (typeof message === 'string') return `: ${message}`;
    // Nested shapes such as Yalidine's `{ error: { message, code } }`.
    if (message && typeof message === 'object' && !Array.isArray(message)) {
      const nested = describe(message);
      if (nested) return nested;
    }
    if (message) return `: ${JSON.stringify(message).slice(0, 200)}`;
  }
  return '';
}

function retryAfterMs(headers: Headers): number | null {
  const value = headers.get('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}
