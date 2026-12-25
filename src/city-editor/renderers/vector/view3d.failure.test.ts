import { describe, expect, it, vi } from "vitest";
import type { VectorRenderData } from "./renderDataTypes";

const owned = vi.hoisted(() => ({ dispose: vi.fn() }));
vi.mock("./scene3d", () => ({
  createVectorScene: () => ({ dispose: owned.dispose }),
  VectorSceneLayers: class {
    dispose() {}
  }
}));
vi.mock("three/webgpu", () => ({
  WebGPURenderer: class {
    constructor() {
      throw Error("context-unavailable");
    }
  }
}));

import { mountVector3d } from "./view3d";

describe("3D initialization ownership", () => {
  it("releases already-built geometry when the renderer context cannot be allocated", () => {
    expect(() => mountVector3d(document.createElement("div"), {} as VectorRenderData)).toThrow("context-unavailable");
    expect(owned.dispose).toHaveBeenCalledOnce();
  });
});
