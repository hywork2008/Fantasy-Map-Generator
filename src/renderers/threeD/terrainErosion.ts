import { disposeRiverFlowTexture, disposeSatelliteTexture } from "../draw-satellite-texture";
import * as ErosionBake from "../erosion-bake";
import type { ThreeDView } from "./threeDView";

/** The erosion bake behind eroded terrain heights and the satellite texture. */
export class TerrainErosion {
  /** The terrain takes its heights from the bake. */
  active = false;
  data: ErosionBake.ErosionBakeResult | null = null;

  constructor(
    private readonly view: ThreeDView,
    /** Tells the user that this device cannot erode the terrain. */
    private readonly warnUnsupported: () => void
  ) {}

  /** Bakes when erosion or the satellite texture needs it. Gives false when the rebuild is no longer wanted. */
  async bake(useSatellite: boolean, isCurrent: () => boolean): Promise<boolean> {
    const { options, Renderer } = this.view;
    let bakeResult: ErosionBake.ErosionBakeResult | null = null;
    if ((options.erosion || useSatellite) && !options.isGlobe) {
      // The old mapping silently amplified the selected mesh detail (1024 -> 2048 bake,
      // 2048 -> 4096 bake). The bake has a synchronous CPU post-process, so that amplification
      // can monopolize the UI thread after entering viewMesh from the hybrid renderer.
      const baseBakeResolution = Math.max(512, Math.min(options.erosionDetail, 2048));
      const satelliteBakeResolution =
        options.resolutionScale >= 8192 ? 8192 : options.resolutionScale >= 4096 ? 2048 : 1024;
      const desiredBakeResolution = useSatellite
        ? Math.max(baseBakeResolution, satelliteBakeResolution)
        : baseBakeResolution;
      // WebGPURenderer exposes no public max-texture-size query (WebGLRenderer's
      // `capabilities.maxTextureSize` has no equivalent); 8192 is safely below the texture
      // dimension limit on both the WebGPU and WebGL2-fallback backends.
      const maxBakeResolution = 8192;

      bakeResult = await ErosionBake.bake(Renderer!, {
        strength: options.erosion ? options.erosionStrength : 0,
        riverDepth: options.erosion ? options.erosionRiverDepth : 0,
        octaves: options.erosion ? options.erosionOctaves : 1,
        bakeResolution: Math.min(desiredBakeResolution, maxBakeResolution)
      });
      if (!isCurrent()) return false;
      if (!bakeResult && options.erosion) {
        console.warn("3D erosion bake failed, falling back to standard mesh");
        this.warnUnsupported();
        options.erosion = false;
        document.dispatchEvent(new CustomEvent("fmg:sync-erosion-ui"));
      }
    }

    this.active = Boolean(bakeResult) && Boolean(options.erosion);
    this.data = bakeResult;
    if (!useSatellite) {
      disposeSatelliteTexture();
      disposeRiverFlowTexture();
    }
    return true;
  }

  dispose(): void {
    ErosionBake.dispose();
    this.active = false;
    this.data = null;
  }
}
