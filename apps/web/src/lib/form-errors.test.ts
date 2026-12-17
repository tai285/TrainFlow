import { isMoney, rmToSen, senToRm } from "./form-errors";

describe("money helpers", () => {
  it.each([["1250.50", 125050], ["0.29", 29], ["1.10", 110], ["19.99", 1999], ["5", 500], ["0", 0]])("rmToSen(%s) = %i", (rm, sen) => {
    expect(rmToSen(rm)).toBe(sen);
  });
  it("round-trips", () => {
    for (const sen of [0, 1, 29, 110, 1999, 125050, 99999999]) expect(rmToSen(senToRm(sen))).toBe(sen);
  });
  it.each(["1250.5", "1250.50", "0.01", "10", "1234567.89"])("accepts %s", (v) => expect(isMoney(v)).toBe(true));
  it.each(["", "-5", "1,250", "1e3", "0.001", "12345678", "abc", "1.", ".5", "1 2"])("rejects %j", (v) => expect(isMoney(v)).toBe(false));
});
