import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth.types.js';
import { CurrentUser, RequirePermissions } from '../../common/decorators.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { askSchema, AssistantService, type AskDto } from './assistant.service.js';

@Controller('ai/assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  // Which questions this person can ask (depends on their role).
  @Get('tools')
  @RequirePermissions('dashboard:read')
  tools(@CurrentUser() user: AuthUser) {
    return this.assistant.info(user);
  }

  @Post()
  @HttpCode(200)
  @RequirePermissions('dashboard:read')
  ask(@Body(new ZodValidationPipe(askSchema)) body: AskDto, @CurrentUser() user: AuthUser) {
    return this.assistant.ask(body, user);
  }
}
