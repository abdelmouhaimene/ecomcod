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
    Query,
    UseGuards,
} from '@nestjs/common';
import { AdminRole } from '@repo/types';
import type { AdminTrackingEventList, AdminTrackingPixel, TrackingTestResult } from '@repo/types';
import { ArrayMaxSize, IsArray, IsOptional, IsUUID } from 'class-validator';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { TrackingEventQueryDto, TrackingPixelDto, TrackingTestDto } from './dto/tracking.dto.js';
import { TrackingDispatcherService } from './tracking-dispatcher.service.js';
import { TrackingEventsService } from './tracking-events.service.js';
import { TrackingPixelsService } from './tracking-pixels.service.js';

class RetryEventsDto {
    @IsOptional()
    @IsArray()
    @ArrayMaxSize(200)
    @IsUUID('4', { each: true })
    ids?: string[];

    @IsOptional()
    @IsUUID('4')
    pixelId?: string;
}

/** Ad pixels hold ad-account tokens: managers and the system admin only. */
@Controller({ path: 'admin/tracking', version: '1' })
@UseGuards(AdminGuard)
@Roles(AdminRole.SYSTEM, AdminRole.MANAGER)
export class AdminTrackingController {
    constructor(
        private readonly pixels: TrackingPixelsService,
        private readonly events: TrackingEventsService,
        private readonly dispatcher: TrackingDispatcherService,
    ) { }

    @Get('pixels')
    list(): Promise<AdminTrackingPixel<Date>[]> {
        return this.pixels.list();
    }

    @Post('pixels')
    create(@Body() dto: TrackingPixelDto): Promise<AdminTrackingPixel<Date>> {
        return this.pixels.create(dto);
    }

    @Put('pixels/:id')
    update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TrackingPixelDto): Promise<AdminTrackingPixel<Date>> {
        return this.pixels.update(id, dto);
    }

    @Delete('pixels/:id')
    @HttpCode(204)
    remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        return this.pixels.remove(id);
    }

    @Post('pixels/:id/test')
    @HttpCode(200)
    test(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TrackingTestDto): Promise<TrackingTestResult> {
        return this.pixels.test(id, dto.eventName);
    }

    @Get('events')
    listEvents(@Query() query: TrackingEventQueryDto): Promise<AdminTrackingEventList<Date>> {
        return this.events.list(query);
    }

    /** Requeues the given events, or every recent failure (optionally of one pixel). */
    @Post('events/retry')
    @HttpCode(200)
    async retry(@Body() dto: RetryEventsDto): Promise<{ requeued: number }> {
        const requeued = dto.ids?.length ? await this.events.retry(dto.ids) : await this.events.retryAllFailed(dto.pixelId);
        if (requeued > 0) void this.dispatcher.tick();
        return { requeued };
    }
}
