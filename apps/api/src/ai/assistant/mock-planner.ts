import { Injectable } from '@nestjs/common';
import type { AssistantPlanner, ToolInfo } from './assistant.types.js';

/**
 * Offline keyword router standing in for a language model. Given a question it names one tool and its input.
 * It can only pick from the tools it is shown, and the service re-checks that anyway.
 */
@Injectable()
export class MockPlanner implements AssistantPlanner {
  readonly name = 'mock-keywords-v1';

  plan(question: string, tools: ToolInfo[]): Promise<unknown> {
    const q = question.toLowerCase();
    const has = (name: string) => tools.some((t) => t.name === name);
    const pick = (tool: string, input: Record<string, unknown> = {}) => (has(tool) ? { tool, input } : null);

    const ses = question.match(/\bSES-\d{4,}\b/i)?.[0].toUpperCase();
    if (ses && /seat|full|waitlist|capacity|space|left|enrol/.test(q)) return Promise.resolve(pick('session_seats', { reference: ses }));
    if (/overdue|late payment|unpaid|outstanding|owe/.test(q)) return Promise.resolve(pick('list_overdue_invoices'));
    if (/approv|waiting for me|my queue/.test(q)) return Promise.resolve(pick('pending_approvals'));
    if (/revenue|invoiced|income|cash|received|payments? (this|last)/.test(q)) return Promise.resolve(pick('revenue_summary'));
    if (/attendance/.test(q)) return Promise.resolve(pick('attendance_rate'));
    if (/upcoming|next|coming|schedule|this week|this month|sessions?/.test(q) && /session|class|training|course|schedule|week|month|days?/.test(q)) {
      const days = Number(q.match(/next\s+(\d{1,3})\s+days?/)?.[1] ?? (/month/.test(q) ? 30 : /week/.test(q) ? 7 : 14));
      return Promise.resolve(pick('upcoming_sessions', { days }));
    }
    const company = question.match(/([A-Z][\w&.'-]*(?:\s+[A-Z&][\w&.'-]*){0,5}\s+(?:Sdn\.?\s*Bhd\.?|Berhad|Bhd|Ltd|Inc))/)?.[1];
    if (company) return Promise.resolve(pick('company_summary', { name: company }));
    return Promise.resolve(null);
  }
}
