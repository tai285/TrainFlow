import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RequirePermissions } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { rangeSchema, type RangeQuery } from './reports.schemas.js';
import { ReportsService } from './reports.service.js';

const range = () => new ZodValidationPipe(rangeSchema);

function sendCsv(res: Response, filename: string, body: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(body);
}

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('operations')
  @RequirePermissions('report:operations')
  operations(@Query(range()) q: RangeQuery) {
    return this.reports.operations(q);
  }

  @Get('finance')
  @RequirePermissions('report:finance')
  finance(@Query(range()) q: RangeQuery) {
    return this.reports.finance(q);
  }

  @Get('sessions.csv')
  @RequirePermissions('report:operations')
  async sessionsCsv(@Query(range()) q: RangeQuery, @Res() res: Response) {
    sendCsv(res, 'sessions.csv', await this.reports.sessionsCsv(q));
  }

  @Get('invoices.csv')
  @RequirePermissions('report:finance')
  async invoicesCsv(@Query(range()) q: RangeQuery, @Res() res: Response) {
    sendCsv(res, 'invoices.csv', await this.reports.invoicesCsv(q));
  }
}
