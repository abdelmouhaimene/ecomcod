import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AdminRole, type StatisticsQuery, type StatisticsReport } from '@repo/types';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { Roles } from '../admins/decorators/roles.decorator.js';
import { AdminGuard } from '../admins/guards/admin.guard.js';
import { StatisticsService } from './statistics.service.js';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class StatisticsQueryDto implements StatisticsQuery {
    @Matches(DAY, { message: 'from must be a YYYY-MM-DD date' })
    from: string;

    @Matches(DAY, { message: 'to must be a YYYY-MM-DD date' })
    to: string;

    @IsOptional()
    @IsUUID()
    productId?: string;
}

/** Sales, costs and profit: managers and the system admin only. */
@Controller({ path: 'admin/statistics', version: '1' })
@UseGuards(AdminGuard)
export class StatisticsController {
    constructor(private readonly statistics: StatisticsService) { }

    @Get()
    @Roles(AdminRole.SYSTEM, AdminRole.MANAGER)
    report(@Query() query: StatisticsQueryDto): Promise<StatisticsReport> {
        return this.statistics.report(query.from, query.to, query.productId);
    }
}
