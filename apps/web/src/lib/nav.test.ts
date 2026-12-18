import { visibleNav } from "./nav";

const labels = (perms: string[]) => visibleNav(perms).map((i) => i.label);

describe("sidebar visibility (convenience only; the API enforces the same permissions)", () => {
  it("a trainer sees only what they can use", () => {
    expect(labels(["dashboard:read", "session:read", "attendance:read", "attendance:write"])).toEqual(["Dashboard", "Training Sessions", "Assistant", "Attendance"]);
  });
  it("finance gets Finance and Reports through the either-or rule, but not operations screens", () => {
    const l = labels(["dashboard:read", "company:read", "invoice:read", "report:finance"]);
    expect(l).toContain("Finance");
    expect(l).toContain("Reports");
    expect(l).not.toContain("Courses");
    expect(l).not.toContain("Users");
  });
  it("Reports shows for operations-report holders too", () => {
    expect(labels(["report:operations"])).toEqual(["Reports"]);
  });
  it("Users needs user:manage", () => {
    expect(labels(["dashboard:read"])).not.toContain("Users");
    expect(labels(["user:manage"])).toContain("Users");
  });
  it("nobody with no permissions sees anything", () => {
    expect(labels([])).toEqual([]);
  });
  it("every shown item is a built screen", () => {
    expect(visibleNav(["user:manage", "report:finance", "request:read", "invoice:read"]).every((i) => i.ready)).toBe(true);
  });
});
