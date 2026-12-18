import { RateLimiter } from './rate-limit.js';

const MIN = 60_000;

describe('RateLimiter', () => {
  it('allows up to max, then reports how long to wait', () => {
    const r = new RateLimiter();
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i++) expect(r.hit('k', 3, MIN, t0 + i * 1000)).toBe(0);
    expect(r.hit('k', 3, MIN, t0 + 3000)).toBe(57); // oldest event ages out at t0 + 60s
  });

  it('lets the key through again once the window has passed', () => {
    const r = new RateLimiter();
    for (let i = 0; i < 3; i++) r.hit('k', 3, MIN, 0);
    expect(r.blockedFor('k', 3, MIN, 30_000)).toBeGreaterThan(0);
    expect(r.blockedFor('k', 3, MIN, 60_001)).toBe(0);
  });

  it('keeps keys independent and reset clears one', () => {
    const r = new RateLimiter();
    for (let i = 0; i < 2; i++) r.record('a', MIN, 0);
    expect(r.blockedFor('a', 2, MIN, 1)).toBeGreaterThan(0);
    expect(r.blockedFor('b', 2, MIN, 1)).toBe(0);
    r.reset('a');
    expect(r.blockedFor('a', 2, MIN, 1)).toBe(0);
  });

  it('blockedFor does not count by itself', () => {
    const r = new RateLimiter();
    for (let i = 0; i < 100; i++) r.blockedFor('k', 1, MIN, 0);
    expect(r.blockedFor('k', 1, MIN, 0)).toBe(0);
  });

  it('does not grow without bound: aged-out keys are forgotten', () => {
    const r = new RateLimiter();
    for (let i = 0; i < 1000; i++) r.record(`old-${i}`, MIN, 0);
    for (let i = 0; i < 1000; i++) r.record(`new-${i}`, MIN, 10 * MIN);
    // @ts-expect-error reading a private field to prove pruning happened
    expect(r.buckets.size).toBeLessThan(1600);
  });
});
