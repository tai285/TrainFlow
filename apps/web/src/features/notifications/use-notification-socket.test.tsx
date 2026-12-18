import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNotificationSocket } from "./use-notification-socket";

class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  constructor(public url: string) { FakeSocket.all.push(this); }
  close() { this.closed = true; }
  say(msg: unknown) { this.onmessage?.({ data: typeof msg === "string" ? msg : JSON.stringify(msg) }); }
}

function Probe() {
  return <p>{useNotificationSocket() ? "live" : "offline"}</p>;
}

describe("useNotificationSocket", () => {
  let client: QueryClient;
  let invalidate: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    client = new QueryClient();
    invalidate = vi.spyOn(client, "invalidateQueries");
    render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("connects to the same origin and starts offline", () => {
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0]!.url).toBe(`ws://${window.location.host}/api/v1/ws`);
    expect(screen.getByText("offline")).toBeInTheDocument();
  });

  it("goes live on ready and refreshes notifications when told something changed", () => {
    const s = FakeSocket.all[0]!;
    act(() => s.say({ type: "ready" }));
    expect(screen.getByText("live")).toBeInTheDocument();
    invalidate.mockClear();
    act(() => s.say({ type: "notifications.changed" }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications"] });
  });

  it("ignores messages that are not valid JSON or are unknown", () => {
    const s = FakeSocket.all[0]!;
    invalidate.mockClear();
    act(() => { s.say("not json"); s.say({ type: "something.else" }); });
    expect(invalidate).not.toHaveBeenCalled();
    expect(screen.getByText("offline")).toBeInTheDocument();
  });

  it("reconnects with a growing delay after the connection drops", () => {
    act(() => FakeSocket.all[0]!.onclose?.());
    expect(screen.getByText("offline")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(999); });
    expect(FakeSocket.all).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(1); });
    expect(FakeSocket.all).toHaveLength(2);
    act(() => FakeSocket.all[1]!.onclose?.());
    act(() => { vi.advanceTimersByTime(1999); });
    expect(FakeSocket.all).toHaveLength(2);
    act(() => { vi.advanceTimersByTime(1); });
    expect(FakeSocket.all).toHaveLength(3);
  });
});

describe("useNotificationSocket cleanup", () => {
  it("closes the socket and stops reconnecting when unmounted", () => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><Probe /></QueryClientProvider>);
    const s = FakeSocket.all[0]!;
    unmount();
    expect(s.closed).toBe(true);
    act(() => { s.onclose?.(); vi.advanceTimersByTime(60_000); });
    expect(FakeSocket.all).toHaveLength(1);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
