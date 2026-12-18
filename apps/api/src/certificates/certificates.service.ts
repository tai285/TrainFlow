import { randomBytes } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { pageMeta } from '../common/pagination.js';
import { nextReference } from '../common/reference.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Certificate, Prisma } from '../generated/client.js';
import type { ListCertificatesQuery, RevokeCertificateDto } from './certificates.schemas.js';

const notFound = () => new NotFoundException({ code: 'CERTIFICATE_NOT_FOUND', message: 'Certificate not found' });
const sessionNotFound = () => new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Training session not found' });

const myDate = (d: Date) =>
  new Intl.DateTimeFormat('en-MY', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' }).format(d);

@Injectable()
export class CertificatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // Issues a certificate to everyone who attended a completed session and has none yet.
  // Safe to call again: people who already have one are skipped (unique enrolment_id is the backstop).
  async issueForSession(sessionId: string, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM training_sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
      const session = await tx.trainingSession.findUnique({ where: { id: sessionId }, include: { course: true } });
      if (!session) throw sessionNotFound();
      if (session.status !== 'COMPLETED') {
        throw new ConflictException({
          code: 'SESSION_NOT_COMPLETED',
          message: 'Certificates are issued after the session is completed',
        });
      }
      const enrolments = await tx.enrolment.findMany({
        where: { sessionId, status: 'COMPLETED' },
        orderBy: { createdAt: 'asc' },
        include: {
          participant: { select: { fullName: true, company: { select: { name: true } } } },
          attendance: { select: { status: true } },
          certificate: { select: { id: true } },
        },
      });
      const attended = enrolments.filter((e) => e.attendance && (e.attendance.status === 'PRESENT' || e.attendance.status === 'LATE'));
      const todo = attended.filter((e) => !e.certificate);
      const issued: Certificate[] = [];
      for (const e of todo) {
        const cert = await tx.certificate.create({
          data: {
            reference: await nextReference(tx, 'CER'),
            verificationCode: randomBytes(9).toString('base64url'),
            enrolmentId: e.id,
            sessionId,
            participantName: e.participant.fullName,
            companyName: e.participant.company.name,
            courseName: session.course.name,
            courseCode: session.course.code,
            sessionStart: session.startsAt,
            sessionEnd: session.endsAt,
            issuedById: user.id,
          },
        });
        await this.audit.record(tx, {
          userId: user.id, action: 'ISSUE', entity: 'Certificate', entityId: cert.id,
          after: { reference: cert.reference, enrolmentId: e.id },
        });
        issued.push(cert);
      }
      return {
        issued: issued.length,
        alreadyIssued: attended.length - todo.length,
        notEligible: enrolments.length - attended.length, // absent, excused or never marked
        certificates: issued,
      };
    });
  }

  async list(q: ListCertificatesQuery) {
    const where: Prisma.CertificateWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.sessionId ? { sessionId: q.sessionId } : {}),
      ...(q.search
        ? {
            OR: [
              { reference: { contains: q.search, mode: 'insensitive' } },
              { participantName: { contains: q.search, mode: 'insensitive' } },
              { courseName: { contains: q.search, mode: 'insensitive' } },
              { companyName: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.certificate.findMany({
        where, orderBy: { issuedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      }),
      this.prisma.certificate.count({ where }),
    ]);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  }

  async get(id: string) {
    const c = await this.prisma.certificate.findUnique({ where: { id } });
    if (!c) throw notFound();
    return c;
  }

  async revoke(id: string, dto: RevokeCertificateDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM certificates WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.certificate.findUnique({ where: { id } });
      if (!before) throw notFound();
      if (before.status === 'REVOKED') {
        throw new ConflictException({ code: 'ALREADY_REVOKED', message: 'This certificate is already revoked' });
      }
      const after = await tx.certificate.update({
        where: { id },
        data: { status: 'REVOKED', revokedAt: new Date(), revokedById: user.id, revokeReason: dto.reason },
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'REVOKE', entity: 'Certificate', entityId: id,
        before: { status: 'ISSUED' }, after: { status: 'REVOKED', reason: dto.reason },
      });
      return after;
    });
  }

  // Public: tells a third party whether a code is genuine. Shows no company, email or other personal data.
  async verify(code: string) {
    const c = await this.prisma.certificate.findUnique({ where: { verificationCode: code } });
    if (!c) throw notFound();
    return {
      valid: c.status === 'ISSUED',
      status: c.status,
      reference: c.reference,
      participantName: c.participantName,
      courseName: c.courseName,
      sessionStart: c.sessionStart,
      sessionEnd: c.sessionEnd,
      issuedAt: c.issuedAt,
      revokedAt: c.revokedAt,
    };
  }

  async pdf(id: string, verifyBaseUrl: string): Promise<{ filename: string; buffer: Buffer }> {
    const c = await this.get(id);
    if (c.status === 'REVOKED') {
      throw new ConflictException({ code: 'CERTIFICATE_REVOKED', message: 'A revoked certificate cannot be downloaded' });
    }
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 50, info: { Title: `Certificate ${c.reference}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (d: Buffer) => chunks.push(d));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

    const w = doc.page.width;
    doc.rect(25, 25, w - 50, doc.page.height - 50).lineWidth(2).stroke('#1e3a5f');
    doc.fillColor('#1e3a5f').font('Helvetica-Bold').fontSize(34).text('Certificate of Completion', 0, 100, { align: 'center' });
    doc.fillColor('#444').font('Helvetica').fontSize(14).text('This certifies that', 0, 170, { align: 'center' });
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(28).text(c.participantName, 0, 200, { align: 'center' });
    doc.fillColor('#444').font('Helvetica').fontSize(14).text('has successfully completed the training course', 0, 250, { align: 'center' });
    doc.fillColor('#1e3a5f').font('Helvetica-Bold').fontSize(22).text(`${c.courseName} (${c.courseCode})`, 60, 280, { align: 'center', width: w - 120 });
    const sameDay = myDate(c.sessionStart) === myDate(c.sessionEnd);
    doc.fillColor('#444').font('Helvetica').fontSize(13)
      .text(sameDay ? myDate(c.sessionStart) : `${myDate(c.sessionStart)} to ${myDate(c.sessionEnd)}`, 0, 340, { align: 'center' });
    doc.fontSize(10).text(`Certificate no. ${c.reference}  |  Issued ${myDate(c.issuedAt)}`, 0, 440, { align: 'center' });
    doc.text(`Verify at ${verifyBaseUrl}/verify/${c.verificationCode}`, 0, 456, { align: 'center' });
    doc.fontSize(8).fillColor('#888').text('TrainFlow demo project. Fictional training provider; not an official HRD Corp document.', 0, 500, { align: 'center' });
    doc.end();
    return { filename: `${c.reference}.pdf`, buffer: await done };
  }
}
