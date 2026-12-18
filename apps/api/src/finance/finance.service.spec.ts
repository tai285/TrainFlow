import { computeTotals, statusAfterPayment } from './finance.service.js';

describe('invoice money maths', () => {
  it('sums lines in sen and adds tax rounded to the nearest sen', () => {
    const t = computeTotals([{ description: 'Course', quantity: 10, unitPriceSen: 125_050 }], 800);
    expect(t).toEqual({ subtotalSen: 1_250_500, taxSen: 100_040, totalSen: 1_350_540 });
  });

  it('rounds half a sen up and keeps whole numbers', () => {
    const t = computeTotals([{ description: 'x', quantity: 1, unitPriceSen: 1_005 }], 800); // 80.4 sen
    expect(t.taxSen).toBe(80);
    expect(Number.isInteger(t.totalSen)).toBe(true);
    expect(computeTotals([{ description: 'x', quantity: 1, unitPriceSen: 625 }], 800).taxSen).toBe(50);
    expect(computeTotals([{ description: 'x', quantity: 1, unitPriceSen: 3_125 }], 8).taxSen).toBe(3); // exactly 2.5 sen
  });

  it('zero tax rate adds nothing', () => {
    expect(computeTotals([{ description: 'x', quantity: 3, unitPriceSen: 100 }], 0)).toEqual({ subtotalSen: 300, taxSen: 0, totalSen: 300 });
  });

  it('derives invoice status from what has been paid', () => {
    expect(statusAfterPayment(1_000, 0)).toBe('ISSUED');
    expect(statusAfterPayment(1_000, 400)).toBe('PARTIALLY_PAID');
    expect(statusAfterPayment(1_000, 1_000)).toBe('PAID');
  });
});
