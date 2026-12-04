import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { applyEnvProxy } from './common/http-proxy.js';
import { securityHeaders } from './common/security-headers.js';

async function bootstrap() {
  // rawBody lets webhook handlers verify carrier signatures over the exact bytes.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  // .env files are loaded now; use the proxy if one is set and reachable.
  await applyEnvProxy();

  app.disable('x-powered-by');
  app.use(securityHeaders);

  // Carriers post both JSON and form-encoded webhooks.
  app.useBodyParser('urlencoded', { extended: true });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3003);
}
await bootstrap();
