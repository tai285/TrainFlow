import { z } from 'zod';
import { paginationSchema } from '../common/pagination.js';
import { ROLE_NAMES } from '../auth/permissions.js';

const role = z.enum(ROLE_NAMES);

export const createUserSchema = z.object({
  email: z.email().max(254),
  fullName: z.string().trim().min(2).max(120),
  role,
});
export type CreateUserDto = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({ fullName: z.string().trim().min(2).max(120), role })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateUserDto = z.infer<typeof updateUserSchema>;

export const listUsersSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  role: role.optional(),
  status: z.enum(['active', 'inactive']).optional(),
});
export type ListUsersQuery = z.infer<typeof listUsersSchema>;
