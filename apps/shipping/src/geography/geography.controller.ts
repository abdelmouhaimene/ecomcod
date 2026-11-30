import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { IsIn, IsOptional, Matches, ValidateIf } from 'class-validator';
import {
  LOCATION_KINDS,
  LOCATION_MATCH_STATUSES,
  type CarrierLocationKind,
  type LocationMatchStatus,
  type ShippingGeoReference,
} from '@repo/types';
import { GeographyService } from './geography.service.js';

class ListLocationsQuery {
  @IsOptional()
  @IsIn(LOCATION_KINDS)
  kind?: CarrierLocationKind;

  @IsOptional()
  @IsIn(LOCATION_MATCH_STATUSES)
  matchStatus?: LocationMatchStatus;
}

class SetMatchDto {
  /** Store commune code, or null when the carrier place has no equivalent. */
  @ValidateIf((_, value) => value !== null)
  @Matches(/^\d{4}$/)
  communeCode: string | null;
}

class StopDesksQuery {
  @Matches(/^\d{4}$/)
  communeCode: string;
}

@Controller()
export class GeographyController {
  constructor(private readonly geography: GeographyService) {}

  /** Store wilayas/communes (69-wilaya codes), for admin screens. */
  @Get('geography/reference')
  reference(): ShippingGeoReference {
    const { wilayas, communes } = this.geography.reference;
    return {
      wilayas: wilayas.map(({ code, name_fr, name_ar }) => ({ code, name_fr, name_ar })),
      communes: communes.map(({ code, wilaya_code, name_fr, name_ar }) => ({
        code,
        wilaya_code,
        name_fr,
        name_ar,
      })),
    };
  }

  @Post('carriers/:code/locations/sync')
  @HttpCode(200)
  sync(@Param('code') code: string) {
    return this.geography.sync(code);
  }

  @Get('carriers/:code/locations')
  list(@Param('code') code: string, @Query() query: ListLocationsQuery) {
    return this.geography.list(code, query);
  }

  @Get('carriers/:code/stop-desks')
  stopDesks(@Param('code') code: string, @Query() query: StopDesksQuery) {
    return this.geography.stopDesks(code, query.communeCode);
  }

  @Patch('locations/:id')
  setMatch(@Param('id') id: string, @Body() dto: SetMatchDto) {
    return this.geography.setMatch(id, dto.communeCode);
  }
}
