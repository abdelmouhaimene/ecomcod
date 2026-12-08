import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    Param,
    ParseUUIDPipe,
    Post,
    Put,
    UseGuards,
} from '@nestjs/common';
import { MANAGER_ROLES } from '@repo/types';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { LandingPageDto } from './dto/landing-page.dto.js';
import { LandingPagesService, type PublicLandingPageWithDates } from './landing-pages.service.js';

/** Store management: system and manager only. */
@Controller({ path: 'admin/landing-pages', version: '1' })
@UseGuards(AdminGuard)
@Roles(...MANAGER_ROLES)
export class LandingPagesController {
    constructor(private readonly landingPages: LandingPagesService) { }

    @Get()
    findAll(): Promise<PublicLandingPageWithDates[]> {
        return this.landingPages.findAll();
    }

    @Get(':id')
    findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PublicLandingPageWithDates> {
        return this.landingPages.findOne(id);
    }

    @Post()
    create(@Body() dto: LandingPageDto): Promise<PublicLandingPageWithDates> {
        return this.landingPages.create(dto);
    }

    @Put(':id')
    update(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: LandingPageDto,
    ): Promise<PublicLandingPageWithDates> {
        return this.landingPages.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(204)
    async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        await this.landingPages.remove(id);
    }
}
