"use client";

import { createContext, useContext } from "react";

export interface CurrentUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  permissions: string[];
}

const UserContext = createContext<CurrentUser | null>(null);

export const UserProvider = UserContext.Provider;

export function useCurrentUser(): CurrentUser {
  const user = useContext(UserContext);
  if (!user) throw new Error("useCurrentUser must be used inside the dashboard layout");
  return user;
}

// UI convenience only. The API re-checks every permission on every request.
export function useCan(permission: string): boolean {
  return useCurrentUser().permissions.includes(permission);
}
