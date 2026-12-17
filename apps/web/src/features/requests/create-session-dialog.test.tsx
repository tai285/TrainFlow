import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { TrainingRequestRow } from "@/lib/types";
import { fail, mockApi, ok, renderApp } from "@/test/helpers";
import { CreateSessionDialog, toMalaysiaIso } from "./create-session-dialog";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => { vi.unstubAllGlobals(); push.mockClear(); });

const request = {
  id: "r1", reference: "REQ-000001", participantCount: 12, venue: "Client site", preferredStart: "2027-03-10", preferredEnd: "2027-03-11",
  course: { id: "c1", name: "Leadership Essentials", code: "LDR-101" }, company: { id: "co1", name: "Aurora Sdn Bhd" },
} as unknown as TrainingRequestRow;

describe("toMalaysiaIso", () => {
  it("reads the picker value as Malaysia time (UTC+8)", () => {
    expect(toMalaysiaIso("2027-03-10T09:00")).toBe("2027-03-10T01:00:00.000Z");
    expect(toMalaysiaIso("2027-03-10T00:30")).toBe("2027-03-09T16:30:00.000Z");
  });
});

describe("CreateSessionDialog", () => {
  it("starts from the request: preferred dates at working hours, its venue and headcount", () => {
    mockApi({});
    renderApp(<CreateSessionDialog request={request} open onOpenChange={() => {}} />);
    expect(screen.getByLabelText(/^starts/i)).toHaveValue("2027-03-10T09:00");
    expect(screen.getByLabelText(/^ends/i)).toHaveValue("2027-03-11T17:00");
    expect(screen.getByLabelText(/venue/i)).toHaveValue("Client site");
    expect(screen.getByLabelText(/seats/i)).toHaveValue("12");
  });

  it("refuses an end before the start without calling the server", async () => {
    const calls = mockApi({});
    renderApp(<CreateSessionDialog request={request} open onOpenChange={() => {}} />);
    const u = userEvent.setup();
    const end = screen.getByLabelText(/^ends/i);
    await u.clear(end);
    await u.type(end, "2027-03-09T10:00");
    await u.click(screen.getByRole("button", { name: /create session/i }));
    expect(await screen.findByText("It must end after it starts")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("sends Malaysia-time instants, then opens the new session", async () => {
    const calls = mockApi({ "POST /training-requests/r1/create-session": ok({ sessionId: "s9" }) });
    const close = vi.fn();
    renderApp(<CreateSessionDialog request={request} open onOpenChange={close} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /create session/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sessions/s9"));
    expect(calls[0].body).toEqual({ startsAt: "2027-03-10T01:00:00.000Z", endsAt: "2027-03-11T09:00:00.000Z", venue: "Client site", capacity: 12 });
    expect(close).toHaveBeenCalledWith(false);
  });

  it("shows a server refusal on the right field and stays open", async () => {
    mockApi({ "POST /training-requests/r1/create-session": fail(400, "VALIDATION_ERROR", "Invalid", [{ path: "capacity", message: "Capacity cannot exceed the course maximum (30)" }]) });
    renderApp(<CreateSessionDialog request={request} open onOpenChange={() => {}} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /create session/i }));
    expect(await screen.findByText("Capacity cannot exceed the course maximum (30)")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
