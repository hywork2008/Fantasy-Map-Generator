import type { BurgIcons } from "./burgIcons";
import type { FloatingRoutes } from "./floatingRoutes";
import type { ThreeDView } from "./threeDView";

/**
 * Builds what stands on the terrain after the terrain itself has been drawn: icons, then routes. Terrain must appear
 * before these CPU-projected overlays, and building them in small frames keeps the camera and the Erode terrain
 * controls responsive on dense maps.
 */
export class TerrainOverlays {
  private frame: number | null = null;

  constructor(
    private readonly view: ThreeDView,
    private readonly icons: BurgIcons,
    private readonly routes: FloatingRoutes
  ) {}

  /** Defers non-terrain scene work until the first terrain frame has been committed. */
  schedule(): void {
    const { icons, routes } = this;
    this.start(function* () {
      yield* icons.build();
      yield* routes.build();
    });
  }

  /** Rebuilds only route batches when a route-specific display option changes. */
  scheduleRoutes(): void {
    this.routes.dispose();
    this.start(() => this.routes.build());
  }

  /** Replaces the build under way; every step runs in a frame of its own while the mesh view stays open. */
  private start(build: () => Generator<void>): void {
    if (!this.view.scene || !this.view.mesh) return;
    this.cancel();
    const steps = build();
    const step = (): void => {
      this.frame = null;
      const { options, scene, mesh } = this.view;
      if (!options.isOn || options.isGlobe || !scene || !mesh) return;
      if (!steps.next().done) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  cancel(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  /** Stops the build and removes what it has added. */
  clear(): void {
    this.cancel();
    this.icons.dispose();
    this.routes.dispose();
  }
}
