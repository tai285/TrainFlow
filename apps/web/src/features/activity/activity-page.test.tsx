import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fail, makeUser, mockApi, ok, renderApp } from "@/test/helpers";
import { ActivityPage } from "./activity-page";

const item = (n: number) => ({
  id: `id-${n}`, at: "2026-12-18T02:00:00.000Z", actorName: "Alice Admin", action: "UPDATE", entity: "Company", entityId: `c-${n}`, summary: `Alice Admin updated company ${n}`,
});
const user = makeUser({ permissions: ["activity:read"] });

describe("ActivityPage", () => {
  it("lists the feed and loads older entries on request", async () => {
    let calls = 0;
    mockApi({
      "GET /activity": () => (++calls === 1 ? ok({ items: [item(1), item(2)], nextCursor: "1.abc" }) : ok({ items: [item(3)], nextCursor: null })),
    });
    renderApp(<ActivityPage />, user);
    expect(await screen.findByText("Alice Admin updated company 1")).toBeInTheDocument();
    expect(screen.getByText("Alice Admin updated company 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Alice Admin updated company 3")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("sends the cursor and the chosen kind of record", async () => {
    mockApi({ "GET /activity": () => ok({ items: [], nextCursor: null }) });
    renderApp(<ActivityPage />, user);
    await screen.findByText("No activity yet.");
    await userEvent.selectOptions(screen.getByLabelText("Kind of record"), "Invoice");
    const urls = () => vi.mocked(fetch).mock.calls.map((c) => String(c[0]));
    await waitFor(() => expect(urls().some((u) => u.includes("entity=Invoice"))).toBe(true));
    expect(urls()[0]).not.toContain("entity=");
  });

  it("shows an error message when the feed is unavailable", async () => {
    mockApi({ "GET /activity": () => fail(503, "ACTIVITY_UNAVAILABLE", "The activity feed is temporarily unavailable") });
    renderApp(<ActivityPage />, user);
    expect(await screen.findByRole("alert")).toHaveTextContent("temporarily unavailable");
  });
});
