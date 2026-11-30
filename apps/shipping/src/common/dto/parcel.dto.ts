import type { ParcelDimensions } from '@repo/types';
import { IsNumber, IsOptional, IsPositive, Max } from 'class-validator';

/** Centimeters and kilograms. */
export class ParcelDimensionsDto implements ParcelDimensions {
  @IsNumber()
  @IsPositive()
  @Max(1000)
  weight: number;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(1000)
  length?: number;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(1000)
  width?: number;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(1000)
  height?: number;
}
