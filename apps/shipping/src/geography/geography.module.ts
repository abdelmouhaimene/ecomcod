import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CarriersModule } from '../carriers/carriers.module.js';
import { CarrierLocation } from './entities/carrier-location.entity.js';
import { GeographyController } from './geography.controller.js';
import { GeographyService } from './geography.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([CarrierLocation]), CarriersModule],
  controllers: [GeographyController],
  providers: [GeographyService],
  exports: [GeographyService],
})
export class GeographyModule {}
