// Turns the generated OpenAPI document into rows for the reference page. Kept apart from the component so it can be tested.
export interface Field { name: string; type: string; required: boolean }
export interface Operation {
  key: string;
  method: string;
  path: string;
  tag: string;
  permissions: string[];
  isPublic: boolean;
  description: string;
  params: Field[];
  body: Field[];
}

type Schema = { type?: string | string[]; enum?: unknown[]; format?: string; items?: Schema; properties?: Record<string, Schema>; required?: string[]; const?: unknown; anyOf?: Schema[]; oneOf?: Schema[] };
type Doc = { paths: Record<string, Record<string, {
  tags?: string[]; description?: string; security?: unknown[]; "x-permissions"?: string[];
  parameters?: { name: string; in: string; required?: boolean; schema?: Schema }[];
  requestBody?: { content: { "application/json": { schema: Schema } } };
}>> };

export function typeOf(s: Schema | undefined): string {
  if (!s) return "any";
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(" | ");
  if (s.const !== undefined) return JSON.stringify(s.const);
  const alt = s.anyOf ?? s.oneOf;
  if (alt) return [...new Set(alt.map(typeOf))].join(" | ");
  const t = Array.isArray(s.type) ? s.type.join(" | ") : (s.type ?? "any");
  if (t === "array") return `${typeOf(s.items)}[]`;
  return s.format ? `${t} (${s.format})` : t;
}

export function parseOperations(doc: Doc): Operation[] {
  const out: Operation[] = [];
  for (const [path, verbs] of Object.entries(doc.paths)) {
    for (const [verb, op] of Object.entries(verbs)) {
      const body = op.requestBody?.content["application/json"].schema;
      const required = new Set(body?.required ?? []);
      out.push({
        key: `${verb} ${path}`,
        method: verb.toUpperCase(),
        path: path.replace(/^\/api\/v1/, ""),
        tag: op.tags?.[0] ?? "Other",
        permissions: op["x-permissions"] ?? [],
        isPublic: !op.security,
        description: op.description ?? "",
        params: (op.parameters ?? []).map((p) => ({ name: `${p.name} (${p.in})`, type: typeOf(p.schema), required: !!p.required })),
        body: Object.entries(body?.properties ?? {}).map(([name, s]) => ({ name, type: typeOf(s), required: required.has(name) })),
      });
    }
  }
  return out.sort((a, b) => a.tag.localeCompare(b.tag) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
