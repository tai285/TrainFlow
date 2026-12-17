import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

// Sliding-window counters kept in memory. Good enough for a single API process; with several instances each keeps
// its own count (a shared store such as Redis would be the next step), so the real limit is at most N times higher.
@Injectable()
export class RateLimiter {
  private readonly buckets = new Map<string, { times: number[]; windowMs: number }>();
  private calls = 0;

  private live(key: string, windowMs: number, now: number): number[] {
    const b = this.buckets.get(key);
    const times = (b?.times ?? []).filter((t) => t > now - windowMs);
    this.buckets.set(key, { times, windowMs });
    return times;
  }

  /** Seconds until `key` may act again, or 0 if it is under the limit. Records nothing. */
  blockedFor(key: string, max: number, windowMs: number, now = Date.now()): number {
    const times = this.live(key, windowMs, now);
    if (times.length < max) return 0;
    return Math.max(1, Math.ceil((times[times.length - max] + windowMs - now) / 1000));
  }

  record(key: string, windowMs: number, now = Date.now()) {
    this.live(key, windowMs, now).push(now);
    this.prune(now);
  }

  reset(key: string) {
    this.buckets.delete(key);
  }

  /** Counts this call, or returns the seconds to wait if the limit was already reached. */
  hit(key: string, max: number, windowMs: number, now = Date.now()): number {
    const wait = this.blockedFor(key, max, windowMs, now);
    if (wait === 0) this.record(key, windowMs, now);
    return wait;
  }

  // Keeps memory bounded: forget keys whose events have all aged out.
  private prune(now: number) {
    if (++this.calls % 500 !== 0) return;
    for (const [k, b] of this.buckets) {
      if (b.times.length === 0 || b.times[b.times.length - 1] <= now - b.windowMs) this.buckets.delete(k);
    }
  }
}

export const tooManyRequests = (seconds: number) =>
  new HttpException(
    { code: 'RATE_LIMITED', message: `Too many attempts. Try again in ${seconds} seconds.`, retryAfter: seconds },
    HttpStatus.TOO_MANY_REQUESTS,
  );
