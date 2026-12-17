import { parseEnv } from './env.js';

const base = { DATABASE_URL: 'postgresql://u:secret@localhost:5432/db' };

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.PUBLIC_WEB_URL).toBe('http://localhost:3000');
  });

  it('requires DATABASE_URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a bad port and a bad URL, and names every problem', () => {
    expect(() => parseEnv({ ...base, PORT: 'abc', PUBLIC_WEB_URL: 'nope' })).toThrow(/PORT[\s\S]*PUBLIC_WEB_URL/);
  });

  it('never prints secret values in the error', () => {
    try {
      parseEnv({ DATABASE_URL: 'mysql://u:secret@h/db' });
      throw new Error('should have thrown');
    } catch (e) {
      expect((e as Error).message).not.toContain('secret');
    }
  });
});
