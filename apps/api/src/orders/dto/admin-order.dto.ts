import {
    ORDER_SOURCES,
    ORDER_STATUSES,
    type AdminOrderListQuery,
    type OrderCancelPayload,
    type OrderEditPayload,
    type OrderNotePayload,
    type OrderPostponePayload,
    type OrderSource,
    type OrderStatus,
} from '@repo/types';
import { Transform, Type } from 'class-transformer';
import {
    IsDateString,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsString,
    Matches,
    Max,
    MaxLength,
    Min,
    ValidateNested,
} from 'class-validator';
import { OrderShippingDto } from './order.dto.js';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class AdminOrderListQueryDto implements AdminOrderListQuery {
    @IsOptional()
    @IsIn(ORDER_STATUSES)
    status?: OrderStatus;

    @IsOptional()
    @IsIn(ORDER_SOURCES)
    source?: OrderSource;

    @Transform(trim)
    @IsOptional()
    @IsString()
    @MaxLength(100)
    search?: string;

    @Type(() => Number)
    @IsOptional()
    @IsInt()
    @Min(1)
    page?: number;

    @Type(() => Number)
    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(100)
    limit?: number;
}

export class OrderNoteDto implements OrderNotePayload {
    @Transform(trim)
    @IsString()
    @IsNotEmpty()
    @MaxLength(2000)
    note: string;
}

/** Actions where a note is welcome but not required. */
export class OrderOptionalNoteDto {
    @Transform(trim)
    @IsOptional()
    @IsString()
    @MaxLength(2000)
    note?: string | null;
}

export class OrderPostponeDto implements OrderPostponePayload {
    @IsDateString()
    postponedUntil: string;

    @Transform(trim)
    @IsOptional()
    @IsString()
    @MaxLength(2000)
    note?: string | null;
}

export class OrderCancelDto implements OrderCancelPayload {
    @Transform(trim)
    @IsString()
    @IsNotEmpty()
    @MaxLength(500)
    reason: string;
}

export class OrderEditDto implements OrderEditPayload {
    @Transform(trim)
    @IsOptional()
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    customerFirstName?: string;

    @Transform(trim)
    @IsOptional()
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    customerLastName?: string;

    @Transform(trim)
    @IsOptional()
    @IsString()
    @IsNotEmpty()
    customerPhone?: string;

    @IsOptional()
    @Matches(/^\d{2}$/)
    wilayaCode?: string;

    @Transform(trim)
    @IsOptional()
    @IsString()
    @MaxLength(150)
    wilayaName?: string;

    @IsOptional()
    @Matches(/^\d{4}$/)
    communeCode?: string;

    @Transform(trim)
    @IsOptional()
    @IsString()
    @MaxLength(150)
    communeName?: string;

    @Transform(trim)
    @IsOptional()
    @IsString()
    @MaxLength(2000)
    notes?: string | null;

    @IsOptional()
    @ValidateNested()
    @Type(() => OrderShippingDto)
    shipping?: OrderShippingDto;
}
