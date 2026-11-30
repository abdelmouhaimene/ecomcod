import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiErrorResponse } from '@repo/types';
import type { Request, Response } from 'express';
import {
  CarrierAuthError,
  CarrierError,
  CarrierNotSupportedError,
  CarrierRateLimitError,
  CarrierRequestError,
  CarrierWebhookSignatureError,
} from '../../providers/carrier-errors.js';

/** HTTP status the API receives for each kind of carrier failure. */
function carrierStatus(error: CarrierError): number {
  if (error instanceof CarrierNotSupportedError) return HttpStatus.NOT_IMPLEMENTED;
  if (error instanceof CarrierWebhookSignatureError) return HttpStatus.UNAUTHORIZED;
  if (error instanceof CarrierRequestError) return HttpStatus.UNPROCESSABLE_ENTITY;
  if (error instanceof CarrierAuthError) return HttpStatus.BAD_GATEWAY;
  if (error instanceof CarrierRateLimitError) return HttpStatus.TOO_MANY_REQUESTS;
  return HttpStatus.SERVICE_UNAVAILABLE;
}

/**
 * Same error shape as the API (`ApiErrorResponse`), plus translation of
 * carrier adapter errors into meaningful HTTP statuses.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status: number;
    let message: string;
    let error: string;

    if (exception instanceof CarrierError) {
      status = carrierStatus(exception);
      message = exception.message;
      error = exception.name;
      this.logger.warn(`${exception.name} [${exception.carrierCode}]: ${exception.message}`);
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const raw = exception.getResponse();
      const rawMessage =
        typeof raw === 'string' ? raw : ((raw as { message?: unknown })?.message ?? exception.message);
      message = Array.isArray(rawMessage) ? rawMessage.join(' ') : String(rawMessage);
      error = exception.name;
    } else {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      message = 'Internal server error';
      error = 'InternalServerError';
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    const body: ApiErrorResponse = {
      statusCode: status,
      message,
      error,
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    response.status(status).json(body);
  }
}
