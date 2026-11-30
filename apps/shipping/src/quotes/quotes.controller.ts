import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import type { ShippingQuoteRequest } from '@repo/types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { ParcelDimensionsDto } from '../common/dto/parcel.dto.js';
import { QuotesService } from './quotes.service.js';

class ShippingQuoteRequestDto implements ShippingQuoteRequest {
  @Matches(/^\d{2}$/)
  wilayaCode: string;

  @Matches(/^\d{4}$/)
  communeCode: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ParcelDimensionsDto)
  parcel?: ParcelDimensionsDto;

  @IsOptional()
  @IsNumber()
  @Min(0)
  declaredValue?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  carrierCodes?: string[];
}

@Controller('quotes')
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  @Post()
  @HttpCode(200)
  quote(@Body() dto: ShippingQuoteRequestDto) {
    return this.quotes.quote(dto);
  }
}
