import type { CarrierAccountPayload, CarrierAccountSettings } from '@repo/types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CarrierAccountSettingsDto implements Partial<CarrierAccountSettings> {
  @IsOptional()
  @Matches(/^\d{2}$/, { message: 'originWilayaCode must be a 2-digit wilaya code' })
  originWilayaCode?: string | null;

  @IsOptional()
  @IsBoolean()
  homeDeliveryEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  stopDeskEnabled?: boolean;

  @IsOptional()
  @IsUrl({ require_tld: false, require_protocol: true })
  baseUrl?: string | null;
}

export class UpsertCarrierAccountDto implements CarrierAccountPayload {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  displayName?: string | null;

  /** Keys must match the carrier's credential fields; checked in the service. */
  @IsOptional()
  @IsObject()
  credentials?: Record<string, string>;

  @IsOptional()
  @ValidateNested()
  @Type(() => CarrierAccountSettingsDto)
  settings?: CarrierAccountSettingsDto;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}
