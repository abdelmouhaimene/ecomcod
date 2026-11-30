import { Module } from '@nestjs/common';
import { CarriersModule } from '../carriers/carriers.module.js';
import { GeographyModule } from '../geography/geography.module.js';
import { QuotesController } from './quotes.controller.js';
import { QuotesService } from './quotes.service.js';

@Module({
  imports: [CarriersModule, GeographyModule],
  controllers: [QuotesController],
  providers: [QuotesService],
  exports: [QuotesService],
})
export class QuotesModule {}
