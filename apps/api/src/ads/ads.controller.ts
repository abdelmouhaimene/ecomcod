import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import {
    AdminRole,
    type AdAccountSummary,
    type AdCampaignSummary,
    type AdImportResult,
    type AdSpendEntry,
    type AdTopUpSummary,
} from '@repo/types';
import { IsOptional, IsUUID } from 'class-validator';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { AdsService } from './ads.service.js';
import { AdAccountDto, AdCampaignDto, AdImportDto, AdSpendDto, AdSpendListQueryDto, AdTopUpDto } from './dto/ads.dto.js';

class TopUpListQueryDto {
    @IsOptional()
    @IsUUID()
    accountId?: string;
}

/** Ad accounts, exchange rates, campaigns and spend: managers and the system admin only. */
@Controller({ path: 'admin/ads', version: '1' })
@UseGuards(AdminGuard)
@Roles(AdminRole.SYSTEM, AdminRole.MANAGER)
export class AdsController {
    constructor(private readonly ads: AdsService) { }

    @Get('accounts')
    listAccounts(): Promise<AdAccountSummary<Date>[]> {
        return this.ads.listAccounts();
    }

    @Post('accounts')
    createAccount(@Body() dto: AdAccountDto): Promise<AdAccountSummary<Date>> {
        return this.ads.createAccount(dto);
    }

    @Put('accounts/:id')
    updateAccount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdAccountDto): Promise<AdAccountSummary<Date>> {
        return this.ads.updateAccount(id, dto);
    }

    @Delete('accounts/:id')
    @HttpCode(204)
    removeAccount(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        return this.ads.removeAccount(id);
    }

    @Get('topups')
    listTopUps(@Query() query: TopUpListQueryDto): Promise<AdTopUpSummary<Date>[]> {
        return this.ads.listTopUps(query.accountId);
    }

    @Post('topups')
    addTopUp(@Body() dto: AdTopUpDto): Promise<AdTopUpSummary<Date>> {
        return this.ads.addTopUp(dto);
    }

    @Delete('topups/:id')
    @HttpCode(204)
    removeTopUp(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        return this.ads.removeTopUp(id);
    }

    @Get('campaigns')
    listCampaigns(): Promise<AdCampaignSummary<Date>[]> {
        return this.ads.listCampaigns();
    }

    @Post('campaigns')
    createCampaign(@Body() dto: AdCampaignDto): Promise<AdCampaignSummary<Date>> {
        return this.ads.createCampaign(dto);
    }

    @Put('campaigns/:id')
    updateCampaign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdCampaignDto): Promise<AdCampaignSummary<Date>> {
        return this.ads.updateCampaign(id, dto);
    }

    @Delete('campaigns/:id')
    @HttpCode(204)
    removeCampaign(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        return this.ads.removeCampaign(id);
    }

    @Get('spend')
    listSpend(@Query() query: AdSpendListQueryDto): Promise<AdSpendEntry[]> {
        return this.ads.listSpend(query);
    }

    @Post('spend')
    @HttpCode(200)
    setSpend(@Body() dto: AdSpendDto): Promise<{ days: number }> {
        return this.ads.setSpend(dto);
    }

    @Delete('spend/:id')
    @HttpCode(204)
    removeSpend(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
        return this.ads.removeSpend(id);
    }

    @Post('import')
    @HttpCode(200)
    importSpend(@Body() dto: AdImportDto): Promise<AdImportResult> {
        return this.ads.importSpend(dto);
    }
}
