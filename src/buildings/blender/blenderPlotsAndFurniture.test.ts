import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as stalls } from "@/buildings/medieval/06-market-stallsModels";
import { models as cemetery } from "@/buildings/medieval/44-cemetery-facilitiesModels";
import type { MARKET_CLOTH_COLORS } from "@/buildings/medieval/marketAppearance";
import { OPUS_BUTCHERY, OPUS_TOWN_TRADES } from "@/buildings/medieval/opusTradeProfiles";
import { placementDefinition } from "@/buildings/placementModels";
import { MODEL_VARIANTS } from "@/buildings/variants";
import { adoptedVariant } from "@/city3d/adoption";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";

// The butcher's and cutler's plots, the churchyard's gallery, lych-gate and cross, the grain table and the canopied
// market cross (docs/plan/mv-blender-models.md §23-29).
type Vec = [number, number, number];
interface Spec {
  id: string;
  family: string;
  levels: readonly string[];
  /** Plan box [min x, min z, max x, max z] the model must fill exactly, and its greatest height. */
  plan: [number, number, number, number];
  height: number;
  triangles: Record<string, number>;
  /** Straight ways that must stay clear, from a to b. */
  ways: [Vec, Vec][];
}
const LEVELS = ["low", "high"] as const;
/** Parallel rays over a passage centred on x, `half` to each side, at foot, waist and head height. */
const passage = (x: number, half: number, z0: number, z1: number, floor = 0.2): [Vec, Vec][] =>
  [x - half, x, x + half].flatMap(u =>
    [floor, 1.1, 1.95].map((y): [Vec, Vec] => [
      [u, y, z0],
      [u, y, z1]
    ])
  );
const plot = (w: number, d: number): Spec["plan"] => [-w / 2, -d / 2, w / 2, d / 2];
const specs: Spec[] = [
  {
    id: "trade-workshop.dedicated-butchery",
    family: "medieval.trade-workshop.dedicated-butchery",
    levels: LEVELS,
    plan: plot(OPUS_BUTCHERY.width, OPUS_BUTCHERY.depth),
    height: OPUS_BUTCHERY.height,
    triangles: { low: 7500, high: 45000 },
    // The shop door, and the stock gate back to the scalding shed and into the open bays.
    ways: [
      ...passage(OPUS_BUTCHERY.entrance.position[0], 0.5, 6.5, 4.0, 0.4),
      ...passage(3.8, 1.4, 6.5, -4.0),
      ...passage(0.7, 0.5, -1.0, -4.6)
    ]
  },
  {
    id: "trade-workshop.dedicated-cutlery",
    family: "medieval.trade-workshop.dedicated-cutlery",
    levels: LEVELS,
    plan: plot(OPUS_TOWN_TRADES.cutlery.width, OPUS_TOWN_TRADES.cutlery.depth),
    height: OPUS_TOWN_TRADES.cutlery.height,
    triangles: { low: 5000, high: 30000 },
    // The shop door, the side gate back to the forge door, and the back door to the hafting bench.
    ways: [
      ...passage(OPUS_TOWN_TRADES.cutlery.entrance.position[0], 0.45, 5, 3.2, 0.4),
      ...passage(-4.3, 0.35, 5, -2.4),
      ...passage(-0.4, 0.1, 1.2, -2.6, 0.4)
    ]
  },
  {
    id: "lych-gate",
    family: "medieval.lych-gate",
    levels: LEVELS,
    plan: [-1.637, -2.524, 1.637, 2.524],
    height: 4.3,
    triangles: { low: 2000, high: 9000 },
    ways: passage(0, 0.65, 2.6, -2.6)
  },
  {
    id: "churchyard-cross",
    family: "medieval.churchyard-cross",
    levels: LEVELS,
    plan: [-1.2, -1.2, 1.2, 1.2],
    height: 5.41,
    triangles: { low: 500, high: 3500 },
    ways: []
  },
  {
    id: "market-grain-table",
    family: "medieval.market-grain-table",
    levels: LEVELS,
    plan: [-1.795, -1.216, 1.795, 1.216],
    height: 1.3,
    triangles: { low: 1200, high: 4500 },
    // The seller's place between the board and the sacks.
    ways: [
      [
        [-1.7, 1.0, 0.05],
        [1.7, 1.0, 0.05]
      ]
    ]
  },
  {
    id: "market-goods-booth",
    family: "medieval.market-goods-booth",
    levels: LEVELS,
    plan: [-2.3, -1.75, 2.3, 1.75],
    height: 3,
    triangles: { low: 1500, high: 4000 },
    // The merchant's place between the board and the hung cloths.
    ways: [0.3, 0.95].map((y): [Vec, Vec] => [
      [-2.2, y, 0.05],
      [2.2, y, 0.05]
    ])
  },
  {
    id: "market-cross-canopied",
    family: "medieval.market-cross-canopied",
    levels: LEVELS,
    plan: [-2.9, -2.9, 2.9, 2.9],
    height: 7.9,
    triangles: { low: 4500, high: 18000 },
    // In from any side between the piers up to the bench.
    ways: [0, 1, 2, 3, 4, 5, 6, 7].flatMap(k =>
      [0.5, 1.2, 2.2].map((y): [Vec, Vec] => {
        const a = (k * Math.PI) / 4;
        return [
          [Math.sin(a) * 3, y, Math.cos(a) * 3],
          [Math.sin(a) * 0.8, y, Math.cos(a) * 0.8]
        ];
      })
    )
  },
  {
    id: "town-church-large",
    family: "medieval.town-church-large",
    levels: LEVELS,
    plan: [-17.6225, -9.925, 17.6225, 9.925],
    height: 27.8,
    triangles: { low: 12000, high: 48000 },
    // Through the south porch to the inner door, and up to the west door: where CE brings its outside stairs.
    ways: [
      ...passage(1.95, 0.75, 10.4, 6.2),
      ...[-0.8, 0, 0.8].flatMap(u =>
        [0.2, 1.1, 1.95].map((y): [Vec, Vec] => [
          [-18.4, y, -1.45 + u],
          [-16.8, y, -1.45 + u]
        ])
      )
    ]
  },
  {
    id: "stone-cottage",
    family: "medieval.stone-cottage",
    levels: ["low", "high", "default"],
    plan: [-3, -2.5, 3, 2.5],
    height: 4.6,
    triangles: { low: 1200, high: 14000, default: 14000 },
    // Up to the door from the yard, under its 1.8 m lintel.
    ways: [0.3, 1.0, 1.65].flatMap(y =>
      [-0.3, 0, 0.3].map((x): [Vec, Vec] => [
        [x, y, 2.6],
        [x, y, 1.5]
      ])
    )
  },
  {
    id: "mourning-cloister",
    family: "cemetery.mourning_cloister",
    levels: ["default"],
    plan: [-1.25, -1, 1.25, 1],
    height: 4.6,
    triangles: { default: 5000 },
    // In through one arch and along the walk.
    ways: [
      // From the graves (-z): CE sets the bay with its back to the wall on the +z side of the yard.
      ...passage(-0.6, 0.35, -1.05, 0.2, 0.3),
      [
        [-1.3, 1.2, -0.2],
        [1.3, 1.2, -0.2]
      ]
    ]
  }
];
const cases = specs.flatMap(spec => spec.levels.map(level => ({ name: `${spec.id} ${level}`, spec, level })));
const idOf = (spec: Spec, level: string) => `${spec.family}@${level}#claude-opus-5.6~blender`;
const build = (spec: Spec, level: string) =>
  (MODEL_VARIANTS.find(v => v.id === idOf(spec, level))!.create as () => CityStructureMeshes)();

describe.each(cases)("Blender $name", ({ spec, level }) => {
  it("is registered with its maker and adopted by CE", () => {
    const variant = adoptedVariant(spec.family, level);
    expect(variant.id).toBe(idOf(spec, level));
    expect(variant.author).toBe("Claude Opus 5.6");
    // The gallery and the cottage are drawn from the cemetery plan, not placed.
    if (level !== "default" && spec.id !== "stone-cottage")
      expect(placementDefinition(spec.id, level as "low" | "high")?.variant).toBe(variant.id);
  });

  it("fills its plot, stands on the ground and keeps its ways clear", () => {
    const model = build(spec, level);
    model.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model.group, true);
    [box.min.x, box.min.z, box.max.x, box.max.z].forEach((v, i) => {
      expect(v).toBeCloseTo(spec.plan[i], 2);
    });
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThanOrEqual(spec.height + 1e-4);
    // Both faces count: a ray must not start inside a solid either.
    (model.pickables[0].material as THREE.Material).side = THREE.DoubleSide;
    for (const [a, b] of spec.ways) {
      const from = new THREE.Vector3(...a);
      const way = new THREE.Vector3(...b).sub(from);
      const length = way.length();
      const hits = new THREE.Raycaster(from, way.normalize(), 0, length).intersectObjects(model.pickables);
      expect({ a, b, hit: hits[0]?.point.toArray().map(v => +v.toFixed(2)) }).toEqual({ a, b, hit: undefined });
    }
    model.dispose();
  });

  it("carries finite normals and baked colours and owns its resources", () => {
    const model = build(spec, level);
    const { geometry } = model.pickables[0];
    expect(geometry.getAttribute("position").count / 3).toBeLessThan(spec.triangles[level]);
    for (const name of ["position", "normal", "color"]) {
      const values = Array.from(geometry.getAttribute(name).array);
      expect(values.every(Number.isFinite)).toBe(true);
      if (name === "color") expect(values.every(v => v >= 0 && v <= 1)).toBe(true);
    }
    const spies = [geometry, model.pickables[0].material as THREE.Material].map(r => vi.spyOn(r, "dispose"));
    model.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });
});

it("recolours only the grain table's front cloth with the market palette", () => {
  const model = stalls.find(m => m.id === "market-grain-table")!;
  const colours = (palette: keyof typeof MARKET_CLOTH_COLORS) => {
    const built = model.appearances!.create("medieval.market-grain-table@high#claude-opus-5.6~blender", palette);
    const { color, position } = built.pickables[0].geometry.attributes;
    const out = { color: Array.from(color.array), position: Array.from(position.array) };
    built.dispose();
    return out;
  };
  const ochre = colours("ochre"),
    woad = colours("woad");
  const changed = new Set<number>();
  ochre.color.forEach((v, i) => {
    if (Math.abs(v - woad.color[i]) > 1e-3) changed.add(Math.floor(i / 3));
  });
  expect(changed.size).toBeGreaterThan(0);
  // The cloth hangs at the front edge of the board.
  for (const vertex of changed) expect(ochre.position[vertex * 3 + 2]).toBeGreaterThan(1.17);
});

it("offers the gallery bay beside the Codex cloister in the viewer", () => {
  const labels = cemetery.find(m => m.id === "mourning-cloister")!.variants!.map(v => v.label);
  expect(labels).toEqual(["Codex", "Blender"]);
});
