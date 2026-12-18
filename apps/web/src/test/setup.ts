import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// jsdom has none of these browser APIs that Radix UI components call.
class RO { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", RO);
Element.prototype.scrollIntoView = () => {};
Element.prototype.hasPointerCapture = () => false;
Element.prototype.releasePointerCapture = () => {};

// No test should open a real socket; the notification bell connects on mount.
class IdleWebSocket { onmessage = null; onclose = null; close() {} }
vi.stubGlobal("WebSocket", IdleWebSocket);
