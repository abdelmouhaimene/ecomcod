import { Controller, Get, Header } from '@nestjs/common';
import { StoreService, type StoreInfoWithDates } from './store.service.js';

/** Read-only store details for the storefront; all writes stay under /admin. */
@Controller({ path: 'store', version: '1' })
export class PublicStoreController {
    constructor(private readonly store: StoreService) { }

    @Get()
    /** Browsers check on every visit, so dashboard edits show on the next page load. */
    @Header('Cache-Control', 'no-cache')
    getInfo(): Promise<StoreInfoWithDates> {
        return this.store.getInfo();
    }
}
