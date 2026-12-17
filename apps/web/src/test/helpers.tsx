import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import { UserProvider, type CurrentUser } from "@/lib/user-context";

export const makeUser = (over: Partial<CurrentUser> = {}): CurrentUser => ({
  id: "u-me", email: "me@example.test", fullName: "Me Myself", role: "ADMIN", permissions: ["user:manage"], ...over,
});

export function renderApp(ui: ReactElement, user: CurrentUser = makeUser()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><UserProvider value={user}>{ui}</UserProvider></QueryClientProvider>);
}

type Reply = { status?: number; body: unknown };
/** Replaces fetch with a router: each call is matched on "METHOD /path" (query string ignored) and recorded. */
export function mockApi(routes: Record<string, Reply | ((body: unknown) => Reply)>) {
  const calls: { key: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url).replace(/^\/api\/v1/, "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ key, body });
    const r = routes[key];
    if (!r) return new Response(JSON.stringify({ success: false, error: { code: "NO_ROUTE", message: `no mock for ${key}` } }), { status: 500 });
    const reply = typeof r === "function" ? r(body) : r;
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { "content-type": "application/json" } });
  }));
  return calls;
}
export const ok = (data: unknown): Reply => ({ body: { success: true, data } });
export const fail = (status: number, code: string, message: string, details?: unknown): Reply => ({ status, body: { success: false, error: { code, message, details } } });
