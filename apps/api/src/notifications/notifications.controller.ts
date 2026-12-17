import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators.js';
import { paginationSchema } from '../common/pagination.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { NotificationsService } from './notifications.service.js';

const listSchema = paginationSchema.extend({ unread: z.enum(['true']).optional().transform((v) => v === 'true') });
type ListQuery = z.output<typeof listSchema>;

// Every signed-in user has their own notifications; no extra permission is needed.
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listSchema)) q: ListQuery, @CurrentUser() user: AuthUser) {
    return this.notifications.list(user, q);
  }

  @Get('unread-count')
  unread(@CurrentUser() user: AuthUser) {
    return this.notifications.unreadCount(user);
  }

  @Post('read-all')
  @HttpCode(200)
  readAll(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user);
  }

  @Post(':id/read')
  @HttpCode(200)
  read(@Param('id', new ZodValidationPipe(z.uuid())) id: string, @CurrentUser() user: AuthUser) {
    return this.notifications.markRead(user, id);
  }
}
