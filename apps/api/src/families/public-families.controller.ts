import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import type { PublicFamily } from '@repo/types';
import { FamiliesService, type PublicFamilyWithDates } from './families.service.js';
import { PublicCache } from '../common/public-cache.js';

@Controller({ path: 'families', version: '1' })
export class PublicFamiliesController {
    constructor(private readonly families: FamiliesService) { }

    @Get()
    @PublicCache(300)
    findAll(): Promise<PublicFamilyWithDates[]> {
        return this.families.findAll();
    }

    @Get(':id')
    @PublicCache(300)
    findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PublicFamily<Date>> {
        return this.families.findOne(id);
    }
}
