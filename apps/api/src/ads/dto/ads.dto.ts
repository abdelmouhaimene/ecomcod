import {
    AD_CURRENCIES,
    AD_IMPORT_MAX_ROWS,
    AD_PLATFORMS,
    type AdAccountPayload,
    type AdCampaignPayload,
    type AdCurrency,
    type AdImportPayload,
    type AdImportRow,
    type AdPlatform,
    type AdSpendListQuery,
    type AdSpendPayload,
    type AdTopUpPayload,
} from '@repo/types';
import { Transform, Type } from 'class-transformer';
import {
    ArrayMaxSize,
    ArrayMinSize,
    IsArray,
    IsBoolean,
    IsIn,
    IsInt,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsPositive,
    IsString,
    IsUUID,
    Matches,
    Max,
    MaxLength,
    Min,
    ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);
/** Empty text clears an optional field. */
const trimToNull = ({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? value.trim() || null : value;

export const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DAY_MESSAGE = 'Dates must be YYYY-MM-DD.';
const MONEY = { maxDecimalPlaces: 2 } as const;

export class AdAccountDto implements AdAccountPayload {
    @IsIn(AD_PLATFORMS)
    platform: AdPlatform;

    @Transform(trim)
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    name: string;

    @Transform(trimToNull)
    @IsOptional()
    @IsString()
    @MaxLength(100)
    externalId?: string | null;

    @IsIn(AD_CURRENCIES)
    currency: AdCurrency;

    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 4 })
    @IsPositive()
    @Max(100_000)
    defaultRate?: number | null;
}

export class AdTopUpDto implements AdTopUpPayload {
    @IsUUID()
    accountId: string;

    @Matches(DAY, { message: DAY_MESSAGE })
    date: string;

    @IsNumber(MONEY)
    @IsPositive()
    @Max(10_000_000)
    amount: number;

    @IsNumber(MONEY)
    @IsPositive()
    @Max(1_000_000_000)
    amountDzd: number;

    @Transform(trimToNull)
    @IsOptional()
    @IsString()
    @MaxLength(200)
    note?: string | null;
}

export class AdCampaignDto implements AdCampaignPayload {
    @IsUUID()
    accountId: string;

    @Transform(trim)
    @IsString()
    @IsNotEmpty()
    @MaxLength(200)
    name: string;

    @Transform(trimToNull)
    @IsOptional()
    @IsString()
    @MaxLength(100)
    externalId?: string | null;

    @IsOptional()
    @IsUUID()
    productId?: string | null;
}

export class AdSpendDto implements AdSpendPayload {
    @IsUUID()
    campaignId: string;

    @Matches(DAY, { message: DAY_MESSAGE })
    from: string;

    @Matches(DAY, { message: DAY_MESSAGE })
    to: string;

    @IsNumber(MONEY)
    @Min(0)
    @Max(10_000_000)
    amount: number;

    @IsOptional()
    @IsBoolean()
    add?: boolean;
}

export class AdSpendListQueryDto implements AdSpendListQuery {
    @Matches(DAY, { message: DAY_MESSAGE })
    from: string;

    @Matches(DAY, { message: DAY_MESSAGE })
    to: string;

    @IsOptional()
    @IsUUID()
    accountId?: string;

    @IsOptional()
    @IsUUID()
    campaignId?: string;
}

export class AdImportRowDto implements AdImportRow {
    @Matches(DAY, { message: DAY_MESSAGE })
    date: string;

    @Transform(trim)
    @IsString()
    @IsNotEmpty()
    @MaxLength(200)
    campaignName: string;

    @Transform(trimToNull)
    @IsOptional()
    @IsString()
    @MaxLength(100)
    campaignExternalId?: string | null;

    @IsNumber(MONEY)
    @Min(0)
    @Max(10_000_000)
    amount: number;

    @IsOptional()
    @IsInt()
    @Min(0)
    impressions?: number | null;

    @IsOptional()
    @IsInt()
    @Min(0)
    clicks?: number | null;

    @IsOptional()
    @IsInt()
    @Min(0)
    reportedPurchases?: number | null;
}

export class AdImportDto implements AdImportPayload {
    @IsUUID()
    accountId: string;

    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(AD_IMPORT_MAX_ROWS)
    @ValidateNested({ each: true })
    @Type(() => AdImportRowDto)
    rows: AdImportRowDto[];
}
