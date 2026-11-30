import {
  DELIVERY_TYPES,
  type CreateShipmentPayload,
  type DeliveryType,
  type ShipmentRecipient,
} from '@repo/types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ParcelDimensionsDto } from '../../common/dto/parcel.dto.js';

const ALGERIAN_MOBILE = /^0[567]\d{8}$/;

export class ShipmentRecipientDto implements ShipmentRecipient {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @Matches(ALGERIAN_MOBILE, { message: 'phone must be a local Algerian mobile, e.g. 0555123456' })
  phone: string;

  @IsOptional()
  @Matches(ALGERIAN_MOBILE)
  phone2?: string | null;
}

export class CreateShipmentDto implements CreateShipmentPayload {
  @IsUUID()
  orderId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  orderNumber: string;

  @IsString()
  @IsNotEmpty()
  carrierCode: string;

  @IsIn(DELIVERY_TYPES)
  deliveryType: DeliveryType;

  @Matches(/^\d{2}$/)
  wilayaCode: string;

  @Matches(/^\d{4}$/)
  communeCode: string;

  @ValidateIf((dto: CreateShipmentDto) => dto.deliveryType === 'STOP_DESK')
  @IsString()
  @IsNotEmpty()
  stopDeskId?: string | null;

  @ValidateNested()
  @Type(() => ShipmentRecipientDto)
  recipient: ShipmentRecipientDto;

  @IsNumber()
  @Min(0)
  codAmount: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  declaredValue?: number;

  @IsOptional()
  @IsBoolean()
  freeShipping?: boolean;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  productsDescription: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ParcelDimensionsDto)
  parcel?: ParcelDimensionsDto;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}
