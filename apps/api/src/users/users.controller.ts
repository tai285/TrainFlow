import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  createUserSchema, listUsersSchema, updateUserSchema,
  type CreateUserDto, type ListUsersQuery, type UpdateUserDto,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller('users')
@RequirePermissions('user:manage')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listUsersSchema)) q: ListUsersQuery) {
    return this.users.list(q);
  }

  @Post()
  create(@Body(new ZodValidationPipe(createUserSchema)) body: CreateUserDto, @CurrentUser() actor: AuthUser) {
    return this.users.create(body, actor);
  }

  @Get(':id')
  get(@Param('id', id()) userId: string) {
    return this.users.get(userId);
  }

  @Patch(':id')
  update(@Param('id', id()) userId: string, @Body(new ZodValidationPipe(updateUserSchema)) body: UpdateUserDto, @CurrentUser() actor: AuthUser) {
    return this.users.update(userId, body, actor);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  deactivate(@Param('id', id()) userId: string, @CurrentUser() actor: AuthUser) {
    return this.users.setActive(userId, false, actor);
  }

  @Post(':id/activate')
  @HttpCode(200)
  activate(@Param('id', id()) userId: string, @CurrentUser() actor: AuthUser) {
    return this.users.setActive(userId, true, actor);
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  resetPassword(@Param('id', id()) userId: string, @CurrentUser() actor: AuthUser) {
    return this.users.resetPassword(userId, actor);
  }
}
