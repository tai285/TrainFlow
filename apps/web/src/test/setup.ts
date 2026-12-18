import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// jsdom has none of these browser APIs that Radix UI components call.
class RO { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", RO);
Element.prototype.scrollIntoView = () => {};
Element.prototype.hasPointerCapture = () => false;
Element.prototype.releasePointerCapture = () => {};
