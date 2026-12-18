import { formatDate, formatDateTime, formatMoney } from "./format";

describe("formatMoney", () => {
  it("shows integer sen as ringgit with two decimals", () => {
    expect(formatMoney(125050)).toMatch(/RM\s?1,250\.50/);
    expect(formatMoney(0)).toMatch(/RM\s?0\.00/);
    expect(formatMoney(5)).toMatch(/RM\s?0\.05/);
  });
  it("never shows floating point noise", () => {
    expect(formatMoney(29)).toMatch(/0\.29$/);
    expect(formatMoney(110)).toMatch(/1\.10$/);
  });
});

describe("dates are shown in Malaysia time", () => {
  it("rolls a late-evening UTC timestamp into the next Malaysian day", () => {
    expect(formatDate("2026-12-31T20:00:00Z")).toMatch(/1 Jan 2027/);
  });
  it("shows the clock time in UTC+8", () => {
    expect(formatDateTime("2026-12-18T01:30:00Z")).toMatch(/9:30\s?am/i);
  });
});
