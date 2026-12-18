// Fills a running TrainFlow with a realistic demo dataset, ONLY through the public API, so every business rule,
// permission, audit entry and notification applies exactly as it would for real users. Safe to run twice: it stops
// if the demo companies already exist.
//
//   pnpm --filter api seed:demo                      (API on http://localhost:4000)
//   API_URL=http://localhost:4001 pnpm --filter api seed:demo
//
// Fictional companies and people. Demo password is the local seed password and is not a secret.

const API = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '') + '/api/v1';
const PASSWORD = 'TrainFlow-Demo-1';

type Who = 'ops' | 'admin' | 'manager' | 'finance';
const cookies = new Map<Who, string>();

async function login(who: Who) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${who}@trainflow.test`, password: PASSWORD }),
  });
  if (!r.ok) throw new Error(`login as ${who} failed (${r.status}). Is the API running and seeded?`);
  const set = r.headers.getSetCookie().find((c) => c.startsWith('tf_session='));
  if (!set) throw new Error('no session cookie returned');
  cookies.set(who, set.split(';')[0]);
}

async function call<T = any>(who: Who, method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { cookie: cookies.get(who)!, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = (await r.json()) as { success: boolean; data?: T; error?: { code: string; message: string } };
  if (!r.ok || !json.success) throw new Error(`${method} ${path} -> ${r.status} ${json.error?.code}: ${json.error?.message}`);
  return json.data as T;
}

// Malaysia is UTC+8 with no daylight saving.
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000 + 8 * 3_600_000).toISOString().slice(0, 10);
const at = (offsetDays: number, hour: number) => new Date(`${day(offsetDays)}T${String(hour).padStart(2, '0')}:00:00+08:00`).toISOString();
const rm = (n: number) => Math.round(n * 100);
const log = (m: string) => console.log(m);

const COMPANIES = [
  { name: 'Aurora Logistics Sdn Bhd', industry: 'Logistics', contact: 'Nurul Huda', title: 'HR Manager', people: ['Amirul Hakim', 'Siti Zulaikha', 'Jason Tan', 'Kavitha Raman'] },
  { name: 'Bayu Foods Berhad', industry: 'Food and beverage', contact: 'Lim Wei Ling', title: 'Training Executive', people: ['Farhan Idris', 'Mei Ling Chong', 'Ravi Kumar', 'Aina Sofea'] },
  { name: 'Cempaka Digital Sdn Bhd', industry: 'Technology', contact: 'Hafiz Yusof', title: 'People Operations', people: ['Zainab Omar', 'Kelvin Ooi', 'Deepa Nair', 'Irfan Shah'] },
  { name: 'Delima Healthcare Sdn Bhd', industry: 'Healthcare', contact: 'Dr Anita Lopez', title: 'Head of Learning', people: ['Syafiqah Roslan', 'Benjamin Wong', 'Lakshmi Devi', 'Azlan Mat'] },
  { name: 'Elang Manufacturing Bhd', industry: 'Manufacturing', contact: 'Tan Boon Hwa', title: 'Plant HR', people: ['Hazwan Karim', 'Grace Lau', 'Suresh Pillai', 'Nadia Hanim'] },
  { name: 'Fajar Education Sdn Bhd', industry: 'Education', contact: 'Puan Rohana', title: 'Admin Manager', people: ['Izzat Faiz', 'Chloe Teo', 'Murugan Selvam', 'Alya Batrisyia'] },
];
const COURSES = [
  { code: 'LDR-101', name: 'Leadership Essentials', days: 2, fee: 1800, max: 25 },
  { code: 'OSH-201', name: 'Occupational Safety and Health', days: 1, fee: 900, max: 40 },
  { code: 'DM-110', name: 'Digital Marketing Fundamentals', days: 2, fee: 1500, max: 30 },
  { code: 'PM-301', name: 'Project Management Professional Prep', days: 3, fee: 2400, max: 20 },
  { code: 'CS-105', name: 'Customer Service Excellence', days: 1, fee: 1200, max: 35 },
];
const TRAINERS = [
  { fullName: 'Rahim Hassan', email: 'rahim.hassan@trainers.example', expertise: ['Leadership', 'Project management'], rate: 1200, bio: 'PMP, 15 years in corporate training' },
  { fullName: 'Priya Nair', email: 'priya.nair@trainers.example', expertise: ['Safety', 'Customer service'], rate: 1000, bio: 'NIOSH certified, former plant safety officer' },
  { fullName: 'Daniel Lee', email: 'daniel.lee@trainers.example', expertise: ['Digital marketing', 'Excel'], rate: 1100, bio: 'Google certified, agency background' },
];

async function main() {
  for (const w of ['ops', 'admin', 'manager', 'finance'] as Who[]) await login(w);

  const existing = await call<{ items: unknown[] }>('ops', 'GET', `/companies?search=${encodeURIComponent(COMPANIES[0].name)}`);
  if (existing.items.length > 0) {
    log('Demo data already present (found "' + COMPANIES[0].name + '"). Nothing to do.');
    return;
  }

  log('Companies and participants');
  const companyIds: string[] = [];
  const people: string[][] = [];
  for (const [i, c] of COMPANIES.entries()) {
    const co = await call('ops', 'POST', '/companies', {
      name: c.name, industry: c.industry, email: `hr@${c.name.split(' ')[0].toLowerCase()}.example`, phone: `+60 3-${7000 + i * 111} ${1000 + i * 37}`,
      address: `Level ${i + 3}, Menara ${c.name.split(' ')[0]}, Kuala Lumpur`,
    });
    companyIds.push(co.id);
    await call('ops', 'POST', `/companies/${co.id}/contacts`, { name: c.contact, jobTitle: c.title, email: `${c.contact.toLowerCase().replace(/[^a-z]+/g, '.')}@${c.name.split(' ')[0].toLowerCase()}.example`, isPrimary: true });
    const ids: string[] = [];
    for (const [j, p] of c.people.entries()) {
      const pr = await call('ops', 'POST', '/participants', {
        companyId: co.id, fullName: p, email: `${p.toLowerCase().replace(/[^a-z]+/g, '.')}@${c.name.split(' ')[0].toLowerCase()}.example`,
        jobTitle: ['Executive', 'Senior Executive', 'Supervisor', 'Assistant Manager'][j % 4], department: ['Operations', 'Sales', 'Finance', 'HR'][j % 4],
      });
      ids.push(pr.id);
    }
    people.push(ids);
  }

  log('Courses and trainers');
  const cats = await call<{ id: string }[]>('ops', 'GET', '/course-categories');
  const courseIds: Record<string, string> = {};
  for (const [i, c] of COURSES.entries()) {
    const co = await call('ops', 'POST', '/courses', {
      code: c.code, name: c.name, categoryId: cats[i % cats.length].id, durationDays: c.days, feeSen: rm(c.fee), minParticipants: 3, maxParticipants: c.max,
      description: `${c.name}: a practical programme with exercises and case studies.`,
    });
    courseIds[c.code] = co.id;
  }
  const xl = await call<{ items: { id: string; code: string }[] }>('ops', 'GET', '/courses?search=XL-ADV');
  if (xl.items[0]) courseIds['XL-ADV'] = xl.items[0].id;
  const trainerIds: string[] = [];
  for (const t of TRAINERS) {
    const tr = await call('ops', 'POST', '/trainers', { fullName: t.fullName, email: t.email, expertise: t.expertise, qualifications: t.bio, dailyRateSen: rm(t.rate), phone: '+60 12-345 6789' });
    trainerIds.push(tr.id);
  }

  const newSession = (code: string, start: number, days: number, extra: Record<string, unknown> = {}) =>
    call('ops', 'POST', '/sessions', {
      courseId: courseIds[code], startsAt: at(start, 9), endsAt: at(start + days - 1, 17), venue: 'TrainFlow Learning Centre, Petaling Jaya', ...extra,
    });
  const status = (id: string, s: string) => call('ops', 'POST', `/sessions/${id}/status`, { status: s });
  const enrol = async (sessionId: string, participantIds: string[], waitlistIfFull = false) =>
    call<{ confirmed: { id: string }[] }>('ops', 'POST', '/enrolments', { sessionId, participantIds, waitlistIfFull });
  const mark = (sessionId: string, enrolIds: string[], pattern: string[]) =>
    call('ops', 'PUT', `/sessions/${sessionId}/attendance`, { records: enrolIds.map((id, i) => ({ enrolmentId: id, status: pattern[i % pattern.length] })) });

  log('Completed sessions with attendance, certificates and invoices');
  const s1 = await newSession('LDR-101', -21, 2, { trainerIds: [trainerIds[0]] });
  await status(s1.id, 'OPEN');
  const s1e = await enrol(s1.id, [...people[0], ...people[1]]);
  await status(s1.id, 'IN_PROGRESS');
  await mark(s1.id, s1e.confirmed.map((e) => e.id), ['PRESENT', 'PRESENT', 'LATE', 'PRESENT', 'PRESENT', 'ABSENT', 'PRESENT', 'PRESENT']);
  await status(s1.id, 'COMPLETED');
  await call('ops', 'POST', `/sessions/${s1.id}/certificates`);

  const s2 = await newSession('OSH-201', -9, 1, { trainerIds: [trainerIds[1]] });
  await status(s2.id, 'OPEN');
  const s2e = await enrol(s2.id, [...people[3], ...people[4].slice(0, 2)]);
  await status(s2.id, 'IN_PROGRESS');
  await mark(s2.id, s2e.confirmed.map((e) => e.id), ['PRESENT']);
  await status(s2.id, 'COMPLETED');
  await call('ops', 'POST', `/sessions/${s2.id}/certificates`);

  // Invoices: one paid in full, one part paid, one overdue (draft due date set in the past before issuing).
  const inv = async (companyId: string, sessionId: string) => call('finance', 'POST', '/invoices', { companyId, sessionId, taxRateBp: 800, dueInDays: 30 });
  const paid = await inv(companyIds[0], s1.id);
  await call('finance', 'POST', `/invoices/${paid.id}/issue`);
  await call('finance', 'POST', `/invoices/${paid.id}/payments`, { amountSen: paid.totalSen, method: 'BANK_TRANSFER', paidOn: day(-5), note: 'Paid in full' });
  const part = await inv(companyIds[1], s1.id);
  await call('finance', 'POST', `/invoices/${part.id}/issue`);
  await call('finance', 'POST', `/invoices/${part.id}/payments`, { amountSen: Math.floor(part.totalSen / 2), method: 'CHEQUE', paidOn: day(-2), note: 'First instalment' });
  const late = await inv(companyIds[3], s2.id);
  await call('finance', 'PATCH', `/invoices/${late.id}`, { dueDate: day(-12) });
  await call('finance', 'POST', `/invoices/${late.id}/issue`);

  log('Running, open and draft sessions');
  const s3 = await newSession('CS-105', 0, 1, { trainerIds: [trainerIds[1]] });
  await status(s3.id, 'OPEN');
  const s3e = await enrol(s3.id, [...people[2], people[5][0]]);
  await status(s3.id, 'IN_PROGRESS');
  await mark(s3.id, s3e.confirmed.slice(0, 2).map((e) => e.id), ['PRESENT']); // the rest still to record
  const s4 = await newSession('DM-110', 10, 2, { capacity: 4, trainerIds: [trainerIds[2]] });
  await status(s4.id, 'OPEN');
  await enrol(s4.id, [...people[2].slice(0, 2), ...people[5].slice(1, 4), people[1][0]], true); // 4 seats, the rest wait
  const s5 = await newSession('PM-301', 24, 3, { trainerIds: [trainerIds[0]] });
  await status(s5.id, 'OPEN');
  await enrol(s5.id, people[4].slice(0, 3));
  if (courseIds['XL-ADV']) await newSession('XL-ADV', 40, 2, { companyId: companyIds[0] }); // stays a draft in-house session

  log('Training requests at different stages');
  const req = (company: number, code: string, count: number, startOffset: number) =>
    call('ops', 'POST', '/training-requests', {
      companyId: companyIds[company], courseId: courseIds[code], participantCount: count,
      preferredStart: day(startOffset), preferredEnd: day(startOffset + 1), deliveryMode: 'IN_PERSON',
    });
  await req(1, 'LDR-101', 12, 45); // stays a draft
  const r2 = await req(2, 'DM-110', 15, 35);
  await call('ops', 'POST', `/training-requests/${r2.id}/submit`);
  const r3 = await req(3, 'OSH-201', 30, 28);
  await call('ops', 'POST', `/training-requests/${r3.id}/submit`);
  await call('admin', 'POST', `/training-requests/${r3.id}/decision`, { decision: 'APPROVED', comment: 'Scope and fee look right' });
  const r4 = await req(4, 'PM-301', 10, 50);
  await call('ops', 'POST', `/training-requests/${r4.id}/submit`);
  await call('admin', 'POST', `/training-requests/${r4.id}/decision`, { decision: 'APPROVED' });
  await call('manager', 'POST', `/training-requests/${r4.id}/decision`, { decision: 'APPROVED', comment: 'Approved within the quarterly budget' });
  const r5 = await req(5, 'CS-105', 8, 21);
  await call('ops', 'POST', `/training-requests/${r5.id}/submit`);
  await call('admin', 'POST', `/training-requests/${r5.id}/decision`, { decision: 'REJECTED', comment: 'Client has not confirmed a budget yet' });

  log('One AI proposal waiting for review');
  await call('ops', 'POST', '/ai/email-extractions', {
    emailText: `From: Nurul Huda <nurul.huda@aurora.example>\nSubject: Training for our new supervisors\nCompany: ${COMPANIES[0].name}\n\nHi, we would like Leadership Essentials for 14 supervisors, around ${day(60)} to ${day(61)}. We prefer in-person at your centre.\nThank you, Nurul`,
  });

  log('Done. Sign in as admin@trainflow.test (password in prisma/seed.ts).');
}

main().catch((e) => { console.error(String(e instanceof Error ? e.message : e)); process.exit(1); });
