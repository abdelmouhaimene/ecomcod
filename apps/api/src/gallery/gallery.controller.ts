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
import { MANAGER_ROLES, type PublicGalleryPhoto } from '@repo/types';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { GalleryPhotoDto, GalleryStatusDto } from './dto/gallery.dto.js';
import { GalleryService, type GalleryStateWithDates } from './gallery.service.js';

/** Store management: system and manager only. */
@Controller({ path: 'admin/gallery', version: '1' })
@UseGuards(AdminGuard)
@Roles(...MANAGER_ROLES)
export class GalleryController {
    constructor(private readonly gallery: GalleryService) { }

    @Get()
    getState(): Promise<GalleryStateWithDates> {
        return this.gallery.getState();
    }

    @Put('status')
    @Roles(...MANAGER_ROLES)
    setActive(@Body() dto: GalleryStatusDto): Promise<GalleryStateWithDates> {
        return this.gallery.setActive(dto.isActive);
    }

    @Post('photos')
    @Roles(...MANAGER_ROLES)
    createPhoto(@Body() dto: GalleryPhotoDto): Promise<PublicGalleryPhoto<Date>> {
        return this.gallery.createPhoto(dto);
    }

    @Delete('photos/:id')
    @Roles(...MANAGER_ROLES)
    @HttpCode(204)
    async removePhoto(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        await this.gallery.removePhoto(id);
    }
}
