import type * as THREE from "three";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { layerIsOn } from "@/runtime/layerVisibility";
import { getLabelStyle } from "../webgl/webglStyleExtractors";
import type { TerrainSurface } from "./terrainSurface";
import { createTextLabel, type LabelSprite } from "./textLabel";
import { isSatelliteTerrainMode, type ThreeDView } from "./threeDView";

/** Text of one kind of label, and how far above the ground it floats. */
interface LabelStyle {
  font: string;
  size: number;
  color: string;
  elevation: number;
  quality: number;
}

interface LabelJob {
  text: string;
  point: [x: number, y: number];
  style: LabelStyle;
}

const FRAME_BUDGET_MS = 6;
/** Long enough that any in-flight WebGPU render/submit from animate()/toggle has completed. */
const DISPOSE_DELAY_MS = 750;

function stateLabelStyle(style: ReturnType<typeof getLabelStyle>): LabelStyle {
  const states = viewContext.viewbox.select("#labels #states");
  return {
    font: states.attr("font-family") || style.state.fontFamily || "Almendra SC",
    size: (+states.attr("data-size") || style.state.size * 2) / 2,
    color: states.attr("fill") || style.state.fill || "#3e3e4b",
    elevation: 20,
    quality: 40
  };
}

function burgLabelStyle(group: string | undefined, labelStyle: ReturnType<typeof getLabelStyle>): LabelStyle | null {
  if (!group) return null;
  // Respect 2D zoom thresholds so far view does not show every settlement label.
  if (!labelStyle.visibleBurgGroups.has(group)) return null;

  const labelGroup = viewContext.burgLabels.select(`#${group}`);
  if (!labelGroup.empty()) {
    const font = labelGroup.attr("font-family") || "Arial";
    const size = +labelGroup.attr("data-size") || 10;
    const color = labelGroup.attr("fill") || "#000";
    return { font, size, color, elevation: Math.max(5, size * 0.5), quality: 24 };
  }

  const style = labelStyle.burgLabels[group] ?? labelStyle.burgLabels.town;
  if (!style) return null;
  return {
    font: style.fontFamily || "Almendra SC",
    size: style.size || 4,
    color: style.fill || "#3e3e4b",
    elevation: Math.max(5, (style.size || 4) * 0.5),
    quality: 24
  };
}

/** The floating names of states and burgs ("Show 3D labels"), and of the burgs in a campaign window. */
export class SceneLabels {
  private sprites: LabelSprite[] = [];
  private buildToken = 0;
  private buildFrame: number | null = null;
  private orphans: { map: THREE.Texture | null; material: THREE.Material }[] = [];
  private disposeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Camera at the last visibility pass. */
  private lastCamera: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null = null;

  constructor(
    private readonly view: ThreeDView,
    private readonly surface: TerrainSurface
  ) {}

  get all(): readonly LabelSprite[] {
    return this.sprites;
  }

  add(sprite: LabelSprite): void {
    this.sprites.push(sprite);
    this.view.scene?.add(sprite);
  }

  /** Rebuilds the labels over several frames: burgs first, then states. */
  create(): void {
    this.clear();
    const { options } = this.view;
    if (!options.labels3d || isSatelliteTerrainMode(options) || !this.view.scene) return;

    const buildToken = this.buildToken;
    const flushFrame = (): void => {
      for (const sprite of this.sprites) sprite.visible = Boolean(options.labels3d);
      this.updateVisibility();
      this.view.render();
    };
    const run = (phases: Generator<LabelJob | null>[]): void => {
      if (buildToken !== this.buildToken || !options.labels3d || !this.view.scene) {
        this.buildFrame = null;
        return;
      }

      const deadline = performance.now() + FRAME_BUDGET_MS;
      let processed = false;
      let done = false;
      while (!done && (!processed || performance.now() < deadline)) {
        const next = phases[0].next();
        done = Boolean(next.done);
        if (done) break;
        if (next.value) this.addLabel(next.value);
        processed = true;
      }

      flushFrame();
      const rest = done ? phases.slice(1) : phases;
      this.buildFrame = rest.length ? requestAnimationFrame(() => run(rest)) : null;
    };

    flushFrame();
    const jobs = labelJobs();
    this.buildFrame = requestAnimationFrame(() => run([jobs.burgs, jobs.states]));
  }

  private addLabel({ text, point, style }: LabelJob): void {
    const { position } = this.surface.surfaceAt(point[0], point[1]);
    const sprite = createTextLabel({ text, ...style, anisotropy: this.view.Renderer!.getMaxAnisotropy() });
    sprite.position.set(position.x, position.y + style.elevation, position.z);
    this.add(sprite);
  }

  /** Makes the next visibility pass run even though the camera has not moved. */
  invalidateVisibility(): void {
    this.lastCamera = null;
  }

  /** Hides labels that are camera-stuck (too close) or unreadably small (too far), once the camera has moved. */
  updateVisibility(): void {
    const { camera, options } = this.view;
    if (!options.labels3d || !camera) return;

    const { position, quaternion } = camera;
    const last = this.lastCamera;
    if (last) {
      const dqx = quaternion.x - last.quaternion.x;
      const dqy = quaternion.y - last.quaternion.y;
      const dqz = quaternion.z - last.quaternion.z;
      const dqw = quaternion.w - last.quaternion.w;
      const dQuatSq = dqx * dqx + dqy * dqy + dqz * dqz + dqw * dqw;
      if (position.distanceToSquared(last.position) <= 4 && dQuatSq <= 0.00001) return;
    }
    this.lastCamera = { position: position.clone(), quaternion: quaternion.clone() };

    // Use a wide max so the default orbit (≈640 units from origin) still keeps state labels visible.
    for (const label of this.sprites) {
      const distSq = label.position.distanceToSquared(position);
      const maxDist = Math.max(2500, 200 * label.size);
      const minDist = Math.max(8, label.size * 3);
      label.visible = distSq < maxDist * maxDist && distSq > minDist * minDist;
    }
  }

  /**
   * Removes label sprites from the scene. GPU textures/materials are disposed later so WebGPU does
   * not submit command buffers that still reference destroyed resources (rapid Show 3D labels
   * toggles previously hit "Buffer used in submit while destroyed").
   *
   * IMPORTANT: never dispose `sprite.geometry` — Three.js Sprites all share one module-level
   * BufferGeometry. Disposing it permanently breaks every subsequent Sprite (and any still
   * referenced by an in-flight WebGPU command buffer).
   */
  clear(): void {
    this.buildToken += 1;
    if (this.buildFrame !== null) {
      cancelAnimationFrame(this.buildFrame);
      this.buildFrame = null;
    }

    const doomed = this.sprites;
    this.sprites = [];
    for (const sprite of doomed) {
      this.view.scene?.remove(sprite);
      sprite.visible = false;
      this.orphans.push({ map: sprite.material.map, material: sprite.material });
      // Detach texture reference so a later dispose of the map is not double-held by the material
      // while we wait — material.dispose() still owns the GPU binding until flush.
      sprite.material.map = null;
    }
    if (doomed.length) this.disposeTimer ??= setTimeout(() => this.flushOrphans(), DISPOSE_DELAY_MS);
  }

  /** Removes the labels and frees their resources at once. */
  dispose(): void {
    this.clear();
    this.flushOrphans();
  }

  private flushOrphans(): void {
    if (this.disposeTimer !== null) clearTimeout(this.disposeTimer);
    this.disposeTimer = null;
    for (const { map, material } of this.orphans.splice(0)) {
      try {
        map?.dispose();
        material.dispose();
      } catch {
        // Ignore double-dispose races if the renderer was torn down mid-timeout.
      }
    }
  }
}

/** The labels to build. A null stands for an entry without a label, which still counts as work done in a frame. */
function labelJobs(): { burgs: Generator<LabelJob | null>; states: Generator<LabelJob | null> } {
  // Use the real 2D map scale for which burg groups are "in view" for labels — not the
  // elevated 3D icon scale — so far overview does not flood the scene with every town name.
  const labelStyle = getLabelStyle(worldContext, viewContext);
  // Options3d master switch is on; map Labels layer further gates burg names (state labels always).
  const includeBurgs = layerIsOn("toggleLabels");
  const stateStyle = stateLabelStyle(labelStyle);
  const stateNames = viewContext.viewbox.select("#labels #states");

  function* burgs(): Generator<LabelJob | null> {
    for (let i = 1; i < worldContext.pack.burgs.length; i++) {
      const burg = worldContext.pack.burgs[i];
      if (burg.removed) continue;
      const style = includeBurgs ? burgLabelStyle(burg.group, labelStyle) : null;
      yield style ? { text: burg.name ?? "", point: [burg.x, burg.y], style } : null;
    }
  }
  function* states(): Generator<LabelJob | null> {
    for (let i = 1; i < worldContext.pack.states.length; i++) {
      const state = worldContext.pack.states[i];
      if (state.removed) continue;
      const text = stateNames.select(`#stateLabel${state.i}`)?.text() || state.name;
      yield { text, point: [state.pole![0], state.pole![1]], style: stateStyle };
    }
  }
  return { burgs: burgs(), states: states() };
}
