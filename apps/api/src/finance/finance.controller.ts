import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  createInvoiceSchema,
  listInvoicesSchema,
  reasonSchema,
  recordPaymentSchema,
  updateInvoiceSchema,
  type CreateInvoiceDto,
  type ListInvoicesQuery,
  type ReasonDto,
  type RecordPaymentDto,
  type UpdateInvoiceDto,
} from './finance.schemas.js';
import { FinanceService } from './finance.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller()
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('invoices')
  @RequirePermissions('invoice:read')
  list(@Query(new ZodValidationPipe(listInvoicesSchema)) q: ListInvoicesQuery) {
    return this.finance.list(q);
  }

  @Post('invoices')
  @RequirePermissions('invoice:write')
  create(@Body(new ZodValidationPipe(createInvoiceSchema)) body: CreateInvoiceDto, @CurrentUser() user: AuthUser) {
    return this.finance.create(body, user);
  }

  @Get('invoices/:id')
  @RequirePermissions('invoice:read')
  get(@Param('id', id()) invoiceId: string) {
    return this.finance.get(invoiceId);
  }

  @Get('invoices/:id/pdf')
  @RequirePermissions('invoice:read')
  async pdf(@Param('id', id()) invoiceId: string, @Res() res: Response) {
    const { filename, buffer } = await this.finance.pdf(invoiceId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Patch('invoices/:id')
  @RequirePermissions('invoice:write')
  update(
    @Param('id', id()) invoiceId: string,
    @Body(new ZodValidationPipe(updateInvoiceSchema)) body: UpdateInvoiceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.finance.update(invoiceId, body, user);
  }

  @Post('invoices/:id/issue')
  @HttpCode(200)
  @RequirePermissions('invoice:write')
  issue(@Param('id', id()) invoiceId: string, @CurrentUser() user: AuthUser) {
    return this.finance.issue(invoiceId, user);
  }

  @Post('invoices/:id/void')
  @HttpCode(200)
  @RequirePermissions('invoice:write')
  void(
    @Param('id', id()) invoiceId: string,
    @Body(new ZodValidationPipe(reasonSchema)) body: ReasonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.finance.voidInvoice(invoiceId, body, user);
  }

  @Post('invoices/:id/payments')
  @RequirePermissions('payment:write')
  pay(
    @Param('id', id()) invoiceId: string,
    @Body(new ZodValidationPipe(recordPaymentSchema)) body: RecordPaymentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.finance.recordPayment(invoiceId, body, user);
  }

  @Post('payments/:id/reverse')
  @HttpCode(200)
  @RequirePermissions('payment:write')
  reverse(
    @Param('id', id()) paymentId: string,
    @Body(new ZodValidationPipe(reasonSchema)) body: ReasonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.finance.reversePayment(paymentId, body, user);
  }
}
