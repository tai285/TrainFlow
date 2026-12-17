import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  categorySchema,
  createCourseSchema,
  listCoursesSchema,
  updateCourseSchema,
  type CategoryDto,
  type CreateCourseDto,
  type ListCoursesQuery,
  type UpdateCourseDto,
} from './courses.schemas.js';
import { CoursesService } from './courses.service.js';
import { z } from 'zod';

const id = () => new ZodValidationPipe(z.uuid());

@Controller()
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  @Get('courses')
  @RequirePermissions('course:read')
  list(@Query(new ZodValidationPipe(listCoursesSchema)) q: ListCoursesQuery) {
    return this.courses.list(q);
  }

  @Post('courses')
  @RequirePermissions('course:write')
  create(@Body(new ZodValidationPipe(createCourseSchema)) body: CreateCourseDto, @CurrentUser() user: AuthUser) {
    return this.courses.create(body, user);
  }

  @Get('courses/:id')
  @RequirePermissions('course:read')
  get(@Param('id', id()) courseId: string) {
    return this.courses.get(courseId);
  }

  @Patch('courses/:id')
  @RequirePermissions('course:write')
  update(
    @Param('id', id()) courseId: string,
    @Body(new ZodValidationPipe(updateCourseSchema)) body: UpdateCourseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses.update(courseId, body, user);
  }

  @Post('courses/:id/archive')
  @HttpCode(200)
  @RequirePermissions('course:write')
  archive(@Param('id', id()) courseId: string, @CurrentUser() user: AuthUser) {
    return this.courses.archive(courseId, user);
  }

  @Post('courses/:id/restore')
  @HttpCode(200)
  @RequirePermissions('course:write')
  restore(@Param('id', id()) courseId: string, @CurrentUser() user: AuthUser) {
    return this.courses.restore(courseId, user);
  }

  @Get('course-categories')
  @RequirePermissions('course:read')
  categories() {
    return this.courses.listCategories();
  }

  @Post('course-categories')
  @RequirePermissions('course:write')
  createCategory(@Body(new ZodValidationPipe(categorySchema)) body: CategoryDto, @CurrentUser() user: AuthUser) {
    return this.courses.createCategory(body, user);
  }
}
