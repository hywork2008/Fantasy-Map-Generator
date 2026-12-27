import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { vectorWallChoice } from "@/city-editor/generators/vector/generation/wallShape";
import { bridgeGeometry, isRiverBridge } from "@/city-editor/generators/vector/geometry/network";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import { ABUTMENT_METERS, drawnBridge } from "./bridgeSpan";
import { vectorRenderData } from "./renderData";
import { createVectorScene } from "./scene3d";

const meshesOf = (group: THREE.Object3D) => {
  const out: THREE.Object3D[] = [];
  group.traverse(o => out.push(o));
  return out;
};

describe("meshless bridges and piers as the mesh editor's 3D models (feature parity P2d-3)", () => {
  it("builds each bridge as the modular BV bridge, picked by the bridge, without its massing deck", () => {
    const city = generateVectorSkeleton(syntheticVectorInput("p2-walls", 220, true), {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "p2-walls",
        wall: "ellipse"
      }).document,
      data = vectorRenderData(city, "regions"),
      bridges = data.structures!.filter(s => s.kind === "bridge");
    expect(bridges.length).toBeGreaterThan(0);
    const scene = createVectorScene(data);
    try {
      const all = meshesOf(scene.group),
        holders = all.filter(o => o.userData.representation === "bv-bridge");
      expect(holders.map(h => h.userData.id).sort()).toEqual(bridges.map(b => b.owner).sort());
      expect(all.some(o => o.name === "ce-modular-bridges")).toBe(true);
      expect(all.some(o => o.userData.representation === "structure-massing" && o.userData.kind === "bridge")).toBe(
        false
      );
      scene.group.updateMatrixWorld(true);
      // The deck stands above the land at the datum.
      expect(new THREE.Box3().setFromObject(holders[0]).max.y).toBeGreaterThan(0);
    } finally {
      scene.dispose();
    }
  });

  it("draws a bridge from bank to bank at its road's level, clear of the roads along the river", () => {
    const city = generateVectorSkeleton(syntheticVectorInput("p2-walls", 220, true), {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "p2-walls",
        wall: "ellipse"
      }).document,
      waters = vectorWaterSurfaces(city),
      bridges = Object.values(city.connections.bridges).filter(isRiverBridge);
    expect(bridges.length).toBeGreaterThan(0);
    for (const bridge of bridges) {
      const whole = bridgeGeometry(city, bridge, waters),
        drawn = drawnBridge(city, bridge, waters),
        water = waters.get(bridge.riverAnchor.pathId)!,
        edges = [water.outer, ...water.holes].flatMap(ring =>
          ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as const)
        ),
        length = (b: { from: Point; to: Point }) => Math.hypot(b.to[0] - b.from[0], b.to[1] - b.from[1]);
      expect(length(drawn)).toBeLessThanOrEqual(length(whole));
      for (const side of [
        [drawn.deck[0], drawn.deck[3]],
        [drawn.deck[1], drawn.deck[2]]
      ]) {
        const gap = Math.min(...side.flatMap(p => edges.map(([a, b]) => pointSegmentDistance(p, a, b))));
        // Its nearer corner stands on the abutment, no further inland.
        expect(gap).toBeGreaterThanOrEqual(ABUTMENT_METERS - 1e-6);
        expect(gap).toBeLessThan(ABUTMENT_METERS + 0.25);
      }
    }
  });

  it("builds the modular BV bridge on relief too, its deck at the massing deck's level (P9j-4)", () => {
    const seed = "j4",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(3000),
        elevationPreset: "valley" as const
      };
    settings.config = { ...settings.config, coast: "none", rivers: ["through"] };
    const doc = generateVectorSkeleton(
        vectorInputFromEditor({
          settings,
          seed,
          frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 },
          lotOccupancy: 1
        }),
        { ...DEFAULT_VECTOR_GENERATION, seed, ...vectorWallChoice(settings, seed, "ageOfExploration") }
      ).document,
      data = vectorRenderData(doc, "regions"),
      bridges = data.structures!.filter(s => s.kind === "bridge");
    expect(data.terrain).toBeDefined();
    expect(bridges.length).toBeGreaterThan(0);
    expect(bridges.every(b => b.bridgeLevel !== undefined)).toBe(true);
    const scene = createVectorScene(data);
    try {
      const all = meshesOf(scene.group),
        holders = all.filter(o => o.userData.representation === "bv-bridge");
      expect(holders.map(h => h.userData.id).sort()).toEqual(bridges.map(b => b.owner).sort());
      scene.group.updateMatrixWorld(true);
      // The deck's top (its parapets above it) is where the massing deck's was: its heads' level and 0.95 m. The scene
      // stands at absolute heights.
      const bridge = bridges[0],
        top = new THREE.Box3().setFromObject(holders.find(h => h.userData.id === bridge.owner)!).max.y,
        datumTop = bridge.bridgeLevel! + 0.95;
      expect(top).toBeGreaterThan(datumTop - 0.5);
      expect(top).toBeLessThan(datumTop + 2.5);
    } finally {
      scene.dispose();
    }
  });

  it("builds harbour piers as the mesh editor's timber piers instead of flat outlines", () => {
    const seed = "w1",
      settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = {
      ...settings.config,
      coast: "bay",
      rivers: [],
      features: { ...settings.config.features, port: true, walls: false }
    };
    const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 },
      doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...vectorWallChoice(settings, seed, "ageOfExploration")
      }).document,
      data = vectorRenderData(doc, "regions");
    expect(data.piers!.length).toBe(doc.environment!.harbor!.piers.length);
    const scene = createVectorScene(data);
    try {
      const all = meshesOf(scene.group);
      expect(all.some(o => o.name === "ce-piers" && o.children.length > 0)).toBe(true);
      expect(all.some(o => o.userData.pieceRole === "pier" && o.userData.representation === "footprint")).toBe(false);
    } finally {
      scene.dispose();
    }
  });
});
