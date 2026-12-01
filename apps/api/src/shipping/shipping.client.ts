import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ApiErrorResponse } from '@repo/types';

export const SHIPPING_KEY_HEADER = 'x-internal-api-key';

type QueryValue = string | number | boolean | undefined | null;

/**
 * HTTP client for the internal shipping service (apps/shipping). Errors from
 * the service are re-thrown with the same status and message, so the
 * dashboard sees e.g. "Missing credentials: API Token" as a 400.
 */
@Injectable()
export class ShippingClient {
    private readonly logger = new Logger(ShippingClient.name);
    private readonly baseUrl: string;
    private readonly apiKey: string;

    constructor(config: ConfigService) {
        this.baseUrl = (config.get<string>('SHIPPING_URL') ?? 'http://localhost:3003/v1').replace(/\/+$/, '');
        this.apiKey = config.get<string>('SHIPPING_INTERNAL_API_KEY') ?? '';
    }

    get apiKeyValue(): string {
        return this.apiKey;
    }

    get<T>(path: string, query?: Record<string, QueryValue>) {
        return this.request<T>('GET', path, undefined, query);
    }

    post<T>(path: string, body?: unknown) {
        return this.request<T>('POST', path, body);
    }

    put<T>(path: string, body?: unknown) {
        return this.request<T>('PUT', path, body);
    }

    patch<T>(path: string, body?: unknown) {
        return this.request<T>('PATCH', path, body);
    }

    delete<T>(path: string) {
        return this.request<T>('DELETE', path);
    }

    /** For binary answers (PDF labels): status, content type and bytes. */
    async getRaw(path: string): Promise<{ contentType: string; body: Buffer }> {
        if (!this.apiKey) {
            throw new HttpException('Shipping service is not configured', HttpStatus.SERVICE_UNAVAILABLE);
        }
        let response: Response;
        try {
            response = await fetch(`${this.baseUrl}/${path.replace(/^\/+/, '')}`, {
                headers: { [SHIPPING_KEY_HEADER]: this.apiKey },
                signal: AbortSignal.timeout(60_000),
            });
        } catch (error) {
            this.logger.error(`Shipping service unreachable: ${String(error)}`);
            throw new HttpException('Shipping service is unavailable', HttpStatus.SERVICE_UNAVAILABLE);
        }
        const body = Buffer.from(await response.arrayBuffer());
        if (!response.ok) {
            const parsed = safeJson(body.toString('utf8')) as Partial<ApiErrorResponse> | null;
            throw new HttpException(parsed?.message ?? `Shipping error ${response.status}`, response.status === 401 ? HttpStatus.BAD_GATEWAY : response.status);
        }
        return { contentType: response.headers.get('content-type') ?? 'application/octet-stream', body };
    }

    private async request<T>(
        method: string,
        path: string,
        body?: unknown,
        query?: Record<string, QueryValue>,
    ): Promise<T> {
        if (!this.apiKey) {
            throw new HttpException('Shipping service is not configured', HttpStatus.SERVICE_UNAVAILABLE);
        }
        const url = new URL(`${this.baseUrl}/${path.replace(/^\/+/, '')}`);
        for (const [key, value] of Object.entries(query ?? {})) {
            if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
        }

        let response: Response;
        try {
            response = await fetch(url, {
                method,
                headers: {
                    Accept: 'application/json',
                    [SHIPPING_KEY_HEADER]: this.apiKey,
                    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                },
                body: body !== undefined ? JSON.stringify(body) : undefined,
                // Location syncs download thousands of rows from the carrier.
                signal: AbortSignal.timeout(120_000),
            });
        } catch (error) {
            this.logger.error(`Shipping service unreachable: ${String(error)}`);
            throw new HttpException('Shipping service is unavailable', HttpStatus.SERVICE_UNAVAILABLE);
        }

        if (response.status === 204) return undefined as T;
        const text = await response.text();
        const data: unknown = text ? safeJson(text) : null;
        if (!response.ok) {
            const message = (data as Partial<ApiErrorResponse> | null)?.message ?? `Shipping error ${response.status}`;
            // Never expose the internal key problem as an auth error to admins.
            const status = response.status === 401 ? HttpStatus.BAD_GATEWAY : response.status;
            throw new HttpException(message, status);
        }
        return data as T;
    }
}

function safeJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}
