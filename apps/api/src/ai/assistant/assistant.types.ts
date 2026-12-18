import type { ZodType } from 'zod';
import type { PermissionKey } from '../../auth/permissions.js';
import type { AuthUser } from '../../auth/auth.types.js';

export interface ToolResult {
  /** One or two plain sentences built from the data by the tool itself. */
  summary: string;
  rows?: Record<string, string | number | null>[];
}

// A tool is a read-only, named business question. It declares the permissions it needs; the assistant never offers a
// tool the signed-in person could not use directly, and every tool reads through the same services the screens use.
export interface AssistantTool<I = unknown> {
  readonly name: string;
  readonly description: string;
  readonly examples: string[];
  readonly permissions: PermissionKey[];
  readonly input: ZodType<I>;
  run(input: I, user: AuthUser): Promise<ToolResult>;
}

export interface ToolInfo {
  name: string;
  description: string;
  examples: string[];
}

/** Turns a question into a tool choice. It sees only the tools this person may use, and its answer is untrusted. */
export interface AssistantPlanner {
  readonly name: string;
  plan(question: string, tools: ToolInfo[]): Promise<unknown>;
}

export const ASSISTANT_PLANNER = Symbol('ASSISTANT_PLANNER');
