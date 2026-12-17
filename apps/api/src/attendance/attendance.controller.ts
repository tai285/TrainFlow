import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { markAttendanceSchema, type MarkAttendanceDto } from './attendance.schemas.js';
import { AttendanceService } from './attendance.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller('sessions/:sessionId/attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get()
  @RequirePermissions('attendance:read')
  roster(@Param('sessionId', id()) sessionId: string, @CurrentUser() user: AuthUser) {
    return this.attendance.roster(sessionId, user);
  }

  @Put()
  @RequirePermissions('attendance:write')
  mark(
    @Param('sessionId', id()) sessionId: string,
    @Body(new ZodValidationPipe(markAttendanceSchema)) body: MarkAttendanceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attendance.mark(sessionId, body, user);
  }
}
