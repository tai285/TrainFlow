import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { RequestsModule } from '../requests/requests.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { AssistantController } from './assistant/assistant.controller.js';
import { AssistantService } from './assistant/assistant.service.js';
import { AssistantTools } from './assistant/assistant.tools.js';
import { ASSISTANT_PLANNER } from './assistant/assistant.types.js';
import { MockPlanner } from './assistant/mock-planner.js';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import { AI_PROVIDER } from './ai.types.js';
import { MockAiProvider } from './mock-ai.provider.js';

// Only the offline mock exists today. A real provider is added by binding another class to AI_PROVIDER
// (chosen from validated configuration); nothing else in the app changes.
@Module({
  imports: [RequestsModule, SessionsModule, FinanceModule, ReportsModule],
  controllers: [AiController, AssistantController],
  providers: [
    AiService, MockAiProvider, { provide: AI_PROVIDER, useExisting: MockAiProvider },
    AssistantService, AssistantTools, MockPlanner, { provide: ASSISTANT_PLANNER, useExisting: MockPlanner },
  ],
})
export class AiModule {}
