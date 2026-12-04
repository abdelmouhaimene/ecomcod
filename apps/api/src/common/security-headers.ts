import type { NextFunction, Request, Response } from 'express';

/**
 * Basic security headers on every answer. This service only returns JSON
 * and files, never pages, so nothing may frame it. The same headers are set
 * in the API and the shipping service.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  next();
}
