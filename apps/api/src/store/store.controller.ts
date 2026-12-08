import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { MANAGER_ROLES } from '@repo/types';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { StoreInfoDto } from './dto/store.dto.js';
import { StoreService, type StoreInfoWithDates } from './store.service.js';

/** Store management: system and manager only. */
@Controller({ path: 'admin/store', version: '1' })
@UseGuards(AdminGuard)
@Roles(...MANAGER_ROLES)
export class StoreController {
    constructor(private readonly store: StoreService) { }

    @Get()
    getInfo(): Promise<StoreInfoWithDates> {
        return this.store.getInfo();
    }

    @Put()
    @Roles(...MANAGER_ROLES)
    update(@Body() dto: StoreInfoDto): Promise<StoreInfoWithDates> {
        return this.store.update(dto);
    }
}
