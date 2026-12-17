import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { appRoot } from './openapi/openapi.tokens.js';
import type { NextFunction, Request, Response } from 'express';

// Shared by main.ts and the e2e tests so both run the exact same configuration.
export function configureApp(app: INestApplication) {
  const express = app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void; disable: (k: string) => void };
  // The web app forwards /api/v1 to this server, so the real client address is the first X-Forwarded-For hop.
  // (Anyone reaching the API directly could forge that header; the per-account login limit covers that case.)
  express.set('trust proxy', 1);
  express.disable('x-powered-by');
  app.setGlobalPrefix('api/v1');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'"); // the API serves data, never pages
    res.setHeader('Cache-Control', 'no-store'); // responses carry personal data, PDFs and CSVs: never cached by browsers or proxies
    next();
  });
  app.use(cookieParser());
  appRoot.app = app; // lets the OpenAPI route read this app's routes
}
