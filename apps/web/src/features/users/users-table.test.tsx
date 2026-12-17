import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { makeUser, mockApi, ok, renderApp } from "@/test/helpers";
import { UsersTable } from "./users-table";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

const row = (id: string, fullName: string, role: string, isActive = true) => ({ id, email: `${id}@example.test`, fullName, role, isActive, createdAt: "2026-12-01T00:00:00Z" });
const list = (items: ReturnType<typeof row>[]) => ok({ items, meta: { page: 1, pageSize: 10, total: items.length, totalPages: 1 } });

describe("UsersTable", () => {
  const rows = [row("u-me", "Me Myself", "ADMIN"), row("u-sa", "Sam Super", "SUPER_ADMIN"), row("u-op", "Omar Ops", "OPERATIONS"), row("u-off", "Olga Off", "TRAINER", false)];

  it("hides the actions menu for super admin rows when the viewer is an administrator", async () => {
    mockApi({ "GET /users": list(rows) });
    renderApp(<UsersTable />, makeUser({ role: "ADMIN" }));
    expect(await screen.findByText("Sam Super")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Actions for Sam Super" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions for Omar Ops" })).toBeInTheDocument();
  });

  it("a super admin can act on super admin rows", async () => {
    mockApi({ "GET /users": list(rows) });
    renderApp(<UsersTable />, makeUser({ id: "u-sa", role: "SUPER_ADMIN" }));
    expect(await screen.findByRole("button", { name: "Actions for Sam Super" })).toBeInTheDocument();
  });

  it("marks your own row, and does not offer to deactivate yourself", async () => {
    mockApi({ "GET /users": list(rows) });
    renderApp(<UsersTable />, makeUser({ id: "u-me", role: "ADMIN" }));
    expect(await screen.findByText("(you)")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Actions for Me Myself" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Reset password")).toBeInTheDocument();
    expect(within(menu).queryByText("Deactivate")).not.toBeInTheDocument();
  });

  it("offers Deactivate for an active colleague and Activate for a deactivated one", async () => {
    mockApi({ "GET /users": list(rows) });
    const u = userEvent.setup();
    renderApp(<UsersTable />, makeUser({ id: "u-me", role: "ADMIN" }));
    await u.click(await screen.findByRole("button", { name: "Actions for Omar Ops" }));
    expect(within(await screen.findByRole("menu")).getByText("Deactivate")).toBeInTheDocument();
    await u.keyboard("{Escape}");
    await u.click(screen.getByRole("button", { name: "Actions for Olga Off" }));
    expect(within(await screen.findByRole("menu")).getByText("Activate")).toBeInTheDocument();
  });

  it("asks for confirmation before deactivating, and sends nothing if cancelled", async () => {
    const calls = mockApi({ "GET /users": list(rows) });
    const u = userEvent.setup();
    renderApp(<UsersTable />, makeUser({ id: "u-me", role: "ADMIN" }));
    await u.click(await screen.findByRole("button", { name: "Actions for Omar Ops" }));
    await u.click(await screen.findByText("Deactivate"));
    expect(await screen.findByText(/Deactivate Omar Ops\?/)).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Cancel" }));
    expect(calls.some((c) => c.key.includes("deactivate"))).toBe(false);
  });
});
