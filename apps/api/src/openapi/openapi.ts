import 'reflect-metadata';
import { ModulesContainer } from '@nestjs/core';
import type { INestApplication, Type } from '@nestjs/common';
import { z, type ZodType } from 'zod';
import { IS_PUBLIC_KEY, PERMISSIONS_KEY } from '../common/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';

// Builds the OpenAPI 3.1 document from what the running app really enforces: the routes Nest registered, the Zod
// schemas that validate each input, and the @Public / @RequirePermissions metadata. Nothing is written by hand, so the
// document cannot drift from the code.

type Json = Record<string, unknown>;
// Constants from @nestjs/common (PATH_METADATA, METHOD_METADATA, ROUTE_ARGS_METADATA) and RouteParamtypes.
const PATH = 'path';
const METHOD = 'method';
const ROUTE_ARGS = '__routeArguments__';
const PARAMTYPE = { BODY: 3, QUERY: 4, PARAM: 5 } as const;
const HTTP = ['get', 'post', 'put', 'delete', 'patch', 'all', 'options', 'head'] as const;

interface RouteArg { index: number; data?: unknown; pipes?: unknown[] }

const joinPath = (...parts: string[]) => '/' + parts.flatMap((p) => p.split('/')).filter(Boolean).join('/');
const toOpenApiPath = (p: string) => p.replace(/:([A-Za-z0-9_]+)/g, '{$1}');

function jsonSchema(schema: ZodType, io: 'input' | 'output' = 'input'): Json {
  // transforms and preprocessors have no JSON Schema form; `any` keeps them as "anything" instead of failing.
  const s = z.toJSONSchema(schema, { io, unrepresentable: 'any', target: 'draft-2020-12' }) as Json;
  delete s.$schema;
  return slim(s) as Json;
}

// Zod writes a long regular expression next to every `format` (uuid, date-time, email...). The format already says it,
// and the expressions make the document huge and unreadable, so they are dropped.
const FORMATS = new Set(['uuid', 'date-time', 'date', 'email', 'uri']);
function slim(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(slim);
  if (node && typeof node === 'object') {
    const o = node as Json;
    const drop = typeof o.format === 'string' && FORMATS.has(o.format);
    return Object.fromEntries(Object.entries(o).filter(([k]) => !(drop && k === 'pattern')).map(([k, v]) => [k, slim(v)]));
  }
  return node;
}

function zodFromPipes(args: RouteArg[]): ZodType | null {
  for (const a of args) for (const p of a.pipes ?? []) if (p instanceof ZodValidationPipe) return p.schema;
  return null;
}

const ERROR_REF = { $ref: '#/components/schemas/ErrorResponse' };
// Shared error answers live once under components.responses and are referenced from each operation.
const ERRORS: Record<number, [string, string]> = {
  400: ['ValidationFailed', 'Validation failed'],
  401: ['NotSignedIn', 'Not signed in'],
  403: ['MissingPermission', 'Missing permission'],
  404: ['NotFound', 'Not found'],
  409: ['Conflict', 'Conflicts with the current state'],
  429: ['RateLimited', 'Too many attempts; see the Retry-After header'],
};
const errorResponse = (status: number) => ({ $ref: `#/components/responses/${ERRORS[status][0]}` });

export function buildOpenApi(app: INestApplication, info: { title: string; version: string }): Json {
  const container = app.get(ModulesContainer);
  const prefix = 'api/v1';
  const paths: Record<string, Record<string, Json>> = {};
  const seen = new Set<Type>();

  for (const mod of container.values()) {
    for (const wrapper of mod.controllers.values()) {
      const cls = wrapper.metatype as Type | null;
      if (!cls || seen.has(cls)) continue;
      seen.add(cls);
      const base = (Reflect.getMetadata(PATH, cls) as string | undefined) ?? '';
      const tag = cls.name.replace(/Controller$/, '');
      const classPermissions = Reflect.getMetadata(PERMISSIONS_KEY, cls) as string[] | undefined;
      const classPublic = Reflect.getMetadata(IS_PUBLIC_KEY, cls) as boolean | undefined;

      for (const name of Object.getOwnPropertyNames(cls.prototype)) {
        const handler = (cls.prototype as Record<string, unknown>)[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD, handler) as number | undefined;
        const sub = Reflect.getMetadata(PATH, handler) as string | undefined;
        if (method === undefined || sub === undefined) continue; // not a route

        const isPublic = (Reflect.getMetadata(IS_PUBLIC_KEY, handler) as boolean | undefined) ?? classPublic ?? false;
        const permissions = (Reflect.getMetadata(PERMISSIONS_KEY, handler) as string[] | undefined) ?? classPermissions ?? [];
        const httpCode = Reflect.getMetadata('__httpCode__', handler) as number | undefined;
        const verb = HTTP[method];
        const fullPath = toOpenApiPath(joinPath(prefix, base, sub));

        const argMap = (Reflect.getMetadata(ROUTE_ARGS, cls, name) as Record<string, RouteArg> | undefined) ?? {};
        const byType = (t: number) => Object.entries(argMap).filter(([k]) => Number(k.split(':')[0]) === t).map(([, v]) => v);

        const parameters: Json[] = [];
        for (const m of fullPath.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
          const arg = byType(PARAMTYPE.PARAM).find((a) => a.data === m[1]);
          const schema = arg ? zodFromPipes([arg]) : null;
          parameters.push({ name: m[1], in: 'path', required: true, schema: schema ? jsonSchema(schema) : { type: 'string' } });
        }
        const querySchema = zodFromPipes(byType(PARAMTYPE.QUERY));
        if (querySchema) {
          const js = jsonSchema(querySchema);
          const required = new Set((js.required as string[] | undefined) ?? []);
          for (const [pname, pschema] of Object.entries((js.properties as Record<string, Json> | undefined) ?? {})) {
            parameters.push({ name: pname, in: 'query', required: required.has(pname), schema: pschema });
          }
        }
        const bodySchema = zodFromPipes(byType(PARAMTYPE.BODY));

        const status = String(httpCode ?? (verb === 'post' ? 201 : 200));
        const isFile = /\.csv$|\/pdf$/.test(fullPath);
        const op: Json = {
          operationId: `${cls.name}_${name}`,
          tags: [tag],
          summary: `${verb.toUpperCase()} ${fullPath.replace(`/${prefix}`, '')}`,
          description: isPublic
            ? 'Public: no sign-in needed.'
            : permissions.length > 0 ? `Requires: ${permissions.join(' and ')}.` : 'Any signed-in user.',
          'x-permissions': permissions,
          ...(parameters.length > 0 ? { parameters } : {}),
          ...(bodySchema ? { requestBody: { required: true, content: { 'application/json': { schema: jsonSchema(bodySchema) } } } } : {}),
          ...(isPublic ? {} : { security: [{ cookieAuth: [] }] }),
          responses: {
            [status]: isFile
              ? { description: 'File download', content: { [fullPath.endsWith('.csv') ? 'text/csv' : 'application/pdf']: { schema: { type: 'string', format: 'binary' } } } }
              : { description: 'Success', content: { 'application/json': { schema: { $ref: '#/components/schemas/SuccessResponse' } } } },
            ...(bodySchema || querySchema || parameters.length > 0 ? { 400: errorResponse(400) } : {}),
            ...(isPublic ? {} : { 401: errorResponse(401) }),
            ...(permissions.length > 0 ? { 403: errorResponse(403) } : {}),
            ...(fullPath.includes('{') ? { 404: errorResponse(404) } : {}),
            ...(verb !== 'get' ? { 409: errorResponse(409) } : {}),
            ...(isPublic || fullPath.endsWith('/auth/login') || fullPath.includes('/ai/email-extractions') ? { 429: errorResponse(429) } : {}),
          },
        };
        (paths[fullPath] ??= {})[verb] = op;
      }
    }
  }

  const sortedPaths = Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b)));
  return {
    openapi: '3.1.0',
    info: {
      ...info,
      description:
        'TrainFlow API. Generated from the running code. Every success is { success: true, data }; every error is { success: false, error: { code, message, details? } }. Sign in with POST /auth/login; the session is an HTTP-only cookie.',
    },
    servers: [{ url: '/' }],
    paths: sortedPaths,
    components: {
      responses: Object.fromEntries(
        Object.values(ERRORS).map(([name, description]) => [name, { description, content: { 'application/json': { schema: ERROR_REF } } }]),
      ),
      securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'tf_session' } },
      schemas: {
        SuccessResponse: { type: 'object', required: ['success', 'data'], properties: { success: { const: true }, data: {} } },
        ErrorResponse: {
          type: 'object',
          required: ['success', 'error'],
          properties: {
            success: { const: false },
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: { code: { type: 'string', examples: ['VALIDATION_ERROR'] }, message: { type: 'string' }, details: {} },
            },
          },
        },
      },
    },
  };
}
