import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Admin } from '../admins/entities/admin.entity.js';
import { AdminsService } from '../admins/admins.service.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { SessionModule } from '../auth/shared/session.module.js';
import { Offer } from '../offers/entities/offer.entity.js';
import { Product } from '../products/entities/product.entity.js';
import { LandingPage } from './entities/landing-page.entity.js';
import { LandingPagesController } from './landing-pages.controller.js';
import { LandingPagesService } from './landing-pages.service.js';
import { PublicLandingPagesController } from './public-landing-pages.controller.js';

@Module({
    imports: [
        TypeOrmModule.forFeature([LandingPage, Product, Offer, Admin]),
        forwardRef(() => SessionModule),
    ],
    controllers: [LandingPagesController, PublicLandingPagesController],
    providers: [LandingPagesService, AdminsService, AdminGuard],
})
export class LandingPagesModule { }
