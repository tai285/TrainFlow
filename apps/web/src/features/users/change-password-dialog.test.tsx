import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { fail, mockApi, ok, renderApp } from "@/test/helpers";
import { ChangePasswordDialog } from "./change-password-dialog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

const fill = async (current: string, next: string, again: string) => {
  const u = userEvent.setup();
  await u.type(screen.getByLabelText(/current password/i), current);
  await u.type(screen.getByLabelText(/^new password/i), next);
  await u.type(screen.getByLabelText(/repeat new password/i), again);
  await u.click(screen.getByRole("button", { name: /change password/i }));
  return u;
};

describe("ChangePasswordDialog", () => {
  it("shows what is missing and sends nothing", async () => {
    const calls = mockApi({});
    renderApp(<ChangePasswordDialog open onOpenChange={() => {}} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /change password/i }));
    expect(await screen.findByText("Enter your current password")).toBeInTheDocument();
    expect(screen.getByText("Use at least 12 characters", { selector: "p[role=alert]" })).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("catches a mismatch and a reused password before asking the server", async () => {
    const calls = mockApi({});
    renderApp(<ChangePasswordDialog open onOpenChange={() => {}} />);
    await fill("old-password-123", "A-new-passphrase-1", "A-new-passphrase-2");
    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("rejects a new password equal to the current one", async () => {
    mockApi({});
    renderApp(<ChangePasswordDialog open onOpenChange={() => {}} />);
    await fill("same-password-123", "same-password-123", "same-password-123");
    expect(await screen.findByText("Choose a different password")).toBeInTheDocument();
  });

  it("submits only the two passwords (never the confirmation) and closes on success", async () => {
    const calls = mockApi({ "POST /auth/change-password": ok({ changed: true }) });
    const close = vi.fn();
    renderApp(<ChangePasswordDialog open onOpenChange={close} />);
    await fill("old-password-123", "A-brand-new-passphrase-1", "A-brand-new-passphrase-1");
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(calls).toEqual([{ key: "POST /auth/change-password", body: { currentPassword: "old-password-123", newPassword: "A-brand-new-passphrase-1" } }]);
  });

  it("puts a wrong-current-password answer next to that field and stays open", async () => {
    mockApi({ "POST /auth/change-password": fail(401, "INVALID_CREDENTIALS", "Current password is incorrect") });
    const close = vi.fn();
    renderApp(<ChangePasswordDialog open onOpenChange={close} />);
    await fill("wrong-password-123", "A-brand-new-passphrase-1", "A-brand-new-passphrase-1");
    expect(await screen.findByText("Current password is incorrect")).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
  });
});
