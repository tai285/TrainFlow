import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  approvalConfigSchema,
  cancelRequestSchema,
  createRequestSchema,
  createSessionFromRequestSchema,
  decisionSchema,
  listRequestsSchema,
  updateRequestSchema,
  type ApprovalConfigDto,
  type CancelRequestDto,
  type CreateRequestDto,
  type CreateSessionFromRequestDto,
  type DecisionDto,
  type ListRequestsQuery,
  type UpdateRequestDto,
} from './requests.schemas.js';
import { RequestsService } from './requests.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller()
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Get('training-requests')
  @RequirePermissions('request:read')
  list(@Query(new ZodValidationPipe(listRequestsSchema)) q: ListRequestsQuery) {
    return this.requests.list(q);
  }

  @Post('training-requests')
  @RequirePermissions('request:write')
  create(@Body(new ZodValidationPipe(createRequestSchema)) body: CreateRequestDto, @CurrentUser() user: AuthUser) {
    return this.requests.create(body, user);
  }

  // The approver's inbox. Declared before ':id' so "pending-approval" is not read as an id.
  @Get('training-requests/pending-approval')
  @RequirePermissions('approval:read')
  pending(@CurrentUser() user: AuthUser) {
    return this.requests.pendingFor(user);
  }

  @Get('training-requests/:id')
  @RequirePermissions('request:read')
  get(@Param('id', id()) requestId: string, @CurrentUser() user: AuthUser) {
    return this.requests.get(requestId, user);
  }

  // Needs both permissions: it creates a session on behalf of the request.
  @Post('training-requests/:id/create-session')
  @RequirePermissions('request:write', 'session:write')
  createSession(
    @Param('id', id()) requestId: string,
    @Body(new ZodValidationPipe(createSessionFromRequestSchema)) body: CreateSessionFromRequestDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.requests.createSession(requestId, body, user);
  }

  @Get('training-requests/:id/history')
  @RequirePermissions('request:read')
  history(@Param('id', id()) requestId: string) {
    return this.requests.history(requestId);
  }

  @Patch('training-requests/:id')
  @RequirePermissions('request:write')
  update(
    @Param('id', id()) requestId: string,
    @Body(new ZodValidationPipe(updateRequestSchema)) body: UpdateRequestDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.requests.update(requestId, body, user);
  }

  @Post('training-requests/:id/submit')
  @HttpCode(200)
  @RequirePermissions('request:write')
  submit(@Param('id', id()) requestId: string, @CurrentUser() user: AuthUser) {
    return this.requests.submit(requestId, user);
  }

  @Post('training-requests/:id/decision')
  @HttpCode(200)
  @RequirePermissions('approval:decide')
  decide(
    @Param('id', id()) requestId: string,
    @Body(new ZodValidationPipe(decisionSchema)) body: DecisionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.requests.decide(requestId, body, user);
  }

  @Post('training-requests/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('request:write')
  cancel(
    @Param('id', id()) requestId: string,
    @Body(new ZodValidationPipe(cancelRequestSchema)) body: CancelRequestDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.requests.cancel(requestId, body, user);
  }

  @Get('approval-config')
  @RequirePermissions('approval:read')
  getConfig() {
    return this.requests.getConfig();
  }

  @Put('approval-config')
  @RequirePermissions('approval:configure')
  setConfig(@Body(new ZodValidationPipe(approvalConfigSchema)) body: ApprovalConfigDto, @CurrentUser() user: AuthUser) {
    return this.requests.setConfig(body, user);
  }
}
