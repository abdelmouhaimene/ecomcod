import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { LANDING_SLUG_MAX_LENGTH, LANDING_SLUG_PATTERN, type PublicLandingLink } from '@repo/types';
import { PublicCache } from '../common/public-cache.js';
import { LandingPagesService, type PublicLandingPageWithDates } from './landing-pages.service.js';

/** Read-only landing pages for the storefront; all writes stay under /admin. */
@Controller({ path: 'landing-pages', version: '1' })
export class PublicLandingPagesController {
    constructor(private readonly landingPages: LandingPagesService) { }

    @Get()
    @PublicCache(30)
    list(): Promise<PublicLandingLink<Date>[]> {
        return this.landingPages.listPublished();
    }

    @Get(':slug')
    @PublicCache(30)
    findOne(@Param('slug') slug: string): Promise<PublicLandingPageWithDates> {
        const normalized = slug.toLowerCase();
        if (normalized.length > LANDING_SLUG_MAX_LENGTH || !LANDING_SLUG_PATTERN.test(normalized)) {
            throw new NotFoundException('Landing page not found');
        }
        return this.landingPages.findPublished(normalized);
    }
}
