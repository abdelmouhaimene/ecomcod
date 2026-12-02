import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminsService } from '../admins/admins.service.js';
import { Admin } from '../admins/entities/admin.entity.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { SessionModule } from '../auth/shared/session.module.js';
import { SecretsCipher } from '../common/secrets-cipher.js';
import { AdminTrackingController } from './admin-tracking.controller.js';
import { ConversionsService } from './conversions.service.js';
import { TrackingEvent } from './entities/tracking-event.entity.js';
import { TrackingPixel } from './entities/tracking-pixel.entity.js';
import { PublicTrackingController } from './public-tracking.controller.js';
import { TrackingDispatcherService } from './tracking-dispatcher.service.js';
import { TrackingEventsService } from './tracking-events.service.js';
import { TrackingPixelsService } from './tracking-pixels.service.js';

/** Ad platform pixels (Meta, TikTok, Google) and server-side conversions. */
@Module({
    imports: [TypeOrmModule.forFeature([TrackingPixel, TrackingEvent, Admin]), forwardRef(() => SessionModule)],
    controllers: [AdminTrackingController, PublicTrackingController],
    providers: [
        SecretsCipher,
        TrackingPixelsService,
        TrackingEventsService,
        ConversionsService,
        TrackingDispatcherService,
        AdminsService,
        AdminGuard,
    ],
    exports: [ConversionsService],
})
export class TrackingModule { }
