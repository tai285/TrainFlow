import { Redis as IORedis } from 'ioredis';

export interface Config {
  databaseUrl: string;
  redisUrl: string;
  publicWebUrl: string;
  emailFrom: string;
  queueName: string;
  /** Optional. When set, the worker also keeps the MongoDB activity feed up to date. */
  mongoUrl?: string;
}

// Checked at start-up so a bad setting stops the worker with a readable message. Values are never printed.
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const problems: string[] = [];
  const need = (key: string, re: RegExp, what: string) => {
    const v = env[key];
    if (!v || !re.test(v)) problems.push(`  - ${key}: must be ${what}`);
    return v ?? '';
  };
  const databaseUrl = need('DATABASE_URL', /^postgres(ql)?:\/\//, 'a postgres:// URL');
  const redisUrl = need('REDIS_URL', /^rediss?:\/\//, 'a redis:// URL');
  const publicWebUrl = env.PUBLIC_WEB_URL ?? 'http://localhost:3000';
  if (!/^https?:\/\//.test(publicWebUrl)) problems.push('  - PUBLIC_WEB_URL: must be an http(s) URL');
  const mongoUrl = env.MONGO_URL || undefined;
  if (mongoUrl && !/^mongodb(\+srv)?:\/\//.test(mongoUrl)) problems.push('  - MONGO_URL: must be a mongodb:// URL');
  if (problems.length > 0) throw new Error(`Invalid worker configuration:\n${problems.join('\n')}`);
  return {
    databaseUrl, redisUrl, publicWebUrl, mongoUrl,
    emailFrom: env.EMAIL_FROM ?? 'TrainFlow <no-reply@trainflow.local>',
    queueName: env.OUTBOX_QUEUE ?? 'outbox',
  };
}

// BullMQ under native ESM needs an already-built client. Workers require maxRetriesPerRequest: null.
// BullMQ does not close a client it was handed, so the caller owns it and must quit() it on shutdown.
export const createRedis = (url: string) => new IORedis(url, { maxRetriesPerRequest: null });
