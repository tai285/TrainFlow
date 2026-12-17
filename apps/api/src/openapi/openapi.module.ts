import { Module } from '@nestjs/common';
import { OpenApiController } from './openapi.controller.js';
import { appRoot, APP_ROOT } from './openapi.tokens.js';

@Module({ controllers: [OpenApiController], providers: [{ provide: APP_ROOT, useValue: appRoot }] })
export class OpenApiModule {}
