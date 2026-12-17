import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  contactSchema,
  createCompanySchema,
  listCompaniesSchema,
  updateCompanySchema,
  updateContactSchema,
  uuidParam,
  type ContactDto,
  type CreateCompanyDto,
  type ListCompaniesQuery,
  type UpdateCompanyDto,
  type UpdateContactDto,
} from './companies.schemas.js';
import { CompaniesService } from './companies.service.js';

const id = () => new ZodValidationPipe(uuidParam);

// Controllers stay thin: validate -> check permission -> call the service.
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  @RequirePermissions('company:read')
  list(@Query(new ZodValidationPipe(listCompaniesSchema)) query: ListCompaniesQuery) {
    return this.companies.list(query);
  }

  @Post()
  @RequirePermissions('company:write')
  create(@Body(new ZodValidationPipe(createCompanySchema)) body: CreateCompanyDto, @CurrentUser() user: AuthUser) {
    return this.companies.create(body, user);
  }

  @Get(':id')
  @RequirePermissions('company:read')
  get(@Param('id', id()) companyId: string) {
    return this.companies.get(companyId);
  }

  @Patch(':id')
  @RequirePermissions('company:write')
  update(
    @Param('id', id()) companyId: string,
    @Body(new ZodValidationPipe(updateCompanySchema)) body: UpdateCompanyDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.companies.update(companyId, body, user);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermissions('company:write')
  archive(@Param('id', id()) companyId: string, @CurrentUser() user: AuthUser) {
    return this.companies.archive(companyId, user);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermissions('company:write')
  restore(@Param('id', id()) companyId: string, @CurrentUser() user: AuthUser) {
    return this.companies.restore(companyId, user);
  }

  @Get(':id/history')
  @RequirePermissions('company:read')
  history(@Param('id', id()) companyId: string) {
    return this.companies.history(companyId);
  }

  @Post(':id/contacts')
  @RequirePermissions('company:write')
  addContact(
    @Param('id', id()) companyId: string,
    @Body(new ZodValidationPipe(contactSchema)) body: ContactDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.companies.addContact(companyId, body, user);
  }

  @Patch(':id/contacts/:contactId')
  @RequirePermissions('company:write')
  updateContact(
    @Param('id', id()) companyId: string,
    @Param('contactId', id()) contactId: string,
    @Body(new ZodValidationPipe(updateContactSchema)) body: UpdateContactDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.companies.updateContact(companyId, contactId, body, user);
  }

  @Delete(':id/contacts/:contactId')
  @RequirePermissions('company:write')
  removeContact(
    @Param('id', id()) companyId: string,
    @Param('contactId', id()) contactId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.companies.removeContact(companyId, contactId, user);
  }
}
