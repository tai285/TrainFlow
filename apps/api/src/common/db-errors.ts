import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/client.js';

// A UNIQUE index is the real guard against races. When two requests collide,
// the loser gets a clean 409 with a stable error code instead of a 500.
export function uniqueViolation(e: unknown, code: string, message: string): unknown {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    return new ConflictException({ code, message });
  }
  return e;
}
