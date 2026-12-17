import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  cancelEnrolmentSchema,
  createEnrolmentsSchema,
  listEnrolmentsSchema,
  type CancelEnrolmentDto,
  type CreateEnrolmentsDto,
  type ListEnrolmentsQuery,
} from './enrolments.schemas.js';
import { EnrolmentsService } from './enrolments.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller('enrolments')
export class EnrolmentsController {
  constructor(private readonly enrolments: EnrolmentsService) {}

  @Get()
  @RequirePermissions('enrolment:read')
  list(@Query(new ZodValidationPipe(listEnrolmentsSchema)) q: ListEnrolmentsQuery) {
    return this.enrolments.list(q);
  }

  @Post()
  @RequirePermissions('enrolment:write')
  create(@Body(new ZodValidationPipe(createEnrolmentsSchema)) body: CreateEnrolmentsDto, @CurrentUser() user: AuthUser) {
    return this.enrolments.create(body, user);
  }

  @Get(':id')
  @RequirePermissions('enrolment:read')
  get(@Param('id', id()) enrolmentId: string) {
    return this.enrolments.get(enrolmentId);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('enrolment:write')
  cancel(
    @Param('id', id()) enrolmentId: string,
    @Body(new ZodValidationPipe(cancelEnrolmentSchema)) body: CancelEnrolmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.enrolments.cancel(enrolmentId, body, user);
  }

  @Post(':id/promote')
  @HttpCode(200)
  @RequirePermissions('enrolment:write')
  promote(@Param('id', id()) enrolmentId: string, @CurrentUser() user: AuthUser) {
    return this.enrolments.promote(enrolmentId, user);
  }
}
