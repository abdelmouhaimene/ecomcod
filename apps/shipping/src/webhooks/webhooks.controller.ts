import { All, Controller, Param, Req, Res, type RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../common/guards/public.decorator.js';
import { WebhooksService } from './webhooks.service.js';

/**
 * Public URL given to each carrier: `/v1/webhooks/<carrier>/<token>`.
 * GET is accepted too because some carriers verify the URL with a GET
 * handshake before sending POST notifications.
 */
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Public()
  @All(':carrierCode/:token')
  async receive(
    @Param('carrierCode') carrierCode: string,
    @Param('token') token: string,
    @Req() req: RawBodyRequest<Request>,
    @Res() res: Response,
  ): Promise<void> {
    const reply = await this.webhooks.handle(carrierCode, token, {
      method: req.method,
      headers: req.headers,
      query: req.query as Record<string, unknown>,
      body: req.body,
      rawBody: req.rawBody,
    });
    res.status(reply.status);
    if (typeof reply.body === 'string') res.type('text/plain').send(reply.body);
    else res.json(reply.body);
  }
}
