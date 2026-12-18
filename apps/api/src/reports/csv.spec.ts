import { csvCell, toCsv } from './csv.js';

describe('csv', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  it('neutralises spreadsheet formulas', () => {
    for (const bad of ['=1+1', '+cmd', '-2', '@SUM(A1)']) expect(csvCell(bad)).toBe(`'${bad}`);
  });

  it('writes empty cells for null and undefined, ISO for dates', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(new Date('2026-12-17T01:02:03.000Z'))).toBe('2026-12-17T01:02:03.000Z');
  });

  it('joins rows with CRLF and ends with one', () => {
    expect(toCsv(['A', 'B'], [[1, 'x']])).toBe('A,B\r\n1,x\r\n');
  });
});
