// The module needs the running application to read its routes; main.ts and the tests hand it over after creation.
export const APP_ROOT = Symbol('APP_ROOT');
export const appRoot: { app: import('@nestjs/common').INestApplication | null } = { app: null };
