import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { CarriersService } from './carriers.service.js';
import { UpsertCarrierAccountDto } from './dto/carrier-account.dto.js';

/** Store owner configuration of shipping companies (called through the API). */
@Controller('carriers')
export class CarriersController {
  constructor(private readonly carriers: CarriersService) {}

  @Get()
  list() {
    return this.carriers.list();
  }

  @Get(':code')
  get(@Param('code') code: string) {
    return this.carriers.get(code);
  }

  @Put(':code')
  upsert(@Param('code') code: string, @Body() dto: UpsertCarrierAccountDto) {
    return this.carriers.upsert(code, dto);
  }

  @Delete(':code')
  @HttpCode(204)
  remove(@Param('code') code: string) {
    return this.carriers.remove(code);
  }

  @Post(':code/test')
  @HttpCode(200)
  test(@Param('code') code: string) {
    return this.carriers.test(code);
  }
}
