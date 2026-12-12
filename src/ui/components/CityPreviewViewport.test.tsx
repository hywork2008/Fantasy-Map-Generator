import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CityPreviewViewport } from "./CityPreviewViewport";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

/** Reads translate/scale numerically: jsdom normalizes the serialized transform (rounding, dropping a zero y). */
function readTransform(element: HTMLElement) {
  const value = element.style.transform;
  const translate = /translate\(\s*(-?[\d.e+-]+)px(?:,\s*(-?[\d.e+-]+)px)?\s*\)/.exec(value);
  const scale = /scale\(\s*(-?[\d.e+-]+)\s*\)/.exec(value);
  return {
    x: translate ? Number(translate[1]) : 0,
    y: translate?.[2] ? Number(translate[2]) : 0,
    scale: scale ? Number(scale[1]) : 1
  };
}

function expectTransform(element: HTMLElement, expected: { x?: number; y?: number; scale?: number }) {
  const actual = readTransform(element);
  if (expected.x !== undefined) expect(actual.x).toBeCloseTo(expected.x, 3);
  if (expected.y !== undefined) expect(actual.y).toBeCloseTo(expected.y, 3);
  if (expected.scale !== undefined) expect(actual.scale).toBeCloseTo(expected.scale, 3);
}

it("zooms around the cursor, prevents page scrolling, and resets the view", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<CityPreviewViewport url="blob:test" alt="city" />));
    const frame = host.querySelector("div")!;
    const image = host.querySelector("img")!;
    vi.spyOn(frame, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 400 } as DOMRect);
    const wheel = new WheelEvent("wheel", { deltaY: -100, clientX: 300, clientY: 200, cancelable: true });
    frame.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expectTransform(image, { x: 100 - 100 * Math.exp(0.2), y: 0, scale: Math.exp(0.2) });
    frame.setPointerCapture = vi.fn();
    frame.hasPointerCapture = vi.fn(() => true);
    frame.releasePointerCapture = vi.fn();
    const pointer = (type: string, clientX: number, clientY: number) => {
      const event = new MouseEvent(type, { button: 0, clientX, clientY, cancelable: true });
      Object.defineProperty(event, "pointerId", { value: 1 });
      frame.dispatchEvent(event);
    };
    pointer("pointerdown", 20, 30);
    pointer("pointermove", 60, 80);
    expectTransform(image, { x: 100 - 100 * Math.exp(0.2) + 40, y: 50 });
    pointer("pointerup", 60, 80);
    pointer("pointermove", 100, 100);
    expectTransform(image, { y: 50 });
    expect(frame.releasePointerCapture).toHaveBeenCalledWith(1);
    host.querySelector("button")!.click();
    expectTransform(image, { x: 0, y: 0, scale: 1 });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
