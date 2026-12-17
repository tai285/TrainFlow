import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  assignTrainerSchema,
  changeStatusSchema,
  createSessionSchema,
  listSessionsSchema,
  updateSessionSchema,
  type AssignTrainerDto,
  type ChangeStatusDto,
  type CreateSessionDto,
  type ListSessionsQuery,
  type UpdateSessionDto,
} from './sessions.schemas.js';
import { SessionsService } from './sessions.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get()
  @RequirePermissions('session:read')
  list(@Query(new ZodValidationPipe(listSessionsSchema)) q: ListSessionsQuery, @CurrentUser() user: AuthUser) {
    return this.sessions.list(q, user);
  }

  @Post()
  @RequirePermissions('session:write')
  create(@Body(new ZodValidationPipe(createSessionSchema)) body: CreateSessionDto, @CurrentUser() user: AuthUser) {
    return this.sessions.create(body, user);
  }

  @Get(':id')
  @RequirePermissions('session:read')
  get(@Param('id', id()) sessionId: string, @CurrentUser() user: AuthUser) {
    return this.sessions.get(sessionId, user);
  }

  @Patch(':id')
  @RequirePermissions('session:write')
  update(
    @Param('id', id()) sessionId: string,
    @Body(new ZodValidationPipe(updateSessionSchema)) body: UpdateSessionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sessions.update(sessionId, body, user);
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermissions('session:write')
  changeStatus(
    @Param('id', id()) sessionId: string,
    @Body(new ZodValidationPipe(changeStatusSchema)) body: ChangeStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sessions.changeStatus(sessionId, body, user);
  }

  @Post(':id/trainers')
  @RequirePermissions('session:write')
  assignTrainer(
    @Param('id', id()) sessionId: string,
    @Body(new ZodValidationPipe(assignTrainerSchema)) body: AssignTrainerDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sessions.assignTrainer(sessionId, body, user);
  }

  @Delete(':id/trainers/:trainerId')
  @RequirePermissions('session:write')
  removeTrainer(
    @Param('id', id()) sessionId: string,
    @Param('trainerId', id()) trainerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sessions.removeTrainer(sessionId, trainerId, user);
  }
}
