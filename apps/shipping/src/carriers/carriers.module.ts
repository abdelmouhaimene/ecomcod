import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CarriersController } from './carriers.controller.js';
import { CarriersService } from './carriers.service.js';
import { CarrierAccount } from './entities/carrier-account.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([CarrierAccount])],
  controllers: [CarriersController],
  providers: [CarriersService],
  exports: [CarriersService],
})
export class CarriersModule {}
