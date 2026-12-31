import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { minRiverCrossingSine, wallCrossingsFit } from "@/city-editor/generators/vector/generation/wallCrossings";
import { containsRegion, regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { renderVectorDocument } from "./documentSvg";
import { vectorPickOwner } from "./picking";
import { vectorRenderData } from "./renderData";
import { createVectorScene } from "./scene3d";
import { vectorStructures } from "./structureMassing";

const city = generateVectorSkeleton(syntheticVectorInput("p2-walls", 220, true), {
  ...DEFAULT_VECTOR_GENERATION,
  seed: "p2-walls",
  wall: "ellipse"
}).document;

describe("meshless walls, gates and bridges as the mesh editor's structure massing (feature parity P2)", () => {
  it("builds wall runs cut at every passage gate, curtain towers, gate flanks and lintels, and bridge decks", () => {
    const data = vectorRenderData(city, "regions"),
      walls = data.structures!.filter(s => s.kind === "wall"),
      bridges = data.structures!.filter(s => s.kind === "bridge"),
      passages = Object.values(city.connections.gates).filter(g => g.kind === "passage"),
      waterGates = Object.values(city.connections.gates).filter(g => g.kind === "water");
    expect(walls).toHaveLength(1);
    const parts = walls[0].parts;
    expect(parts.filter(p => p.kind === "wall").length).toBe(Object.keys(city.connections.gates).length);
    expect(parts.some(p => p.kind === "tower")).toBe(true);
    for (const gate of passages) {
      expect(parts.filter(p => p.id.startsWith(`gate:${gate.id}:flank:`))).toHaveLength(2);
      expect(parts.some(p => p.id === `gate:${gate.id}:lintel`)).toBe(true);
    }
    for (const gate of waterGates) {
      expect(parts.filter(p => p.id.startsWith(`gate:${gate.id}:flank:`))).toHaveLength(2);
      expect(parts.some(p => p.id === `gate:${gate.id}:lintel`)).toBe(true);
      expect(parts.some(p => p.id === `gate:${gate.id}:grate`)).toBe(true);
    }
    // No curtain tower crowds a gate's flanking towers: the gap is at least half the default spacing (25 m).
    const towers = parts.filter(p => p.kind === "tower" && p.footprint),
      flanks = parts.filter(p => p.kind === "gate" && p.footprint);
    for (const tower of towers)
      for (const flank of flanks)
        for (const a of tower.footprint!)
          for (const b of flank.footprint!) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(20);
    // Passage gates add two flanks and a lintel; water gates add two bank towers, a lintel, a grate and the piers that
    // keep each span within 8 m.
    const piers = waterGates.reduce((n, g) => n + Math.ceil(g.widthMeters / 8) - 1, 0);
    expect(piers).toBeGreaterThan(0);
    expect(parts.filter(p => p.kind === "gate")).toHaveLength(passages.length * 3 + waterGates.length * 4 + piers);
    expect(bridges.length).toBe(Object.keys(city.connections.bridges).length);
    expect(bridges.length).toBeGreaterThan(0);
  });

  it("bars a deep river with a chain between the gate's towers instead of an arch", () => {
    const deep = structuredClone(city);
    // The town's bridge was laid for the narrow river.
    deep.connections.bridges = {};
    for (const path of Object.values(deep.paths))
      if (path.role === "river") path.width = { ...path.width, leftMeters: 12, rightMeters: 12 };
    const gate = Object.values(deep.connections.gates).find(g => g.kind === "water")!,
      ids = vectorStructures(deep)
        .flatMap(s => s.parts)
        .map(p => p.id);
    expect(ids).toContain(`gate:${gate.id}:chain`);
    expect(ids).toContain(`gate:${gate.id}:flank:0`);
    expect(ids).not.toContain(`gate:${gate.id}:lintel`);
  });

  it("rejects shallow river crossings below 45 degrees and allows steeper ones", () => {
    const wall = {
      id: "wall",
      revision: 0,
      role: "wall" as const,
      origin: "automatic" as const,
      editPolicy: "editable" as const,
      source: curveSource(
        [
          [-100, 0],
          [100, 0]
        ],
        "polyline",
        false
      ),
      width: { leftMeters: 1, rightMeters: 1, stations: [] }
    };
    const riverAt = (degrees: number) => {
      const rad = (degrees * Math.PI) / 180;
      const dx = Math.cos(rad) * 100,
        dy = Math.sin(rad) * 100;
      return {
        ...wall,
        id: "river",
        role: "river" as const,
        source: curveSource(
          [
            [-dx, -dy],
            [dx, dy]
          ],
          "polyline",
          false
        ),
        width: { leftMeters: 6, rightMeters: 6, stations: [] }
      };
    };
    expect(wallCrossingsFit(wall, [riverAt(25)], DEFAULT_VECTOR_GENERATION)).toBe(false);
    expect(wallCrossingsFit(wall, [riverAt(50)], DEFAULT_VECTOR_GENERATION)).toBe(true);
    expect(minRiverCrossingSine(wall, [])).toBe(Infinity);
    expect(minRiverCrossingSine(wall, [riverAt(30)])).toBeCloseTo(0.5, 5);
    expect(minRiverCrossingSine(wall, [riverAt(60), riverAt(30)])).toBeCloseTo(0.5, 5);
  });
  it("draws them with the shared structure meshes instead of extruded outlines, picked by their owner", () => {
    const data = vectorRenderData(city, "regions"),
      scene = createVectorScene(data),
      wallId = data.structures!.find(s => s.kind === "wall")!.owner;
    const meshes: THREE.Mesh[] = [];
    scene.group.traverse(o => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    expect(meshes.some(m => m.userData.representation === "footprint" && m.userData.kind === "wall")).toBe(false);
    const wallMesh = meshes.find(m => vectorPickOwner(m) === wallId);
    scene.group.updateMatrixWorld(true);
    expect(wallMesh).toBeDefined();
    expect(new THREE.Box3().setFromObject(wallMesh!).max.y).toBeGreaterThan(4);
    scene.dispose();
  });

  it("draws 2D water gates as non-interactive overlays without fake wall surface ids", () => {
    const svg = renderVectorDocument(city, undefined, undefined, "regions");
    const waterGates = Array.from(svg.querySelectorAll("[data-vector-water-gate]"));
    expect(waterGates.length).toBeGreaterThan(0);
    for (const el of waterGates) {
      expect(el.getAttribute("pointer-events")).toBe("none");
      expect(el.getAttribute("data-vector-surface")).toBeNull();
      expect(el.getAttribute("data-vector-role")).toBeNull();
    }
    expect(svg.querySelectorAll('[data-vector-surface^="water-gate:"]')).toHaveLength(0);
  });
});

describe("meshless timber town walls (docs/plan/timber-town-walls.md)", () => {
  it("draws a small place's palisade without towers and a larger one's wall with watchtowers", () => {
    const wallOf = (targetPopulation: number) => {
      const doc = structuredClone(city);
      doc.generation!.settings.wallMaterial = "wood";
      doc.context.targetPopulation = targetPopulation;
      return vectorStructures(doc).find(s => s.kind === "wall")!;
    };
    const small = wallOf(300),
      large = wallOf(800);
    expect(small.timberStyle).toBe("timber-palisade");
    expect(small.parts.some(p => p.kind === "tower")).toBe(false);
    expect(small.parts.filter(p => p.kind === "wall").every(p => p.parapet === "none")).toBe(true);
    expect(large.timberStyle).toBe("timber-towered");
    const towers = large.parts.filter(p => p.kind === "tower" && !p.id.endsWith(":foundation"));
    expect(towers.length).toBeGreaterThan(0);
    expect(towers.every(p => p.partFrame?.part === "timber-towered.watchtower")).toBe(true);
  });
});

describe("a wall run out into a river", () => {
  it("is founded on the river's bed instead of standing on the water", () => {
    const doc = structuredClone(city),
      water = [...vectorWaterSurfaces(doc).values()],
      river = Object.values(doc.paths).find(p => p.role === "river")!,
      line = samplePath(river).map(q => q.point),
      // The middle of the river, and the way it runs there.
      [a, b] = [line[Math.floor((line.length - 1) / 2)], line[Math.floor((line.length - 1) / 2) + 1]],
      inRiver: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      next = b,
      len = Math.hypot(next[0] - inRiver[0], next[1] - inRiver[1]),
      side: [number, number] = [-(next[1] - inRiver[1]) / len, (next[0] - inRiver[0]) / len],
      dry: [number, number] = [inRiver[0] + side[0] * 60, inRiver[1] + side[1] * 60];
    expect(containsRegion(water, inRiver)).toBe(true);
    expect(containsRegion(water, dry)).toBe(false);
    for (const id of Object.keys(doc.connections.gates)) delete doc.connections.gates[id];
    for (const id of Object.keys(doc.connections.circuits)) delete doc.connections.circuits[id];
    for (const id of Object.keys(doc.connections.bridges)) delete doc.connections.bridges[id];
    doc.paths["auto-wall"] = { ...doc.paths["auto-wall"], source: curveSource([dry, inRiver], "polyline", false) };
    const run = vectorStructures(doc)
      .find(s => s.owner === "auto-wall")!
      .parts.find(p => p.kind === "wall" && p.centerline)!;
    const levels = run.centerline!.map((p, i) => ({
      wet: containsRegion(water, p),
      base: run.baseElevationsMeters![i],
      top: run.topElevationsMeters![i]
    }));
    expect(levels.find(l => l.wet)!.base).toBeLessThan(-2);
    expect(levels[0].base).toBe(0);
    // The walk stays level over the footing.
    expect(new Set(levels.map(l => l.top)).size).toBe(1);
  });
});

describe("meshless stone walls as the mesh editor's BV town walls (feature parity P2d-2)", () => {
  it("replaces the stone curtain, curtain towers and passage gates with BV stonework picked by the wall", () => {
    const data = vectorRenderData(city, "regions"),
      wall = data.structures!.find(s => s.kind === "wall" && s.material === "stone")!,
      scene = createVectorScene(data);
    expect(wall.gates!.length).toBeGreaterThan(0);
    const meshes: THREE.Mesh[] = [];
    scene.group.traverse(o => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    const stone = meshes.find(m => m.name === "codex-town-defenses");
    expect(stone).toBeDefined();
    expect(vectorPickOwner(stone!)).toBe(wall.owner);
    // Each gate's flanks and lintel are one BV gatehouse: one replaced lintel per passage.
    const ids = new Set<number>(),
      index = stone!.geometry.getAttribute("buildingIndex");
    for (let i = 0; i < index.count; i++) ids.add(index.getX(i));
    const replaced = [...ids].map(i => wall.parts[i].kind);
    expect(replaced.filter(k => k === "gate")).toHaveLength(wall.gates!.length);
    // Curtain towers of a style with Blender-built parts carry their frame instead; without a renderer (tests) the
    // massing draws their plan.
    const towers = wall.parts.filter(part => part.kind === "tower" && part.id.startsWith("tower-"));
    expect(towers.length).toBeGreaterThan(0);
    expect(towers.every(tower => tower.partFrame || ids.has(wall.parts.indexOf(tower)))).toBe(true);
    expect(replaced.filter(k => k === "wall").length).toBeGreaterThan(0);
    scene.dispose();
  });
});

describe("meshless roads as the mesh editor's wearing-course ribbons (feature parity P2b)", () => {
  it("classifies main roads by the wall, keeps outlines only as hidden pick targets, and leaves water to bridges", () => {
    const data = vectorRenderData(city, "regions"),
      roads = data.roads!;
    expect(roads.ribbons.length).toBeGreaterThan(0);
    expect(new Set(roads.ribbons.map(r => r.surface)).size).toBeGreaterThan(0);
    // Runs end on the bank, so their segment midpoints are dry.
    for (const ribbon of roads.ribbons)
      for (let i = 1; i < ribbon.centerline.length; i++) {
        const a = ribbon.centerline[i - 1],
          b = ribbon.centerline[i],
          mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        expect(roads.water.polygons.some(w => containsRegion([{ outer: w, holes: [] }], mid))).toBe(false);
      }
    const scene = createVectorScene(data),
      meshes: THREE.Mesh[] = [];
    scene.group.traverse(o => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    const outlines = meshes.filter(m => m.userData.kind === "road");
    expect(outlines.length).toBeGreaterThan(0);
    expect(outlines.every(m => !m.visible)).toBe(true);
    const road = meshes.find(m => m.name.startsWith("ce-road-"))!;
    scene.group.updateMatrixWorld(true);
    expect(road.visible).toBe(true);
    // Just above the land, as in the mesh editor.
    expect(new THREE.Box3().setFromObject(road).max.y).toBeGreaterThan(0);
    scene.dispose();
  });
});

describe("meshless water as the mesh editor's water and bank meshes (feature parity P2c)", () => {
  it("sinks the river below a ground cut open for it, with banks, and keeps the river outline as a hidden pick target", () => {
    const data = vectorRenderData(city, "regions");
    expect(data.water?.map(w => w.kind)).toEqual(["river"]);
    const scene = createVectorScene(data),
      meshes: THREE.Mesh[] = [];
    scene.group.traverse(o => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    scene.group.updateMatrixWorld(true);
    const top = meshes.find(m => m.name === "ce-water-river")!,
      bank = meshes.find(m => m.name === "ce-bank")!;
    expect(top.visible).toBe(true);
    expect(bank).toBeDefined();
    // One metre below the land at the datum, as the mesh editor's water lies below its land.
    const box = new THREE.Box3().setFromObject(top);
    expect(box.max.y - scene.group.position.y).toBeCloseTo(-1, 5);
    const outline = meshes.find(m => m.userData.kind === "river")!;
    expect(outline.visible).toBe(false);
    expect(vectorPickOwner(outline)).toBe(outline.userData.id);
    // The ground is cut open where the river runs: its area is the window less the water.
    const ground = meshes.find(m => m.geometry.type === "ShapeGeometry" && m.userData.id === undefined)!,
      position = ground.geometry.getAttribute("position"),
      index = ground.geometry.getIndex()!;
    let area = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, index.getX(i + k)));
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    const water = data.water!.flatMap(w => w.polygons).reduce((n, p) => n + regionArea(p), 0),
      window = regionArea({
        outer: [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1]
        ].map(([x, y]) => [(x * data.extentMeters) / 2, (y * data.extentMeters) / 2] as [number, number]),
        holes: []
      });
    expect(water).toBeGreaterThan(0);
    expect(area).toBeLessThan(window - water * 0.9);
    scene.dispose();
  });
});
