import { z } from 'zod';

export const ATTENDANCE_STATUSES = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'] as const;

export const markAttendanceSchema = z.object({
  records: z
    .array(
      z.object({
        enrolmentId: z.uuid(),
        status: z.enum(ATTENDANCE_STATUSES),
        note: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1)
    .max(1000),
});
export type MarkAttendanceDto = z.infer<typeof markAttendanceSchema>;
