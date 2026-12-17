import { vi } from "vitest";
import { api, ApiError } from "./api-client";
import { fail, mockApi, ok } from "@/test/helpers";

afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("unwraps { success, data }", async () => {
    mockApi({ "GET /thing": ok({ a: 1 }) });
    expect(await api("/thing")).toEqual({ a: 1 });
  });

  it("sends query parameters but drops empty ones", async () => {
    const f = vi.fn<(url: string) => Promise<Response>>(async () => new Response(JSON.stringify({ success: true, data: null })));
    vi.stubGlobal("fetch", f);
    await api("/x", { query: { page: 2, search: "", status: undefined, flag: false } });
    expect(f.mock.calls[0][0]).toBe("/api/v1/x?page=2&flag=false");
  });

  it("turns an error response into an ApiError with status, code and field messages", async () => {
    mockApi({ "POST /x": fail(400, "VALIDATION_ERROR", "Invalid", [{ path: "email", message: "Bad email" }, { path: "email", message: "ignored second" }]) });
    const e = await api("/x", { method: "POST", body: {} }).catch((err: unknown) => err);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).status).toBe(400);
    expect((e as ApiError).fieldErrors).toEqual({ email: "Bad email" });
  });

  it("only reads field errors from validation errors", async () => {
    mockApi({ "GET /x": fail(409, "CONFLICT", "Nope", [{ path: "a", message: "b" }]) });
    const e = (await api("/x").catch((err: unknown) => err)) as ApiError;
    expect(e.fieldErrors).toEqual({});
  });

  it("explains a network failure in plain words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("failed"); }));
    const e = (await api("/x").catch((err: unknown) => err)) as ApiError;
    expect(e.code).toBe("NETWORK_ERROR");
    expect(e.message).toMatch(/cannot reach the server/i);
  });

  it("copes with a non-JSON error page", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>502</html>", { status: 502 })));
    const e = (await api("/x").catch((err: unknown) => err)) as ApiError;
    expect(e.status).toBe(502);
    expect(e.message).toBe("Something went wrong");
  });
});
