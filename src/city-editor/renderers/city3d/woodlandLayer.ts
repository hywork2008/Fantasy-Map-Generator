import type * as THREE from "three";
import type { ModelQuality } from "@/buildings/modelQuality";
import { cachedForestPlan } from "@/city-editor/generators/forestPlan";
import { hasForestState } from "@/city-editor/generators/forestSettings";
import type { ForestPlan, ForestQualityPreference } from "@/city-editor/types/contracts/forest";
import type { CityDocument } from "@/city-editor/types/document";
import { createTownForest, type TownForest } from "@/city3d/three/forestMeshes";
import { ForestAutoQuality } from "../forestAutoQuality";
import { prepareTownFacts } from "../townFacts";
import type { CitySceneInputs } from "./layerInputs";

/** The forest and the automatic choice of its detail from the frames drawn while the camera moves. */
export function createWoodlandLayer(scene: THREE.Scene, requestRender: () => void) {
  const quality = new ForestAutoQuality();
  let forest: TownForest | null = null;
  let source: ForestPlan | null = null;
  let styleStamp = "";
  let previousFrame: { at: number; endedAt: number; camera: string } | null = null;

  /** The wooded regions of the city with its present buildings, or null without a forest. */
  function forestPlan(city: CityDocument, modelQuality: ModelQuality, fmgLinked: boolean): ForestPlan | null {
    if (!hasForestState(city)) return null;
    const facts = prepareTownFacts(city, undefined, { modelQuality, fmgLinked });
    return cachedForestPlan(city, {
      ...(facts.fabric ?? { farms: [], lanes: [], entrances: new Map() }),
      buildings: facts.lots,
      parks: facts.parks,
      watermills: facts.watermills
    });
  }

  /** Whether to plant the forest again; `redraw` when the standing one only took another detail or month. */
  function update(inputs: CitySceneInputs, nextSource: ForestPlan | null, preference: ForestQualityPreference) {
    const { city, season, terrain, terrainChanged, outskirtsChanged, outskirtsLod } = inputs;
    const stamp = JSON.stringify([
      city.generationSeed,
      city.fabric?.seed,
      city.forestSettings?.density,
      city.biome,
      city.buildingAppearanceContext?.temperatureC,
      city.fabric?.generation?.settings.descriptor?.climate
    ]);
    const changed = outskirtsChanged || terrainChanged || source !== nextSource || styleStamp !== stamp;
    if (quality.setPreference(preference)) previousFrame = null;
    const qualityChanged = forest?.setQuality(quality.effective) ?? false;
    // A new month redraws detailed trees and the canopy colour without rebuilding the woodland.
    const seasonChanged = !changed && (forest?.setSeason(season) ?? false);
    const plant = () => {
      previousFrame = null;
      quality.resetSamples();
      forest?.dispose();
      forest = nextSource?.regions.length
        ? createTownForest(
            city,
            nextSource,
            terrain ?? undefined,
            quality.effective,
            outskirtsLod,
            season,
            Boolean(terrain?.field),
            requestRender
          )
        : null;
      if (forest) scene.add(forest.group);
      source = nextSource;
      styleStamp = stamp;
    };
    return { apply: changed ? plant : null, redraw: qualityChanged || seasonChanged };
  }

  /** Notes a frame's start. Returns what to call at its end; that returns whether the forest's detail changed. */
  function measureFrame(camera: THREE.PerspectiveCamera, cameraChanged: boolean, start: number) {
    const pose = [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.zoom].join(",");
    const moving = cameraChanged && previousFrame?.camera !== pose;
    const previous = previousFrame;
    previousFrame = moving ? { at: start, endedAt: start, camera: pose } : null;
    return (cpuMs: number): boolean => {
      if (previousFrame) previousFrame.endedAt = start + cpuMs;
      if (!moving || (previous && start - previous.endedAt > 200) || document.hidden) quality.interruptMotion();
      if (!forest || !moving || !previous || document.hidden) return false;
      const interval = start - previous.at;
      // Ignore pauses between gestures and sample only consecutive camera frames.
      if (start - previous.endedAt > 200 || !quality.sample(Math.max(cpuMs, interval), start)) return false;
      forest.setQuality(quality.effective);
      return true;
    };
  }

  return {
    forestPlan,
    update,
    measureFrame,
    get forest() {
      return forest;
    },
    get quality() {
      return quality.snapshot;
    },
    dispose(): void {
      forest?.dispose();
    }
  };
}
