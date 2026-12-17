import { parseOperations, typeOf } from "./parse";

const doc = {
  paths: {
    "/api/v1/users": {
      post: {
        tags: ["Users"], description: "Requires: user:manage.", security: [{ cookieAuth: [] }], "x-permissions": ["user:manage"],
        requestBody: { content: { "application/json": { schema: { type: "object", required: ["email"], properties: { email: { type: "string", format: "email" }, role: { enum: ["ADMIN", "TRAINER"] } } } } } },
      },
      get: { tags: ["Users"], description: "x", security: [{ cookieAuth: [] }], "x-permissions": ["user:manage"], parameters: [{ name: "page", in: "query", schema: { type: "integer" } }] },
    },
    "/api/v1/verify/{code}": { get: { tags: ["Certificates"], description: "Public", "x-permissions": [], parameters: [{ name: "code", in: "path", required: true, schema: { type: "string" } }] } },
  },
};

describe("parseOperations", () => {
  const ops = parseOperations(doc);
  it("lists every operation, sorted by tag then path then method, without the /api/v1 prefix", () => {
    expect(ops.map((o) => `${o.method} ${o.path}`)).toEqual(["GET /verify/{code}", "GET /users", "POST /users"]);
  });
  it("shows body fields with their type and whether they are required", () => {
    expect(ops.find((o) => o.method === "POST")!.body).toEqual([
      { name: "email", type: "string (email)", required: true },
      { name: "role", type: '"ADMIN" | "TRAINER"', required: false },
    ]);
  });
  it("marks routes without a security requirement as public and keeps permissions", () => {
    expect(ops.find((o) => o.path === "/verify/{code}")!.isPublic).toBe(true);
    expect(ops.find((o) => o.method === "POST")).toMatchObject({ isPublic: false, permissions: ["user:manage"] });
  });
  it("names parameters with where they live", () => {
    expect(ops.find((o) => o.method === "GET" && o.path === "/users")!.params).toEqual([{ name: "page (query)", type: "integer", required: false }]);
  });
});

describe("typeOf", () => {
  it.each([
    [{ type: "array", items: { type: "string" } }, "string[]"],
    [{ anyOf: [{ type: "string" }, { type: "null" }] }, "string | null"],
    [{ const: true }, "true"],
    [undefined, "any"],
  ])("%j -> %s", (schema, expected) => expect(typeOf(schema as never)).toBe(expected));
});
