import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { createSessionSchema } from '../sessions/sessions.schemas.js';

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optionalText = (max: number) =>
  z.preprocess(blankToNull, z.string().trim().max(max).nullable().optional());
const day = z.preprocess(blankToNull, z.iso.date('Use a real date as YYYY-MM-DD').nullable().optional());

const fields = {
  companyId: z.uuid(),
  courseId: z.uuid().nullable().optional(),
  topic: z.preprocess(blankToNull, z.string().trim().min(3).max(200).nullable().optional()),
  participantCount: z.number().int().min(1).max(1000),
  preferredStart: day,
  preferredEnd: day,
  deliveryMode: z.enum(['IN_PERSON', 'ONLINE']).default('IN_PERSON'),
  venue: optionalText(300),
  notes: optionalText(2000),
};

const datesOrdered = (v: { preferredStart?: string | null; preferredEnd?: string | null }) =>
  !v.preferredStart || !v.preferredEnd || v.preferredEnd >= v.preferredStart;
const datesMessage = { message: 'End date must not be before start date', path: ['preferredEnd'] };

export const createRequestSchema = z
  .object({ ...fields, source: z.enum(['MANUAL', 'AI_EMAIL']).default('MANUAL') })
  .refine((v) => !!v.courseId || !!v.topic, { message: 'Choose a course or describe the topic', path: ['topic'] })
  .refine(datesOrdered, datesMessage);
export type CreateRequestDto = z.infer<typeof createRequestSchema>;

export const updateRequestSchema = z
  .object({
    courseId: fields.courseId,
    topic: fields.topic,
    participantCount: fields.participantCount,
    preferredStart: fields.preferredStart,
    preferredEnd: fields.preferredEnd,
    deliveryMode: z.enum(['IN_PERSON', 'ONLINE']),
    venue: fields.venue,
    notes: fields.notes,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update')
  .refine(datesOrdered, datesMessage);
export type UpdateRequestDto = z.infer<typeof updateRequestSchema>;

export const REQUEST_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export const listRequestsSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(REQUEST_STATUSES).optional(),
  companyId: z.uuid().optional(),
});
export type ListRequestsQuery = z.infer<typeof listRequestsSchema>;

export const decisionSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    comment: z.preprocess(blankToNull, z.string().trim().max(1000).nullable().optional()),
  })
  .refine((v) => v.decision !== 'REJECTED' || !!v.comment, {
    message: 'Give a reason when rejecting',
    path: ['comment'],
  });
export type DecisionDto = z.infer<typeof decisionSchema>;

export const cancelRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(500),
});
export type CancelRequestDto = z.infer<typeof cancelRequestSchema>;

// Roles that may be named as approvers in the chain.
export const APPROVER_ROLES = ['OPERATIONS', 'MANAGER', 'ADMIN'] as const;

export const approvalConfigSchema = z.object({
  steps: z
    .array(z.object({ name: z.string().trim().min(2).max(100), roleName: z.enum(APPROVER_ROLES) }))
    .min(1, 'At least one approval step is required')
    .max(5, 'At most 5 steps'),
});
export type ApprovalConfigDto = z.infer<typeof approvalConfigSchema>;

// What a person adds when scheduling an approved request: the course, company, delivery mode and headcount come from the request.
export const createSessionFromRequestSchema = createSessionSchema.pick({
  startsAt: true, endsAt: true, venue: true, onlineUrl: true, capacity: true, trainerIds: true,
});
export type CreateSessionFromRequestDto = z.infer<typeof createSessionFromRequestSchema>;
