import PDFDocument from 'pdfkit';

export interface InvoicePdfData {
  reference: string;
  status: string;
  issuedAt: Date | null;
  dueDate: Date | null;
  voidReason: string | null;
  sessionReference: string | null;
  company: { name: string; reference: string; address: string | null; registrationNo: string | null; email: string | null; phone: string | null };
  lines: { description: string; quantity: number; unitPriceSen: number; amountSen: number }[];
  taxRateBp: number;
  subtotalSen: number;
  taxSen: number;
  totalSen: number;
  paidSen: number;
  payments: { paidOn: Date; method: string; amountSen: number; status: string; reference: string }[];
}

export const rm = (sen: number) => `RM ${(sen / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d: Date) => new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeZone: 'Asia/Kuala_Lumpur' }).format(d);
const METHODS: Record<string, string> = { BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', CASH: 'Cash', CARD: 'Card', OTHER: 'Other' };
const pct = (bp: number) => `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 2)}%`;

/** Everything the PDF will say, as plain strings. Kept separate from drawing so it can be tested without parsing a PDF. */
export function layoutInvoice(d: InvoicePdfData) {
  const recorded = d.payments.filter((p) => p.status === 'RECORDED');
  const balance = d.status === 'VOID' ? 0 : d.totalSen - d.paidSen;
  return {
    title: d.status === 'VOID' ? `INVOICE ${d.reference} (VOID)` : `INVOICE ${d.reference}`,
    meta: [
      ['Issued', d.issuedAt ? date(d.issuedAt) : '-'],
      ['Due', d.dueDate ? date(d.dueDate) : '-'],
      ['Status', d.status === 'PARTIALLY_PAID' ? 'Part paid' : d.status.charAt(0) + d.status.slice(1).toLowerCase()],
      ...(d.sessionReference ? [['Session', d.sessionReference]] : []),
    ] as [string, string][],
    billTo: [d.company.name, ...(d.company.registrationNo ? [`Reg. no. ${d.company.registrationNo}`] : []), ...(d.company.address ? [d.company.address] : []), ...(d.company.email ? [d.company.email] : []), ...(d.company.phone ? [d.company.phone] : [])],
    rows: d.lines.map((l) => [l.description, String(l.quantity), rm(l.unitPriceSen), rm(l.amountSen)]),
    totals: [
      ['Subtotal', rm(d.subtotalSen)],
      [`Tax (${pct(d.taxRateBp)})`, rm(d.taxSen)],
      ['Total', rm(d.totalSen)],
      ['Paid', rm(d.status === 'VOID' ? 0 : d.paidSen)],
      [d.status === 'VOID' ? 'Balance' : 'Balance due', rm(balance)],
    ] as [string, string][],
    payments: recorded.map((p) => [date(p.paidOn), METHODS[p.method] ?? p.method, p.reference, rm(p.amountSen)]),
    voidReason: d.status === 'VOID' ? d.voidReason : null,
  };
}

export function renderInvoicePdf(d: InvoicePdfData): Promise<Buffer> {
  const l = layoutInvoice(d);
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Invoice ${d.reference}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = 50;
  const right = doc.page.width - 50;
  const width = right - left;
  const col = { qty: left + width * 0.52, price: left + width * 0.62, amount: left + width * 0.82 };

  doc.fillColor('#1e3a5f').font('Helvetica-Bold').fontSize(22).text('TrainFlow', left, 50);
  doc.fillColor('#000').fontSize(16).text(l.title, left, 52, { width, align: 'right' });
  doc.moveTo(left, 85).lineTo(right, 85).lineWidth(1).stroke('#1e3a5f');

  let y = 100;
  doc.font('Helvetica').fontSize(10).fillColor('#444');
  for (const [k, v] of l.meta) { doc.text(`${k}: `, left, y, { continued: true }).fillColor('#000').text(v).fillColor('#444'); y += 14; }
  doc.font('Helvetica-Bold').fillColor('#000').text('Bill to', right - 200, 100, { width: 200 });
  doc.font('Helvetica').fillColor('#333').text(l.billTo.join('\n'), right - 200, 114, { width: 200 });
  y = Math.max(y, 114 + l.billTo.length * 13) + 20;

  const header = (yy: number) => {
    doc.rect(left, yy, width, 20).fill('#eef2f7');
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(9);
    doc.text('Description', left + 6, yy + 6);
    doc.text('Qty', col.qty, yy + 6, { width: 40, align: 'right' });
    doc.text('Unit price', col.price, yy + 6, { width: 80, align: 'right' });
    doc.text('Amount', col.amount, yy + 6, { width: right - col.amount - 6, align: 'right' });
    return yy + 24;
  };
  y = header(y);
  doc.font('Helvetica').fontSize(10).fillColor('#000');
  for (const [desc, qty, price, amount] of l.rows) {
    const h = Math.max(16, doc.heightOfString(desc, { width: col.qty - left - 12 }) + 6);
    if (y + h > doc.page.height - 120) { doc.addPage(); y = header(50); doc.font('Helvetica').fontSize(10).fillColor('#000'); }
    doc.text(desc, left + 6, y, { width: col.qty - left - 12 });
    doc.text(qty, col.qty, y, { width: 40, align: 'right' });
    doc.text(price, col.price, y, { width: 80, align: 'right' });
    doc.text(amount, col.amount, y, { width: right - col.amount - 6, align: 'right' });
    y += h;
    doc.moveTo(left, y - 2).lineTo(right, y - 2).lineWidth(0.3).stroke('#ccc');
  }

  y += 10;
  if (y > doc.page.height - 200) { doc.addPage(); y = 50; }
  for (const [i, [k, v]] of l.totals.entries()) {
    const strong = i === 2 || i === 4;
    doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 11 : 10).fillColor('#000');
    doc.text(k, col.price - 30, y, { width: 110, align: 'right' });
    doc.text(v, col.amount, y, { width: right - col.amount - 6, align: 'right' });
    y += strong ? 18 : 15;
  }

  if (l.payments.length > 0) {
    y += 14;
    if (y > doc.page.height - 120) { doc.addPage(); y = 50; }
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text('Payments received', left, y);
    y += 16;
    doc.font('Helvetica').fontSize(9);
    for (const [when, method, ref, amount] of l.payments) {
      doc.fillColor('#333').text(`${when}   ${method}   ${ref}`, left, y, { width: width * 0.7 });
      doc.text(amount, col.amount, y, { width: right - col.amount - 6, align: 'right' });
      y += 14;
    }
  }
  if (l.voidReason) {
    y += 10;
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#b00020').text(`Voided: ${l.voidReason}`, left, y, { width });
  }
  doc.font('Helvetica').fontSize(8).fillColor('#888').text('TrainFlow demo project. Fictional training provider; not an official HRD Corp document.', left, doc.page.height - 60, { width, align: 'center' });
  doc.end();
  return done;
}
