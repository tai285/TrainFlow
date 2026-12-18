import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators.js';
import { RateLimiter, tooManyRequests } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  listCertificatesSchema,
  revokeCertificateSchema,
  verificationCodeSchema,
  type ListCertificatesQuery,
  type RevokeCertificateDto,
} from './certificates.schemas.js';
import { CertificatesService } from './certificates.service.js';

const id = () => new ZodValidationPipe(z.uuid());

@Controller()
export class CertificatesController {
  constructor(
    private readonly certificates: CertificatesService,
    private readonly limiter: RateLimiter,
  ) {}

  @Post('sessions/:sessionId/certificates')
  @HttpCode(200)
  @RequirePermissions('certificate:write')
  issue(@Param('sessionId', id()) sessionId: string, @CurrentUser() user: AuthUser) {
    return this.certificates.issueForSession(sessionId, user);
  }

  @Get('certificates')
  @RequirePermissions('certificate:read')
  list(@Query(new ZodValidationPipe(listCertificatesSchema)) q: ListCertificatesQuery) {
    return this.certificates.list(q);
  }

  @Get('certificates/:id')
  @RequirePermissions('certificate:read')
  get(@Param('id', id()) certId: string) {
    return this.certificates.get(certId);
  }

  @Get('certificates/:id/pdf')
  @RequirePermissions('certificate:read')
  async pdf(@Param('id', id()) certId: string, @Res() res: Response) {
    const base = process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000';
    const { filename, buffer } = await this.certificates.pdf(certId, base);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Post('certificates/:id/revoke')
  @HttpCode(200)
  @RequirePermissions('certificate:write')
  revoke(
    @Param('id', id()) certId: string,
    @Body(new ZodValidationPipe(revokeCertificateSchema)) body: RevokeCertificateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.certificates.revoke(certId, body, user);
  }

  @Public()
  @Get('verify/:code')
  verify(@Param('code', new ZodValidationPipe(verificationCodeSchema)) code: string, @Req() req: Request) {
    // Public and unauthenticated, so it is limited per address to make guessing codes impractical.
    const wait = this.limiter.hit(`verify:${req.ip ?? 'unknown'}`, 60, 60_000);
    if (wait > 0) throw tooManyRequests(wait);
    return this.certificates.verify(code);
  }
}
