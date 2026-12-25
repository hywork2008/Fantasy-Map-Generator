import * as THREE from "three";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { layerIsOn } from "@/runtime/layerVisibility";
import { getNightscapePopulationGlow } from "../nightscapeGlow";
import { buildLowPolyBurgSymbols, type LowPolyBurgShape } from "../webgl/adapters/deckDataAdapters";
import { getBurgIconStyle } from "../webgl/webglStyleExtractors";
import { createBurgIconGeometry } from "./burgIconShapes";
import { createBurgGlow, type NightscapeGlowBatch, type NightscapeGlowInstance } from "./nightscapeBurgGlow";
import type { TerrainSurface } from "./terrainSurface";
import type { ThreeDView } from "./threeDView";

type IconBatch = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshPhongMaterial>;
type LowPolyBurgSymbol = ReturnType<typeof buildLowPolyBurgSymbols>[number];

/** Symbols drawn by one instanced mesh. */
interface SymbolBatch {
  shape: LowPolyBurgShape;
  opacity: number;
  glowLevel: number;
  symbols: LowPolyBurgSymbol[];
}

const ICONS_PER_FRAME = 24;
const PORT_BURG_LIFT_MULTIPLIER = 3;
/**
 * 2D map zoom gates hide most burg groups at the default scale (capital ≥ 1.5, town ≥ 4.5, …).
 * The viewMesh camera is a whole-map overview that does not change `viewContext.scale`, so reuse
 * a high effective scale so settlements appear when Icons/Labels are on without requiring a 2D zoom.
 */
const THREE_D_SETTLEMENT_VISIBILITY_SCALE = 8;
const UP = new THREE.Vector3(0, 1, 0);

/** Icon styles for viewMesh: ignore low 2D zoom so settlement markers are visible on the overview. */
function overviewIconStyle(): ReturnType<typeof getBurgIconStyle> {
  const scale = Math.max(viewContext.scale || 1, THREE_D_SETTLEMENT_VISIBILITY_SCALE);
  return getBurgIconStyle(worldContext, { ...viewContext, scale });
}

function largestBurgPopulation(symbols: readonly LowPolyBurgSymbol[]): number {
  return Math.max(
    1,
    ...symbols
      .filter(symbol => symbol.type === "burg")
      .map(symbol => (Number.isFinite(symbol.population) ? (symbol.population ?? 0) : 0))
  );
}

/** Low-poly settlement markers standing on the terrain, with their Nightscape glow. */
export class BurgIcons {
  /** One instanced mesh per style; `userData.burgIds` names the burg of each instance. */
  batches: IconBatch[] = [];
  private glows: NightscapeGlowBatch[] = [];

  constructor(
    private readonly view: ThreeDView,
    private readonly surface: TerrainSurface
  ) {}

  /** Adds the icons a frame's share at a time; each step ends a frame. */
  *build(): Generator<void> {
    const { scene } = this.view;
    if (!scene || !layerIsOn("toggleBurgIcons")) return;

    const symbols = buildLowPolyBurgSymbols(worldContext, viewContext.focusScope, overviewIconStyle());
    const largestPopulation = largestBurgPopulation(symbols);
    const portBurgIds = new Set(symbols.filter(symbol => symbol.type === "anchor").map(symbol => symbol.burgId));
    const glowOf = (symbol: LowPolyBurgSymbol) =>
      this.view.options.sceneOnly && symbol.type === "burg"
        ? getNightscapePopulationGlow(symbol.population, largestPopulation)
        : { intensity: 0, level: 0 };
    const batches = new Map<string, SymbolBatch>();
    for (const symbol of symbols) {
      const { level } = glowOf(symbol);
      const key = `${symbol.shape}|${symbol.opacity}|${level}`;
      const batch = batches.get(key) ?? { shape: symbol.shape, opacity: symbol.opacity, glowLevel: level, symbols: [] };
      batch.symbols.push(symbol);
      batches.set(key, batch);
    }
    const jobs = [...batches.values()].flatMap(batch => {
      const mesh = this.createBatch(batch);
      scene.add(mesh);
      this.batches.push(mesh);
      return batch.symbols.map((symbol, index) => ({ symbol, index, mesh }));
    });

    const glowInstances: NightscapeGlowInstance[] = [];
    for (let next = 0; ; ) {
      const deadline = performance.now() + 8;
      const updated = new Set<IconBatch>();
      for (
        let processed = 0;
        next < jobs.length && processed < ICONS_PER_FRAME && performance.now() < deadline;
        processed++
      ) {
        const { symbol, index, mesh } = jobs[next++];
        const glow = this.placeSymbol(mesh, index, symbol, glowOf(symbol), portBurgIds);
        if (glow) glowInstances.push(glow);
        updated.add(mesh);
      }
      for (const mesh of updated) {
        mesh.instanceMatrix.needsUpdate = true;
        // setColorAt creates instanceColor for every non-empty batch.
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      this.view.render();
      if (next >= jobs.length) break;
      yield;
    }

    if (!this.view.options.sceneOnly) return;
    this.glows = createBurgGlow(glowInstances);
    for (const glow of this.glows) scene.add(glow);
  }

  private createBatch({ shape, opacity, glowLevel, symbols }: SymbolBatch): IconBatch {
    const { sceneOnly, wireframe } = this.view.options;
    const material = new THREE.MeshPhongMaterial({
      color: "#ffffff",
      opacity,
      transparent: opacity < 1,
      emissive: "#ffdca0",
      emissiveIntensity: sceneOnly ? 0.06 + glowLevel * 0.32 : 0,
      specular: sceneOnly ? "#fff0c5" : "#111111",
      shininess: sceneOnly ? 84 : 30,
      wireframe: Boolean(wireframe)
    });
    const mesh = new THREE.InstancedMesh(createBurgIconGeometry(shape), material, symbols.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.burgIds = symbols.map(symbol => symbol.burgId);
    // Allocate each style batch once, then reveal its instances over several animation frames.
    // This keeps the final scene at the same draw-call count as an eager instanced build.
    mesh.count = 0;
    // Three computes an instanced mesh's bounds before its first visible instance otherwise;
    // progressive population would leave that stale empty bound eligible for frustum culling.
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Stands a symbol on the terrain; gives its halo when it glows at night. */
  private placeSymbol(
    mesh: IconBatch,
    index: number,
    symbol: LowPolyBurgSymbol,
    glow: { intensity: number; level: number },
    portBurgIds: ReadonlySet<number>
  ): NightscapeGlowInstance | undefined {
    const surface = this.surface.surfaceAt(symbol.position[0], symbol.position[1]);
    // Lift from the sampled terrain along its normal. A port's anchor shares its burg's map
    // point, so reduce only the burg sphere/cube lift and leave the anchor's clearance intact.
    // This keeps the anchor from being visually swallowed by the larger city symbol.
    const isPortBurg = symbol.type === "burg" && portBurgIds.has(symbol.burgId);
    const clearance = Math.max(1.2, symbol.size * 0.35) + symbol.size * (isPortBurg ? PORT_BURG_LIFT_MULTIPLIER : 1);
    const position = surface.position.addScaledVector(surface.normal, clearance);
    const rotation = new THREE.Quaternion().setFromUnitVectors(UP, surface.normal);
    const scale = new THREE.Vector3(symbol.size, symbol.size, symbol.size);
    mesh.setMatrixAt(index, new THREE.Matrix4().compose(position, rotation, scale));

    const atNight = this.view.options.sceneOnly && symbol.type === "burg";
    const color = new THREE.Color(symbol.color);
    if (atNight) {
      color.lerp(new THREE.Color("#fff1c4"), glow.intensity * 0.72);
      color.multiplyScalar(0.5 + glow.intensity * 0.9);
    }
    mesh.setColorAt(index, color);
    mesh.count = index + 1;
    if (!atNight || glow.level <= 0) return undefined;
    return {
      position: position.clone().addScaledVector(surface.normal, symbol.size * 0.35),
      intensity: glow.intensity,
      level: glow.level
    };
  }

  dispose(): void {
    for (const drawn of [...this.batches, ...this.glows]) {
      this.view.scene?.remove(drawn);
      drawn.material.dispose();
      drawn.geometry.dispose();
    }
    this.glows[0]?.material.map?.dispose();
    this.batches = [];
    this.glows = [];
  }
}
