import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  availabilityQuerySchema,
  createTrainerSchema,
  listTrainersSchema,
  scheduleQuerySchema,
  unavailabilitySchema,
  updateTrainerSchema,
  type AvailabilityQuery,
  type CreateTrainerDto,
  type ListTrainersQuery,
  type ScheduleQuery,
  type UnavailabilityDto,
  type UpdateTrainerDto,
} from './trainers.schemas.js';
import { TrainersService } from './trainers.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller('trainers')
export class TrainersController {
  constructor(private readonly trainers: TrainersService) {}

  @Get()
  @RequirePermissions('trainer:read')
  list(@Query(new ZodValidationPipe(listTrainersSchema)) q: ListTrainersQuery) {
    return this.trainers.list(q);
  }

  @Post()
  @RequirePermissions('trainer:write')
  create(@Body(new ZodValidationPipe(createTrainerSchema)) body: CreateTrainerDto, @CurrentUser() user: AuthUser) {
    return this.trainers.create(body, user);
  }

  // Declared before ':id' routes. Trainers free for a time window (used when scheduling).
  @Get('available')
  @RequirePermissions('trainer:read')
  available(@Query(new ZodValidationPipe(availabilityQuerySchema)) q: AvailabilityQuery) {
    return this.trainers.findAvailable(q);
  }

  @Get(':id')
  @RequirePermissions('trainer:read')
  get(@Param('id', id()) trainerId: string) {
    return this.trainers.get(trainerId);
  }

  @Patch(':id')
  @RequirePermissions('trainer:write')
  update(
    @Param('id', id()) trainerId: string,
    @Body(new ZodValidationPipe(updateTrainerSchema)) body: UpdateTrainerDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trainers.update(trainerId, body, user);
  }

  @Get(':id/schedule')
  @RequirePermissions('trainer:read')
  schedule(@Param('id', id()) trainerId: string, @Query(new ZodValidationPipe(scheduleQuerySchema)) q: ScheduleQuery) {
    return this.trainers.schedule(trainerId, q);
  }

  @Post(':id/unavailability')
  @RequirePermissions('trainer:write')
  addUnavailability(
    @Param('id', id()) trainerId: string,
    @Body(new ZodValidationPipe(unavailabilitySchema)) body: UnavailabilityDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trainers.addUnavailability(trainerId, body, user);
  }

  @Delete(':id/unavailability/:unavailabilityId')
  @RequirePermissions('trainer:write')
  removeUnavailability(
    @Param('id', id()) trainerId: string,
    @Param('unavailabilityId', id()) unavailabilityId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trainers.removeUnavailability(trainerId, unavailabilityId, user);
  }
}
