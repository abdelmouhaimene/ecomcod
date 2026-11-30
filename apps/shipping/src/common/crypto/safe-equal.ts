import { createHash, timingSafeEqual } from 'node:crypto';

/** Constant-time string comparison that also hides the length difference. */
export function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}
