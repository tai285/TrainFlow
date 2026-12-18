import {
  createCompanySchema,
  listCompaniesSchema,
  updateCompanySchema,
} from './companies.schemas.js';
import { formatCompanyReference } from './companies.service.js';

describe('createCompanySchema', () => {
  it('trims the name and turns blank optional fields into null', () => {
    const r = createCompanySchema.parse({ name: '  ABC Tech Sdn Bhd ', industry: '  ', email: '', phone: '' });
    expect(r.name).toBe('ABC Tech Sdn Bhd');
    expect(r.industry).toBeNull();
    expect(r.email).toBeNull();
    expect(r.phone).toBeNull();
  });

  it('normalises registration numbers (trim + uppercase)', () => {
    expect(createCompanySchema.parse({ name: 'ABC', registrationNo: ' abc-123 ' }).registrationNo).toBe('ABC-123');
  });

  it('treats a blank registration number as "not supplied"', () => {
    expect(createCompanySchema.parse({ name: 'ABC', registrationNo: '   ' }).registrationNo).toBeNull();
  });

  it.each([
    ['too-short name', { name: 'A' }],
    ['missing name', {}],
    ['bad email', { name: 'ABC', email: 'nope' }],
    ['bad phone', { name: 'ABC', phone: 'call me' }],
  ])('rejects %s', (_label, input) => {
    expect(createCompanySchema.safeParse(input).success).toBe(false);
  });
});

describe('updateCompanySchema', () => {
  it('requires at least one field', () => {
    expect(updateCompanySchema.safeParse({}).success).toBe(false);
    expect(updateCompanySchema.safeParse({ name: 'New Name' }).success).toBe(true);
  });

  it('allows clearing an optional field with null or blank', () => {
    expect(updateCompanySchema.parse({ industry: '' }).industry).toBeNull();
    expect(updateCompanySchema.parse({ industry: null }).industry).toBeNull();
  });
});

describe('listCompaniesSchema', () => {
  it('applies defaults', () => {
    expect(listCompaniesSchema.parse({})).toMatchObject({ page: 1, pageSize: 20, sort: 'createdAt', order: 'desc' });
  });

  it('coerces query-string numbers and caps page size at 100', () => {
    expect(listCompaniesSchema.parse({ page: '3', pageSize: '50' })).toMatchObject({ page: 3, pageSize: 50 });
    expect(listCompaniesSchema.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(listCompaniesSchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('rejects unknown sort columns (no arbitrary column names reach the database)', () => {
    expect(listCompaniesSchema.safeParse({ sort: 'passwordHash' }).success).toBe(false);
  });
});

describe('formatCompanyReference', () => {
  it('zero-pads to six digits', () => {
    expect(formatCompanyReference(1n)).toBe('COM-000001');
    expect(formatCompanyReference(123)).toBe('COM-000123');
  });

  it('keeps growing past six digits', () => {
    expect(formatCompanyReference(1234567n)).toBe('COM-1234567');
  });
});
