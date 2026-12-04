import { Controller, Get } from '@nestjs/common';
import { GalleryService, type GalleryStateWithDates } from './gallery.service.js';
import { PublicCache } from '../common/public-cache.js';

/** Read-only gallery state for the storefront; all writes stay under /admin. */
@Controller({ path: 'gallery', version: '1' })
export class PublicGalleryController {
    constructor(private readonly gallery: GalleryService) { }

    @Get()
    @PublicCache(300)
    getState(): Promise<GalleryStateWithDates> {
        return this.gallery.getState();
    }
}
