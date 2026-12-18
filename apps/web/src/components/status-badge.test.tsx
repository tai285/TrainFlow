import { render, screen } from "@testing-library/react";
import { StatusBadge } from "./status-badge";

describe("StatusBadge", () => {
  it.each([
    ["SUBMITTED", "Awaiting approval"],
    ["PARTIALLY_PAID", "Part paid"],
    ["PENDING_REVIEW", "Needs review"],
    ["FAILED", "Could not read"],
    ["WAITLISTED", "Waitlisted"],
  ])("shows %s as %s", (status, label) => {
    render(<StatusBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("shows an unknown status as-is instead of crashing", () => {
    render(<StatusBadge status="SOMETHING_NEW" />);
    expect(screen.getByText("SOMETHING_NEW")).toBeInTheDocument();
  });
});
