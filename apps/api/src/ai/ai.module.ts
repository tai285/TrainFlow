import { Module } from '@nestjs/common';
import { RequestsModule } from '../requests/requests.module.js';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import { AI_PROVIDER } from './ai.types.js';
import { MockAiProvider } from './mock-ai.provider.js';

// Only the offline mock exists today. A real provider is added by binding another class to AI_PROVIDER
// (chosen from validated configuration); nothing else in the app changes.
@Module({
  imports: [RequestsModule],
  controllers: [AiController],
  providers: [AiService, MockAiProvider, { provide: AI_PROVIDER, useExisting: MockAiProvider }],
})
export class AiModule {}
