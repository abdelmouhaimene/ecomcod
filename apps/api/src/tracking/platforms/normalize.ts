import { createHash } from 'node:crypto';

export const sha256 = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

/** Hashes a normalized value; empty values are dropped rather than hashed. */
export function hashed(value: string | null | undefined): string | undefined {
    return value ? sha256(value) : undefined;
}

/** Algerian mobile -> E.164 digits without `+` (e.g. `213555123456`), or null. */
export function phoneDigits(raw: string | null | undefined): string | null {
    if (!raw) return null;
    let digits = raw.replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('213')) digits = digits.slice(3);
    if (digits.startsWith('0')) digits = digits.slice(1);
    return /^[567]\d{8}$/.test(digits) ? `213${digits}` : null;
}

export function phoneE164(raw: string | null | undefined): string | null {
    const digits = phoneDigits(raw);
    return digits ? `+${digits}` : null;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
    const value = raw?.trim().toLowerCase();
    return value && value.includes('@') ? value : null;
}

/** Lowercase, accents stripped, no punctuation or spaces (Meta's rule for names and cities). */
export function compactText(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const value = raw
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, '');
    return value || null;
}

/** Lowercase and trimmed, inner spaces kept (first names like "Abdel Kader"). */
export function lowerText(raw: string | null | undefined): string | null {
    const value = raw?.trim().replace(/\s+/g, ' ').toLowerCase();
    return value || null;
}

/** `GA1.1.123.456` (the `_ga` cookie) -> `123.456`. Already-bare ids pass through. */
export function gaClientIdFromCookie(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const match = /^GA\d\.\d\.(\d+\.\d+)$/.exec(raw.trim());
    if (match) return match[1];
    return /^\d+\.\d+$/.test(raw.trim()) ? raw.trim() : null;
}

export function truncate(value: string, max = 2000): string {
    return value.length > max ? `${value.slice(0, max)}…` : value;
}

/** Network errors and 5xx/429 are worth retrying; other 4xx are configuration errors. */
export function retryableStatus(status: number): boolean {
    return status === 408 || status === 429 || status >= 500;
}

export const HTTP_TIMEOUT_MS = 10_000;

export async function postJson(
    url: string,
    body: unknown,
    headers: Record<string, string> = {},
): Promise<{ status: number; text: string }> {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    return { status: response.status, text: await response.text() };
}

export function networkFailure(error: unknown) {
    const message = error instanceof Error ? (error.name === 'TimeoutError' ? 'Request timed out' : error.message) : String(error);
    return { ok: false, retry: true, message: `Network error: ${message}`, response: null };
}
