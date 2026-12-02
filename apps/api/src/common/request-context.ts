import type { Request } from 'express';

/**
 * Visitor IP for ad matching. Behind a reverse proxy the first
 * X-Forwarded-For entry is the visitor; it is only used as a matching hint,
 * never for security decisions.
 */
export function clientIp(request: Request): string | null {
    const forwarded = request.headers['x-forwarded-for'];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
    const raw = first || request.socket?.remoteAddress || request.ip || '';
    const ip = raw.replace(/^::ffff:/, '');
    return ip && ip.length <= 45 ? ip : null;
}

export function userAgentOf(request: Request): string | null {
    const value = request.headers['user-agent'];
    return typeof value === 'string' && value ? value.slice(0, 500) : null;
}
