import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { createTestApp, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

describe('Dashboard and reports (e2e, real database)', () => {
  let app: INestApplication<App>;
  let ops: Agent, manager: Agent, finance: Agent, trainer: Agent, admin: Agent;

  beforeAll(async () => {
    app = await createTestApp();
    [ops, manager, finance, trainer, admin] = await Promise.all(
      (['ops', 'manager', 'finance', 'trainer', 'admin'] as const).map((r) => loginAs(app, r)),
    );
  });
  afterAll(() => app.close());

  it('rejects anonymous callers', async () => {
    const request = (await import('supertest')).default;
    expect((await request(app.getHttpServer()).get('/api/v1/dashboard')).status).toBe(401);
    expect((await request(app.getHttpServer()).get('/api/v1/reports/operations')).status).toBe(401);
  });

  it('dashboard only contains the sections the role may see', async () => {
    const fin = (await finance.get('/api/v1/dashboard')).body.data;
    expect(Object.keys(fin)).toEqual(['outstandingPayments']);
    expect(fin.outstandingPayments.outstandingSen).toBeGreaterThanOrEqual(0);

    const tr = (await trainer.get('/api/v1/dashboard')).body.data;
    expect(Object.keys(tr).sort()).toEqual(['attendanceToRecord', 'upcomingSessions']);

    const mg = (await manager.get('/api/v1/dashboard')).body.data;
    expect(Object.keys(mg).sort()).toEqual(['pendingApprovals', 'upcomingSessions']);

    const op = (await ops.get('/api/v1/dashboard')).body.data;
    expect(op.outstandingPayments).toBeUndefined();
    expect(op.pendingApprovals.total).toBeGreaterThanOrEqual(0);
  });

  // Other test files create and pay invoices while these run, so two reads taken a moment apart can
  // legitimately differ. Retry until a pair of reads agrees; a real bug never agrees.
  const eventually = async (read: () => Promise<[unknown, unknown]>) => {
    let last: [unknown, unknown] = [null, null];
    for (let i = 0; i < 10; i++) {
      last = await read();
      if (JSON.stringify(last[0]) === JSON.stringify(last[1])) return;
    }
    expect(last[0]).toEqual(last[1]);
  };

  it('dashboard outstanding figures agree with the invoice list', async () => {
    await eventually(async () => {
      const dash = (await admin.get('/api/v1/dashboard')).body.data.outstandingPayments;
      let outstandingSen = 0;
      let openInvoices = 0;
      for (let page = 1; ; page++) {
        const r = (await admin.get('/api/v1/invoices').query({ page, pageSize: 100 })).body.data;
        for (const i of r.items as { status: string; totalSen: number; paidSen: number }[]) {
          if (i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID') {
            outstandingSen += i.totalSen - i.paidSen;
            openInvoices++;
          }
        }
        if (page >= r.meta.totalPages) break;
      }
      return [{ outstandingSen: dash.outstandingSen, openInvoices: dash.openInvoices }, { outstandingSen, openInvoices }];
    });
  });

  it('enforces report permissions on the backend', async () => {
    expect((await trainer.get('/api/v1/reports/operations')).status).toBe(403);
    expect((await ops.get('/api/v1/reports/operations')).status).toBe(403);
    expect((await finance.get('/api/v1/reports/operations')).status).toBe(403);
    expect((await manager.get('/api/v1/reports/finance')).status).toBe(403);
    expect((await manager.get('/api/v1/reports/invoices.csv')).status).toBe(403);
    expect((await finance.get('/api/v1/reports/sessions.csv')).status).toBe(403);
    expect((await manager.get('/api/v1/reports/operations')).status).toBe(200);
    expect((await finance.get('/api/v1/reports/finance')).status).toBe(200);
  });

  it('validates the date range', async () => {
    expect((await admin.get('/api/v1/reports/operations').query({ from: 'yesterday' })).status).toBe(400);
    const r = await admin.get('/api/v1/reports/finance').query({ from: '2026-12-31', to: '2026-01-01' });
    expect(r.status).toBe(400);
  });

  it('operations report is internally consistent', async () => {
    let rate: number | null = null;
    await eventually(async () => {
      const r = (await admin.get('/api/v1/reports/operations').query({ from: '2020-01-01', to: '2030-12-31' })).body.data;
      rate = r.attendanceRate;
      const sessions = Object.values(r.sessionsByStatus as Record<string, number>).reduce((a, b) => a + b, 0);
      const list = (
        await admin.get('/api/v1/sessions').query({ pageSize: 1, from: '2020-01-01T00:00:00.000Z', to: '2030-12-31T23:59:59.999Z' })
      ).body.data.meta.total as number;
      return [sessions, list];
    });
    if (rate !== null) {
      expect(rate).toBeGreaterThanOrEqual(0);
      expect(rate).toBeLessThanOrEqual(100);
    }
  });

  it('a range far in the future is empty, not an error', async () => {
    const r = (await admin.get('/api/v1/reports/operations').query({ from: '2999-01-01', to: '2999-12-31' })).body.data;
    expect(r.sessionsByStatus).toEqual({});
    expect(r.attendanceRate).toBeNull();
    const f = (await admin.get('/api/v1/reports/finance').query({ from: '2999-01-01' })).body.data;
    expect(f.invoicedSen).toBe(0);
  });

  it('finance report totals add up', async () => {
    await eventually(async () => {
      const f = (await admin.get('/api/v1/reports/finance')).body.data;
      const d = (await admin.get('/api/v1/dashboard')).body.data.outstandingPayments;
      expect(f.outstandingSen).toBeGreaterThanOrEqual(f.overdueSen);
      return [
        { outstandingSen: f.outstandingSen, overdueSen: f.overdueSen },
        { outstandingSen: d.outstandingSen, overdueSen: d.overdueSen },
      ];
    });
  });

  it('exports CSV with the right headers', async () => {
    const s = await admin.get('/api/v1/reports/sessions.csv');
    expect(s.status).toBe(200);
    expect(s.headers['content-type']).toContain('text/csv');
    expect(s.headers['content-disposition']).toContain('sessions.csv');
    expect(s.text.split('\r\n')[0]).toBe('Reference,Course,Company,Starts (UTC),Ends (UTC),Status,Capacity,Confirmed or completed,Waitlisted');
    const i = await finance.get('/api/v1/reports/invoices.csv');
    expect(i.status).toBe(200);
    expect(i.text.startsWith('Reference,Company,Status')).toBe(true);
  });
});
