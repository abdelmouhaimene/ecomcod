import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Skips the internal API key check (carrier webhooks, health). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
