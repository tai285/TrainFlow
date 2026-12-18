import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { InvoiceRow } from "@/lib/types";
import { fail, mockApi, ok, renderApp } from "@/test/helpers";
import { InvoiceEditDialog } from "./invoice-edit-dialog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

const invoice = {
  id: "i1", reference: "INV-000001", taxRateBp: 800, dueDate: "2027-01-16T00:00:00.000Z", notes: "Thanks",
  lines: [{ id: "l1", position: 1, description: "Leadership Essentials", quantity: 3, unitPriceSen: 125050, amountSen: 375150 }],
} as unknown as InvoiceRow;

describe("InvoiceEditDialog", () => {
  it("starts from the saved draft, showing prices in ringgit and tax as a percentage", () => {
    mockApi({});
    renderApp(<InvoiceEditDialog invoice={invoice} open onOpenChange={() => {}} />);
    expect(screen.getByLabelText("Line 1 description")).toHaveValue("Leadership Essentials");
    expect(screen.getByLabelText("Line 1 quantity")).toHaveValue("3");
    expect(screen.getByLabelText("Line 1 unit price in RM")).toHaveValue("1250.50");
    expect(screen.getByLabelText(/tax rate/i)).toHaveValue("8");
    expect(screen.getByLabelText(/due date/i)).toHaveValue("2027-01-16");
  });

  it("sends integer sen and basis points, never ringgit decimals", async () => {
    const calls = mockApi({ "PATCH /invoices/i1": ok({}) });
    const close = vi.fn();
    renderApp(<InvoiceEditDialog invoice={invoice} open onOpenChange={close} />);
    const u = userEvent.setup();
    const price = screen.getByLabelText("Line 1 unit price in RM");
    await u.clear(price);
    await u.type(price, "1999.99");
    const tax = screen.getByLabelText(/tax rate/i);
    await u.clear(tax);
    await u.type(tax, "6.25");
    await u.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(calls[0].body).toEqual({
      lines: [{ description: "Leadership Essentials", quantity: 3, unitPriceSen: 199999 }],
      taxRateBp: 625, dueDate: "2027-01-16", notes: "Thanks",
    });
  });

  it("refuses an invalid price or an emptied description without calling the server", async () => {
    const calls = mockApi({});
    renderApp(<InvoiceEditDialog invoice={invoice} open onOpenChange={() => {}} />);
    const u = userEvent.setup();
    await u.clear(screen.getByLabelText("Line 1 unit price in RM"));
    await u.type(screen.getByLabelText("Line 1 unit price in RM"), "12.345");
    await u.click(screen.getByRole("button", { name: /save changes/i }));
    expect(await screen.findByText(/each line needs a description/i)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("can add and remove lines, but never remove the last one", async () => {
    mockApi({});
    renderApp(<InvoiceEditDialog invoice={invoice} open onOpenChange={() => {}} />);
    const u = userEvent.setup();
    expect(screen.getByRole("button", { name: "Remove line 1" })).toBeDisabled();
    await u.click(screen.getByRole("button", { name: /add line/i }));
    expect(screen.getByLabelText("Line 2 description")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Remove line 2" }));
    expect(screen.queryByLabelText("Line 2 description")).not.toBeInTheDocument();
  });

  it("stays open when the server refuses (for example the invoice was issued meanwhile)", async () => {
    mockApi({ "PATCH /invoices/i1": fail(409, "INVOICE_NOT_DRAFT", "Only a draft invoice can be edited") });
    const close = vi.fn();
    renderApp(<InvoiceEditDialog invoice={invoice} open onOpenChange={close} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /save changes/i })).toBeEnabled());
    expect(close).not.toHaveBeenCalled();
  });
});
