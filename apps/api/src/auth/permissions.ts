// Single source of truth for roles and permissions.
// Used by the seed script and (later) by guards and tests.

export const ROLE_NAMES = [
  'ADMIN',
  'OPERATIONS',
  'MANAGER',
  'FINANCE',
  'TRAINER',
] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

export const PERMISSIONS = [
  'user:manage',
  'dashboard:read',
  'company:read',
  'company:write',
  'participant:read',
  'participant:write',
  'course:read',
  'course:write',
  'session:read',
  'session:write',
  'enrolment:read',
  'enrolment:write',
  'approval:read',
  'approval:decide',
  'attendance:read',
  'attendance:write',
  'invoice:read',
  'invoice:write',
  'payment:write',
  'report:operations',
  'report:finance',
] as const;
export type PermissionKey = (typeof PERMISSIONS)[number];

const OPS_READ_WRITE: PermissionKey[] = [
  'company:read',
  'company:write',
  'participant:read',
  'participant:write',
  'course:read',
  'course:write',
  'session:read',
  'session:write',
  'enrolment:read',
  'enrolment:write',
];

export const ROLE_PERMISSIONS: Record<RoleName, readonly PermissionKey[]> = {
  ADMIN: PERMISSIONS,
  OPERATIONS: [
    ...OPS_READ_WRITE,
    'dashboard:read',
    'approval:read',
    'attendance:read',
    'attendance:write',
  ],
  MANAGER: [
    'dashboard:read',
    'company:read',
    'participant:read',
    'course:read',
    'session:read',
    'enrolment:read',
    'approval:read',
    'approval:decide',
    'report:operations',
  ],
  FINANCE: [
    'dashboard:read',
    'company:read',
    'invoice:read',
    'invoice:write',
    'payment:write',
    'report:finance',
  ],
  TRAINER: ['dashboard:read', 'session:read', 'attendance:read', 'attendance:write'],
};
