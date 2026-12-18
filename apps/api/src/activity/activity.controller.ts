import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { activityQuerySchema, type ActivityQuery } from './activity.schemas.js';
import { ActivityService } from './activity.service.js';

@Controller('activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  // Who did what, newest first. Read from MongoDB; the audit log in Postgres remains the record of truth.
  @Get()
  @RequirePermissions('activity:read')
  list(@Query(new ZodValidationPipe(activityQuerySchema)) q: ActivityQuery) {
    return this.activity.list(q);
  }
}
