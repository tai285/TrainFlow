import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CurrentUser, Public } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AuthService } from './auth.service.js';
import { SESSION_COOKIE, type AuthUser } from './auth.types.js';

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(256),
});
type LoginBody = z.infer<typeof loginSchema>;

const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(256), newPassword: z.string().min(12, 'Use at least 12 characters').max(128) })
  .refine((v) => v.currentPassword !== v.newPassword, { message: 'Choose a different password', path: ['newPassword'] });
type ChangePasswordBody = z.infer<typeof changePasswordSchema>;

const cookieOptions = () => ({
  httpOnly: true, // JavaScript in the page can never read it (XSS protection)
  sameSite: 'lax' as const, // not sent on cross-site POSTs (CSRF protection)
  secure: process.env.NODE_ENV === 'production',
  path: '/',
});

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginBody,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, expiresAt, user } = await this.auth.login(body.email, body.password);
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), expires: expiresAt });
    return user;
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
    if (token) await this.auth.logout(token);
    res.clearCookie(SESSION_COOKIE, cookieOptions());
    return { loggedOut: true };
  }

  @Post('change-password')
  @HttpCode(200)
  async changePassword(
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordBody,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE] ?? '';
    await this.auth.changePassword(user.id, token, body.currentPassword, body.newPassword);
    return { changed: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
