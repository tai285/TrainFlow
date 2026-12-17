import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
// z.iso.date checks the calendar (31 February is refused); a bare regex plus Date.parse would roll it into March.
const day = z.iso.date();

// The ONLY shape an AI provider may return. `.strict()` rejects any extra key, so a provider (or a prompt-injected
// model) cannot smuggle in fields such as a company id, a status or an approval. Every field may be null = "not found".
export const extractedRequestSchema = z
  .object({
    companyName: text(200).nullable(),
    contactEmail: z.email().max(254).nullable(),
    courseName: text(200).nullable(),
    topic: text(200).nullable(),
    participantCount: z.number().int().min(1).max(1000).nullable(),
    preferredStart: day.nullable(),
    preferredEnd: day.nullable(),
    deliveryMode: z.enum(['IN_PERSON', 'ONLINE']).nullable(),
    venue: text(300).nullable(),
    notes: text(2000).nullable(),
    confidence: z.number().min(0).max(1),
  })
  .strict();
export type ExtractedRequest = z.infer<typeof extractedRequestSchema>;

export interface ExtractionContext {
  /** Names of active catalogue courses, so a provider can recognise them. */
  courseNames: string[];
}

// A provider turns untrusted email text into a *proposal*. It has no tools, no database access and no way to act.
export interface AiProvider {
  readonly name: string;
  extract(emailText: string, ctx: ExtractionContext): Promise<unknown>;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');
