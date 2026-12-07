import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminsService } from '../admins/admins.service.js';
import { Admin } from '../admins/entities/admin.entity.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { SessionModule } from '../auth/shared/session.module.js';
import { Product } from '../products/entities/product.entity.js';
import { AdsController } from './ads.controller.js';
import { AdsService } from './ads.service.js';
import { AdAccount } from './entities/ad-account.entity.js';
import { AdCampaign } from './entities/ad-campaign.entity.js';
import { AdSpend } from './entities/ad-spend.entity.js';
import { AdTopUp } from './entities/ad-topup.entity.js';

/** Ad spend: accounts, exchange rates, campaigns linked to products, daily spend. */
@Module({
    imports: [
        TypeOrmModule.forFeature([AdAccount, AdTopUp, AdCampaign, AdSpend, Product, Admin]),
        forwardRef(() => SessionModule),
    ],
    controllers: [AdsController],
    providers: [AdsService, AdminsService, AdminGuard],
    exports: [AdsService],
})
export class AdsModule { }
