import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../../audit/audit.service.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RateLimiter } from '../../common/rate-limit.js';
import { AssistantTools } from './assistant.tools.js';
import { ASSISTANT_PLANNER, type AssistantPlanner, type AssistantTool, type ToolInfo } from './assistant.types.js';

export const askSchema = z.object({ question: z.string().trim().min(3, 'Ask a question').max(500) });
export type AskDto = z.infer<typeof askSchema>;

// The planner's answer is untrusted: it must be exactly { tool, input } or null, and the tool must be one this
// person is allowed to use. Anything else is treated as "no match".
const planSchema = z.object({ tool: z.string(), input: z.record(z.string(), z.unknown()).default({}) }).strict().nullable();

const HOURLY_LIMIT = 60;

@Injectable()
export class AssistantService {
  private readonly tools: AssistantTool[];

  constructor(
    toolbox: AssistantTools,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    @Inject(ASSISTANT_PLANNER) private readonly planner: AssistantPlanner,
  ) {
    this.tools = toolbox.all();
  }

  /** The tools this person may use, and nothing about the others. */
  allowedFor(user: AuthUser) {
    return this.tools.filter((t) => t.permissions.every((p) => user.permissions.includes(p)));
  }

  info(user: AuthUser): ToolInfo[] {
    return this.allowedFor(user).map(({ name, description, examples }) => ({ name, description, examples }));
  }

  async ask(dto: AskDto, user: AuthUser) {
    const wait = this.limiter.hit(`assistant:${user.id}`, HOURLY_LIMIT, 3_600_000);
    if (wait > 0) {
      throw new HttpException({ code: 'RATE_LIMITED', message: `Limit of ${HOURLY_LIMIT} questions per hour reached. Try again later.`, retryAfter: wait }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const allowed = this.allowedFor(user);
    const infos = this.info(user);
    const help = (message: string) => ({ answer: message, tool: null as string | null, rows: [] as Record<string, unknown>[], examples: infos.flatMap((i) => i.examples) });

    let raw: unknown = null;
    try {
      raw = await this.planner.plan(dto.question, infos);
    } catch {
      return help('The assistant could not be reached just now. Please try again.');
    }
    const plan = planSchema.safeParse(raw);
    const tool = plan.success && plan.data ? allowed.find((t) => t.name === plan.data!.tool) : undefined;
    if (!plan.success || !plan.data || !tool) {
      return help(infos.length === 0 ? 'There is nothing the assistant can look up for your role.' : 'I can only answer a few kinds of questions. Try one of the examples.');
    }
    const input = tool.input.safeParse(plan.data.input);
    if (!input.success) return help('I understood the topic but not the details. Please rephrase.');

    const result = await tool.run(input.data, user);
    // Audit says which tool ran, never the question or the data returned.
    await this.prisma.$transaction((tx) =>
      this.audit.record(tx, { userId: user.id, action: 'ASK', entity: 'Assistant', entityId: randomUUID(), after: { tool: tool.name, planner: this.planner.name, questionLength: dto.question.length } }),
    );
    return { answer: result.summary, tool: tool.name, rows: result.rows ?? [], examples: [] as string[] };
  }
}
