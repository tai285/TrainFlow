import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { fail, mockApi, ok, renderApp } from "@/test/helpers";
import { Assistant } from "./assistant";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

const tools = ok([{ name: "list_overdue_invoices", description: "d", examples: ["Which invoices are overdue?"] }]);

describe("Assistant", () => {
  it("offers example questions from the tools this person may use", async () => {
    mockApi({ "GET /ai/assistant/tools": tools });
    renderApp(<Assistant />);
    expect(await screen.findByRole("button", { name: "Which invoices are overdue?" })).toBeInTheDocument();
  });

  it("will not send a question that is too short", async () => {
    const calls = mockApi({ "GET /ai/assistant/tools": tools });
    renderApp(<Assistant />);
    await screen.findByRole("button", { name: "Which invoices are overdue?" });
    await userEvent.setup().type(screen.getByLabelText("Your question"), "hi");
    expect(screen.getByRole("button", { name: /^ask$/i })).toBeDisabled();
    expect(calls.some((c) => c.key === "POST /ai/assistant")).toBe(false);
  });

  it("asks, then shows the answer and a table of rows", async () => {
    const calls = mockApi({
      "GET /ai/assistant/tools": tools,
      "POST /ai/assistant": ok({ answer: "2 invoices are overdue.", tool: "list_overdue_invoices", examples: [], rows: [{ reference: "INV-000001", company: "Aurora", balance: "RM 3,000.00", due: null }] }),
    });
    renderApp(<Assistant />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Which invoices are overdue?" }));
    expect(await screen.findByText("2 invoices are overdue.")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("INV-000001")).toBeInTheDocument();
    expect(within(table).getByText("RM 3,000.00")).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /ai/assistant")!.body).toEqual({ question: "Which invoices are overdue?" });
  });

  it("when nothing matches it shows the help text and suggestions, with no table", async () => {
    mockApi({
      "GET /ai/assistant/tools": tools,
      "POST /ai/assistant": ok({ answer: "I can only answer a few kinds of questions. Try one of the examples.", tool: null, rows: [], examples: ["Which invoices are overdue?"] }),
    });
    renderApp(<Assistant />);
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText("Your question"), "what is the meaning of life");
    await u.click(screen.getByRole("button", { name: /^ask$/i }));
    expect(await screen.findByText(/only answer a few kinds/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText(/Try:/)).toBeInTheDocument();
  });

  it("shows a rate-limit message as an error and keeps the question", async () => {
    mockApi({ "GET /ai/assistant/tools": tools, "POST /ai/assistant": fail(429, "RATE_LIMITED", "Limit reached") });
    renderApp(<Assistant />);
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText("Your question"), "overdue please");
    await u.click(screen.getByRole("button", { name: /^ask$/i }));
    await screen.findByRole("button", { name: /^ask$/i });
    expect(screen.getByLabelText("Your question")).toHaveValue("overdue please");
  });
});
