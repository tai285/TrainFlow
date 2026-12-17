import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  acceptExtractionSchema, createExtractionSchema, listExtractionsSchema, rejectExtractionSchema,
  type AcceptExtractionDto, type CreateExtractionDto, type ListExtractionsQuery, type RejectExtractionDto,
} from './ai.schemas.js';
import { AiService } from './ai.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller('ai/email-extractions')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get()
  @RequirePermissions('request:read')
  list(@Query(new ZodValidationPipe(listExtractionsSchema)) q: ListExtractionsQuery) {
    return this.ai.list(q);
  }

  @Post()
  @RequirePermissions('request:write')
  extract(@Body(new ZodValidationPipe(createExtractionSchema)) body: CreateExtractionDto, @CurrentUser() user: AuthUser) {
    return this.ai.extract(body, user);
  }

  @Get(':id')
  @RequirePermissions('request:read')
  get(@Param('id', id()) extractionId: string) {
    return this.ai.get(extractionId);
  }

  @Post(':id/accept')
  @HttpCode(200)
  @RequirePermissions('request:write')
  accept(@Param('id', id()) extractionId: string, @Body(new ZodValidationPipe(acceptExtractionSchema)) body: AcceptExtractionDto, @CurrentUser() user: AuthUser) {
    return this.ai.accept(extractionId, body, user);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('request:write')
  reject(@Param('id', id()) extractionId: string, @Body(new ZodValidationPipe(rejectExtractionSchema)) body: RejectExtractionDto, @CurrentUser() user: AuthUser) {
    return this.ai.reject(extractionId, body, user);
  }
}
