import { Controller, Get, Inject } from '@nestjs/common';
import { APP_ROOT } from './openapi.tokens.js';
import type { INestApplication } from '@nestjs/common';
import { buildOpenApi } from './openapi.js';

// Signed-in users only: the route list is useful to an attacker, so it is not public.
@Controller('openapi.json')
export class OpenApiController {
  private cached: unknown;
  constructor(@Inject(APP_ROOT) private readonly root: { app: INestApplication | null }) {}

  @Get()
  get() {
    if (!this.root.app) return { error: 'not ready' };
    this.cached ??= buildOpenApi(this.root.app, { title: 'TrainFlow API', version: '1.0.0' });
    return this.cached;
  }
}
