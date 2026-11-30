import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CreateShipmentDto } from './dto/create-shipment.dto.js';
import { ShipmentsService } from './shipments.service.js';

@Controller('shipments')
export class ShipmentsController {
  constructor(private readonly shipments: ShipmentsService) {}

  @Post()
  create(@Body() dto: CreateShipmentDto) {
    return this.shipments.create(dto);
  }

  @Get()
  listByOrder(@Query('orderId', new ParseUUIDPipe()) orderId: string) {
    return this.shipments.listByOrder(orderId);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.shipments.get(id);
  }

  @Post(':id/submit')
  @HttpCode(200)
  submit(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.shipments.submit(id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.shipments.cancel(id);
  }

  @Post(':id/refresh')
  @HttpCode(200)
  refresh(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.shipments.refresh(id);
  }

  /** Redirect-free: returns `{ url }` or streams the PDF. */
  @Get(':id/label')
  async label(@Param('id', new ParseUUIDPipe()) id: string, @Res() res: Response) {
    const label = await this.shipments.label(id);
    if (label.kind === 'url') {
      res.json({ url: label.url });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="label-${id}.pdf"`);
    res.send(label.data);
  }
}
