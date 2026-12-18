import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  createParticipantSchema,
  duplicateCheckSchema,
  listParticipantsSchema,
  updateParticipantSchema,
  type CreateParticipantDto,
  type DuplicateCheckDto,
  type ListParticipantsQuery,
  type UpdateParticipantDto,
} from './participants.schemas.js';
import { ParticipantsService } from './participants.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller('participants')
export class ParticipantsController {
  constructor(private readonly participants: ParticipantsService) {}

  @Get()
  @RequirePermissions('participant:read')
  list(@Query(new ZodValidationPipe(listParticipantsSchema)) q: ListParticipantsQuery) {
    return this.participants.list(q);
  }

  @Post()
  @RequirePermissions('participant:write')
  create(@Body(new ZodValidationPipe(createParticipantSchema)) body: CreateParticipantDto, @CurrentUser() user: AuthUser) {
    return this.participants.create(body, user);
  }

  // Declared before ':id' so "check-duplicates" is not parsed as an id.
  @Post('check-duplicates')
  @HttpCode(200)
  @RequirePermissions('participant:read')
  checkDuplicates(@Body(new ZodValidationPipe(duplicateCheckSchema)) body: DuplicateCheckDto) {
    return this.participants.findPossibleDuplicates(body);
  }

  @Get(':id')
  @RequirePermissions('participant:read')
  get(@Param('id', id()) participantId: string) {
    return this.participants.get(participantId);
  }

  @Patch(':id')
  @RequirePermissions('participant:write')
  update(
    @Param('id', id()) participantId: string,
    @Body(new ZodValidationPipe(updateParticipantSchema)) body: UpdateParticipantDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.participants.update(participantId, body, user);
  }
}
