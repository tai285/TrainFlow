// Single source of truth for roles and permissions.
// Used by the seed script and (later) by guards and tests.

export const ROLE_NAMES = [
  'SUPER_ADMIN',
  'ADMIN',
  'OPERATIONS',
  'MANAGER',
  'FINANCE',
  'TRAINER',
] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

export const PERMISSIONS = [
  'system:manage',
  'user:manage',
  'dashboard:read',
  'company:read',
  'company:write',
  'participant:read',
  'participant:write',
  'course:read',
  'course:write',
  'trainer:read',
  'trainer:write',
  'session:read',
  'session:write',
  'enrolment:read',
  'enrolment:write',
  'request:read',
  'request:write',
  'approval:read',
  'approval:decide',
  'approval:configure',
  'attendance:read',
  'attendance:write',
  'certificate:read',
  'certificate:write',
  'invoice:read',
  'invoice:write',
  'payment:write',
  'report:operations',
  'report:finance',
  'activity:read',
] as const;
export type PermissionKey = (typeof PERMISSIONS)[number];

const OPS_READ_WRITE: PermissionKey[] = [
  'company:read',
  'company:write',
  'participant:read',
  'participant:write',
  'course:read',
  'course:write',
  'trainer:read',
  'trainer:write',
  'session:read',
  'session:write',
  'enrolment:read',
  'enrolment:write',
];

export const ROLE_PERMISSIONS: Record<RoleName, readonly PermissionKey[]> = {
  SUPER_ADMIN: PERMISSIONS,
  // Administrators run the business but cannot change system-level settings.
  ADMIN: PERMISSIONS.filter((p) => p !== 'system:manage'),
  OPERATIONS: [
    ...OPS_READ_WRITE,
    'dashboard:read',
    'request:read',
    'request:write',
    'approval:read',
    'approval:decide',
    'attendance:read',
    'attendance:write',
    'certificate:read',
    'certificate:write',
  ],
  MANAGER: [
    'dashboard:read',
    'company:read',
    'participant:read',
    'course:read',
    'trainer:read',
    'session:read',
    'enrolment:read',
    'request:read',
    'approval:read',
    'approval:decide',
    'certificate:read',
    'report:operations',
    'activity:read',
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

export const ROLE_LABELS: Record<RoleName, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Administrator',
  OPERATIONS: 'Operations Staff',
  MANAGER: 'Manager',
  FINANCE: 'Finance Staff',
  TRAINER: 'Trainer',
};
