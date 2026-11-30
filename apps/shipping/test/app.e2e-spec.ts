import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { InternalApiKeyGuard } from '../src/common/guards/internal-api-key.guard.js';
import { HealthController } from '../src/health/health.controller.js';
import { WebhooksController } from '../src/webhooks/webhooks.controller.js';
import { WebhooksService } from '../src/webhooks/webhooks.service.js';

const KEY = 'k'.repeat(40);

@Controller('carriers')
class FakeCarriersController {
  @Get()
  list() {
    return [];
  }
}

/** HTTP surface without a database: auth rules and webhook routing. */
describe('shipping HTTP surface (e2e)', () => {
  let app: INestApplication;
  const handle = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, load: [() => ({ INTERNAL_API_KEY: KEY })] })],
      controllers: [HealthController, FakeCarriersController, WebhooksController],
      providers: [
        { provide: APP_GUARD, useClass: InternalApiKeyGuard },
        { provide: WebhooksService, useValue: { handle } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
  });

  afterAll(() => app.close());

  it('keeps health public', () => request(app.getHttpServer()).get('/health').expect(200));

  it('requires the internal key on internal routes', async () => {
    await request(app.getHttpServer()).get('/carriers').expect(401);
    await request(app.getHttpServer()).get('/carriers').set('x-internal-api-key', 'wrong').expect(401);
    await request(app.getHttpServer()).get('/carriers').set('x-internal-api-key', KEY).expect(200);
  });

  it('routes webhooks without the internal key and returns the adapter reply', async () => {
    handle.mockResolvedValueOnce({ status: 200, body: 'challenge-123' });
    const response = await request(app.getHttpServer())
      .get('/webhooks/yalidine/token123?crc_token=challenge-123')
      .expect(200);
    expect(response.text).toBe('challenge-123');

    handle.mockResolvedValueOnce({ status: 200, body: { received: true } });
    await request(app.getHttpServer())
      .post('/webhooks/yalidine/token123')
      .send({ type: 'parcel_status_updated' })
      .expect(200, { received: true });

    expect(handle).toHaveBeenLastCalledWith(
      'yalidine',
      'token123',
      expect.objectContaining({ method: 'POST', body: { type: 'parcel_status_updated' } }),
    );
    const lastRequest = handle.mock.calls.at(-1)?.[2] as { rawBody?: Buffer };
    expect(lastRequest.rawBody?.toString()).toBe('{"type":"parcel_status_updated"}');
  });
});
