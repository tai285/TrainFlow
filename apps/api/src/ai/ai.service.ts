import { ConflictException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { pageMeta } from '../common/pagination.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/client.js';
import { RequestsService } from '../requests/requests.service.js';
import type { AcceptExtractionDto, CreateExtractionDto, ListExtractionsQuery, RejectExtractionDto } from './ai.schemas.js';
import { AI_PROVIDER, extractedRequestSchema, type AiProvider, type ExtractedRequest } from './ai.types.js';

const HOURLY_LIMIT = 20; // keeps a runaway client (or a stolen session) from running up AI cost
const notFound = () => new NotFoundException({ code: 'EXTRACTION_NOT_FOUND', message: 'Extraction not found' });

const view = (e: Prisma.AiExtractionGetPayload<{ include: { suggestedCompany: { select: { id: true; name: true; reference: true } }; suggestedCourse: { select: { id: true; name: true; code: true } }; createdBy: { select: { id: true; fullName: true } } } }>) => ({
  id: e.id, provider: e.provider, status: e.status, sourceText: e.sourceText, extracted: e.extracted as ExtractedRequest | null,
  issues: e.issues as string[] | null, suggestedCompany: e.suggestedCompany, suggestedCourse: e.suggestedCourse,
  requestId: e.requestId, rejectReason: e.rejectReason, createdBy: e.createdBy, createdAt: e.createdAt, decidedAt: e.decidedAt,
});
const include = {
  suggestedCompany: { select: { id: true, name: true, reference: true } },
  suggestedCourse: { select: { id: true, name: true, code: true } },
  createdBy: { select: { id: true, fullName: true } },
} as const;

@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly requests: RequestsService,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
  ) {}

  async list(q: ListExtractionsQuery) {
    const where: Prisma.AiExtractionWhereInput = q.status ? { status: q.status } : {};
    const [total, rows] = await Promise.all([
      this.prisma.aiExtraction.count({ where }),
      this.prisma.aiExtraction.findMany({ where, include, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { items: rows.map(view), meta: pageMeta(q.page, q.pageSize, total) };
  }

  async get(id: string) {
    const e = await this.prisma.aiExtraction.findUnique({ where: { id }, include });
    if (!e) throw notFound();
    return view(e);
  }

  async extract(dto: CreateExtractionDto, user: AuthUser) {
    const recent = await this.prisma.aiExtraction.count({ where: { createdById: user.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
    if (recent >= HOURLY_LIMIT) {
      throw new HttpException({ code: 'RATE_LIMITED', message: `Limit of ${HOURLY_LIMIT} extractions per hour reached. Try again later.` }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const courses = await this.prisma.course.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true } });

    // Whatever the provider says is untrusted until it passes the strict schema.
    let raw: unknown;
    let providerError: string | null = null;
    try {
      raw = await this.provider.extract(dto.emailText, { courseNames: courses.map((c) => c.name) });
    } catch {
      providerError = 'The AI provider could not be reached or failed';
    }
    const parsed = providerError ? null : extractedRequestSchema.safeParse(raw);
    const issues = providerError
      ? [providerError]
      : parsed && !parsed.success ? parsed.error.issues.map((i) => `${i.path.join('.') || 'response'}: ${i.message}`).slice(0, 10) : null;
    const extracted = parsed?.success ? parsed.data : null;

    const company = extracted ? await this.matchCompany(extracted) : null;
    const course = extracted?.courseName ? courses.find((c) => c.name.toLowerCase() === extracted.courseName!.toLowerCase()) ?? null : null;

    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.aiExtraction.create({
        data: {
          provider: this.provider.name,
          sourceText: dto.emailText,
          extracted: extracted ?? undefined,
          issues: issues ?? undefined,
          suggestedCompanyId: company?.id ?? null,
          suggestedCourseId: course?.id ?? null,
          status: extracted ? 'PENDING_REVIEW' : 'FAILED',
          createdById: user.id,
        },
        include,
      });
      await this.audit.record(tx, {
        userId: user.id, action: extracted ? 'EXTRACT' : 'EXTRACT_FAILED', entity: 'AiExtraction', entityId: created.id,
        after: { provider: created.provider, status: created.status, confidence: extracted?.confidence ?? null },
      });
      return created;
    });
    return view(row);
  }

  // Matches only against real records; the AI never gets to name a record id itself.
  private async matchCompany(x: ExtractedRequest) {
    if (x.contactEmail) {
      const byContact = await this.prisma.companyContact.findFirst({
        where: { email: { equals: x.contactEmail, mode: 'insensitive' }, company: { status: 'ACTIVE' } },
        select: { company: { select: { id: true } } },
      });
      if (byContact) return byContact.company;
    }
    if (x.companyName) {
      const rows = await this.prisma.company.findMany({ where: { status: 'ACTIVE', name: { equals: x.companyName, mode: 'insensitive' } }, select: { id: true }, take: 2 });
      if (rows.length === 1) return rows[0]; // an ambiguous name is left for the person to choose
    }
    return null;
  }

  async accept(id: string, dto: AcceptExtractionDto, user: AuthUser) {
    const requestId = await this.prisma.$transaction(async (tx) => {
      // Two people accepting the same proposal queue here; the second sees it already decided.
      await tx.$queryRaw`SELECT id FROM ai_extractions WHERE id = ${id}::uuid FOR UPDATE`;
      const e = await tx.aiExtraction.findUnique({ where: { id } });
      if (!e) throw notFound();
      if (e.status !== 'PENDING_REVIEW') throw new ConflictException({ code: 'EXTRACTION_NOT_PENDING', message: 'This proposal was already decided or cannot be accepted' });
      // Always a DRAFT, always AI_EMAIL: submitting and approving stay with people and the normal workflow.
      const request = await this.requests.createInTx(tx, { ...dto, source: 'AI_EMAIL' }, user);
      await tx.aiExtraction.update({ where: { id }, data: { status: 'ACCEPTED', requestId: request.id, decidedById: user.id, decidedAt: new Date() } });
      await this.audit.record(tx, {
        userId: user.id, action: 'ACCEPT', entity: 'AiExtraction', entityId: id,
        after: { requestId: request.id, reference: request.reference },
      });
      return request.id;
    });
    return { requestId };
  }

  async reject(id: string, dto: RejectExtractionDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ai_extractions WHERE id = ${id}::uuid FOR UPDATE`;
      const e = await tx.aiExtraction.findUnique({ where: { id } });
      if (!e) throw notFound();
      if (e.status !== 'PENDING_REVIEW') throw new ConflictException({ code: 'EXTRACTION_NOT_PENDING', message: 'This proposal was already decided or cannot be rejected' });
      await tx.aiExtraction.update({ where: { id }, data: { status: 'REJECTED', rejectReason: dto.reason, decidedById: user.id, decidedAt: new Date() } });
      await this.audit.record(tx, { userId: user.id, action: 'REJECT', entity: 'AiExtraction', entityId: id, after: { reason: dto.reason } });
    });
    return this.get(id);
  }
}
