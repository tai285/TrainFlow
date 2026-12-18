import "server-only";
import { cookies } from "next/headers";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  permissions: string[];
}

const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:4000";
export const SESSION_COOKIE = "tf_session";

// Asks the API who the current user is, forwarding the browser's session cookie.
// The API is the source of truth: this never trusts the cookie's mere presence.
export async function getCurrentUser(): Promise<AuthUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  try {
    const res = await fetch(`${API_ORIGIN}/api/v1/auth/me`, {
      headers: { cookie: `${SESSION_COOKIE}=${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { success: boolean; data: AuthUser };
    return body.success ? body.data : null;
  } catch {
    return null; // API unreachable: treat as logged out rather than crashing
  }
}
