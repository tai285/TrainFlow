// The identity attached to each authenticated request.
export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  permissions: string[];
}

export const SESSION_COOKIE = 'tf_session';
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
