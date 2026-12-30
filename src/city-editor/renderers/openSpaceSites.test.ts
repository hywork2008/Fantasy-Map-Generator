import { expect, it } from "vitest";
import { TREE_SPECIES } from "@/buildings/landscape/trees";
import { layoutCemetery } from "@/city-editor/generators/cemeteryLayout";
import { cemeteryPlots } from "@/city-editor/generators/cemeteryPlots";
import type { CemeteryPlan, CityDocument, Point } from "@/city-editor/types/document";
import { BURIAL_CULTURE_PRESETS } from "@/data/burialCultures";
import { renderCultureCemetery } from "./cultureCemeterySvg";
import { collectOpenSpacePlan } from "./openSpaceSites";

const ring: Point[] = [
  [-45, -45],
  [45, -45],
  [45, 45],
  [-45, 45]
];
const city: CityDocument = {
  format: "fmg-city-editor",
  version: 2,
  frame: { extentMeters: 150, cityRadiusMeters: 60, blockSizeMeters: 20 },
  mesh: { vertices: {}, edges: {}, faces: {} },
  featureGroups: [],
  gates: [],
  elements: []
};
function cemetery(): CemeteryPlan {
  return {
    id: "c",
    version: 1,
    seed: "open-spaces",
    form: "churchyard",
    faceId: "f",
    boundary: ring,
    courtyards: [ring],
    parts: [],
    accesses: [],
    trees: [],
    provenance: "generated",
    locked: false,
    gatePoint: [0, -45]
  };
}

it("shares legacy burial plots with SVG, including path, monument and tree exclusions", () => {
  const plan = cemetery();
  plan.parts = [
    { id: "graves", role: "graves", footprint: ring, entrances: [], locked: false },
    {
      id: "cross",
      role: "calvary",
      footprint: [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1]
      ],
      entrances: [],
      locked: false
    }
  ];
  plan.accesses = [
    {
      points: [
        [0, -45],
        [0, 45]
      ],
      widthMeters: 3
    }
  ];
  plan.trees = [[15, 15]];
  const before = JSON.stringify(plan);
  const plots = cemeteryPlots(plan, plan.parts[0]);
  const result = collectOpenSpacePlan([], [plan]);
  expect(result.sites.filter(s => s.model === "headstone").map(s => s.point)).toEqual(plots.map(p => p.point));
  expect(result.sites.filter(s => s.model === "ledger")).toHaveLength(plots.filter(p => p.slab).length);
  expect(plots.every(p => Math.abs(p.point[0]) >= 1.95 && Math.hypot(p.point[0] - 15, p.point[1] - 15) >= 2.2)).toBe(
    true
  );
  expect(JSON.stringify(plan)).toBe(before);
  const walls = result.sites.filter(s => s.model === "high_stone_wall");
  // Laid in ~4 m modules end to end (the Blender wall module), leaving the 3 m gate gap.
  expect(walls).toHaveLength(91);
  expect(walls.every(s => (s.width ?? 0) > 3.5 && (s.width ?? 0) < 4.5)).toBe(true);
  expect(walls.reduce((sum, s) => sum + (s.width ?? 0), 0)).toBeCloseTo(4 * 90 - 3, 6);
  expect(
    walls.filter(s => s.point[1] === -45).every(s => Math.abs(s.point[0]) - (s.width ?? 0) / 2 >= 1.5 - 1e-9)
  ).toBe(true);
});

it.each(Object.values(BURIAL_CULTURE_PRESETS))(
  "preserves the saved $id culture without adding ground graves or foreign symbols",
  profile => {
    const input = { ...cemetery(), burialProfile: profile };
    const saved = layoutCemetery(city, input)!;
    expect(saved).not.toBeNull();
    const result = collectOpenSpacePlan([], [saved]);
    expect(result.sites.length).toBeGreaterThan(0);
    if (profile.vegetation === "barren_gravel")
      expect(result.sites.some(s => s.model === "garden_parkland" || s.model === "sacred_yew")).toBe(false);
    expect(result.sites.filter(s => s.model === "headstone")).toHaveLength(
      saved.parts.filter(p => p.kind === "headstone_grid" || p.kind === "crowded_jumble").length
    );
    expect(result.sites.filter(s => s.model === "preaching_cross_calvary")).toHaveLength(
      saved.parts.filter(p => p.kind === "preaching_cross_calvary").length
    );
    if (profile.id === "edo_temple_town") expect(result.sites.some(s => s.model === "chapel")).toBe(false);
    if (profile.boundary === "open_desert_field")
      expect(result.sites.some(s => s.model === "high_stone_wall")).toBe(false);
    expect(result.sites.every(s => s.point.every(Number.isFinite) && Number.isFinite(s.angle))).toBe(true);
  }
);

it("keeps a rotated saved marker's position, orientation and dimensions", () => {
  const angle = 0.37,
    point: Point = [15, 24];
  const footprint: Point[] = [
    [-0.4, -0.65],
    [0.4, -0.65],
    [0.4, 0.65],
    [-0.4, 0.65]
  ].map(([x, y]) => [
    point[0] + x * Math.cos(angle) - y * Math.sin(angle),
    point[1] + x * Math.sin(angle) + y * Math.cos(angle)
  ]);
  const saved = cemetery();
  saved.parts = [{ id: "m", role: "monument", kind: "crowded_jumble", footprint, entrances: [], locked: false }];
  const marker = collectOpenSpacePlan([], [saved]).sites.find(s => s.model === "headstone")!;
  expect(marker.point[0]).toBeCloseTo(point[0]);
  expect(marker.point[1]).toBeCloseTo(point[1]);
  expect(marker.angle).toBeCloseTo(angle);
  expect(marker.width).toBeCloseTo(0.8);
  expect(marker.depth).toBeCloseTo(1.3);
});

it("uses saved park lawns, paths and canopy centers and radii", () => {
  const park = {
    faceId: "park",
    lawnPolygons: [ring],
    paths: [
      [
        [0, 0],
        [10, 0]
      ] as Point[]
    ],
    grassTufts: [[4, 5] as Point],
    trees: [{ center: [15, 20] as Point, radius: 4, subCircles: [] }]
  };
  const result = collectOpenSpacePlan([park], []);
  expect(result.sites).toEqual([{ model: "garden_parkland", point: [15, 20], radius: 4, angle: 0 }]);
  expect(result.surfaces[0].ring).toBe(park.lawnPolygons[0]);
  expect(result.surfaces.some(s => s.color === "#d8d1bf")).toBe(true);
  expect(result.surfaces.some(s => s.color === "#5d8249")).toBe(true);
});

it("derives solid water-terrace steps with increasing heights", () => {
  const saved = { ...cemetery(), burialProfile: BURIAL_CULTURE_PRESETS.varanasi_ghat };
  saved.accesses = [0, 0.8, 1.6].map(y => ({
    points: [
      [0, y],
      [20, y]
    ] as Point[],
    widthMeters: 0.3
  }));
  const steps = collectOpenSpacePlan([], [saved]).sites.filter(
    s => s.model === "flat_ground_markers" && s.depth === 0.85
  );
  expect(steps.map(s => s.height)).toEqual([0.2, 0.4, 0.6000000000000001]);
  expect(steps.every(s => s.width === 20 && s.depth === 0.85)).toBe(true);
});

it("uses boreal BV species for cold taiga parks and cemeteries while retaining saved footprints", () => {
  const document = {
    ...city,
    biome: { id: 9, key: "taiga", name: "Taiga", color: "green" },
    buildingAppearanceContext: {
      period: "ageOfExploration",
      temperatureC: 1,
      forest: true,
      arid: false,
      wetland: false
    }
  };
  const park = {
    faceId: "park",
    lawnPolygons: [ring],
    paths: [],
    grassTufts: [],
    trees: Array.from({ length: 12 }, (_, i) => ({ center: [i * 7, 10] as Point, radius: 3, subCircles: [] }))
  };
  const saved = cemetery();
  saved.trees = [[15, 15]];
  const before = JSON.stringify({ park, saved });
  const result = collectOpenSpacePlan([park], [saved], document);
  const trees = result.sites.filter(site => site.model === "norway_spruce" || site.model === "silver_birch");
  expect(trees).toHaveLength(13);
  expect(trees.some(tree => tree.model === "silver_birch")).toBe(true);
  expect(trees.find(tree => tree.point[0] === 15 && tree.point[1] === 15)?.model).toBe("norway_spruce");
  expect(trees.filter(tree => tree.radius).map(tree => tree.radius)).toEqual(park.trees.map(tree => tree.radius));
  expect(JSON.stringify({ park, saved })).toBe(before);
  const barren = {
    ...saved,
    burialProfile: Object.values(BURIAL_CULTURE_PRESETS).find(profile => profile.vegetation === "barren_gravel")!
  };
  expect(collectOpenSpacePlan([], [barren], document).sites.some(site => site.model === "norway_spruce")).toBe(false);
});

it.each([
  ["hotDesert", ["date_palm"]],
  ["savanna", ["umbrella_thorn", "date_palm"]],
  ["coldDesert", ["saxaul"]],
  ["tropicalRainforest", ["kapok"]],
  ["temperateRainforest", ["western_red_cedar"]],
  ["wetland", ["black_alder"]],
  ["mediterraneanWoodlandScrub", ["olive"]],
  ["montaneForest", ["silver_fir"]],
  ["mangrove", ["red_mangrove"]],
  ["xericShrubland", ["tamarisk", "date_palm"]],
  ["heathMoorland", ["rowan"]],
  ["volcanicSoil", ["canary_pine"]]
] as const)("uses arid BV species for %s parks and cemeteries", (key, expected) => {
  const document = { ...city, biome: { id: 1, key, name: key, color: "yellow" } };
  const park = {
    faceId: "park",
    lawnPolygons: [ring],
    paths: [],
    grassTufts: [],
    trees: Array.from({ length: 12 }, (_, i) => ({ center: [i * 7, 10] as Point, radius: 3, subCircles: [] }))
  };
  const saved = cemetery();
  saved.trees = [[15, 15]];
  const models = new Set(
    collectOpenSpacePlan([park], [saved], document)
      .sites.filter(site => (TREE_SPECIES as readonly string[]).includes(site.model))
      .map(site => site.model)
  );
  expect([...models].every(model => (expected as readonly string[]).includes(model))).toBe(true);
  expect(models.has(expected[0])).toBe(true);
});

it.each(Object.values(BURIAL_CULTURE_PRESETS))(
  "retains $id vegetation in a neutral climate and suppresses it on ice",
  profile => {
    const plan = { ...cemetery(), burialProfile: profile, trees: [[15, 15] as Point] };
    const temperate = { ...city, biome: { id: 1, key: "temperateDeciduousForest", name: "Woodland", color: "green" } };
    const before = JSON.stringify(plan);
    const sites = collectOpenSpacePlan([], [plan], temperate).sites.filter(s =>
      (TREE_SPECIES as readonly string[]).includes(s.model)
    );
    expect(sites.map(s => s.model)).toEqual(profile.vegetation === "barren_gravel" ? [] : [profile.vegetation]);
    const ice = { ...temperate, biome: { id: 1, key: "glacier", name: "Ice", color: "white" } };
    expect(
      collectOpenSpacePlan([], [plan], ice).sites.some(s => (TREE_SPECIES as readonly string[]).includes(s.model))
    ).toBe(false);
    expect(renderCultureCemetery(plan, ice).querySelectorAll(".ce-cemetery-tree")).toHaveLength(0);
    expect(renderCultureCemetery(plan, temperate).querySelectorAll(".ce-cemetery-tree")).toHaveLength(
      profile.vegetation === "barren_gravel" ? 0 : 1
    );
    expect(JSON.stringify(plan)).toBe(before);
  }
);

it("gives the keeper's cottage its real size in a large yard, its door to the yard, and none in a small one", () => {
  const burialProfile = BURIAL_CULTURE_PRESETS.medieval_parish;
  const cottageOf = (half: number) => {
    const boundary = ring.map(([x, y]): Point => [(x / 45) * half, (y / 45) * half]);
    const plan = layoutCemetery(city, {
      ...cemetery(),
      boundary,
      courtyards: [boundary],
      gatePoint: [0, -half],
      burialProfile
    })!;
    return { plan, sites: collectOpenSpacePlan([], [plan]).sites.filter(s => s.model === "cottage") };
  };
  const { plan, sites } = cottageOf(20);
  expect(sites).toHaveLength(1);
  expect(sites[0].width).toBeCloseTo(6, 6);
  expect(sites[0].depth).toBeCloseTo(5, 6);
  // The door is on local +Z, which is plan (sin, -cos) of the angle: the yard's middle lies that way.
  const { point, angle } = sites[0];
  expect(Math.sin(angle) * (0 - point[0]) - Math.cos(angle) * (0 - point[1])).toBeGreaterThan(0);
  // The central walk stays clear.
  const part = plan.parts.find(p => p.kind === "caretaker_cottage")!;
  for (const [x] of part.footprint) expect(Math.abs(x)).toBeGreaterThan(1.3);
  expect(cottageOf(9).sites).toHaveLength(0);
});

it("draws no cottage on the 2.5 x 2 m plot of a city saved before", () => {
  const plan = cemetery();
  plan.parts = [
    {
      id: "old",
      role: "ritual",
      kind: "caretaker_cottage",
      footprint: [
        [0, 0],
        [2.5, 0],
        [2.5, 2],
        [0, 2]
      ],
      entrances: [],
      locked: false
    }
  ];
  expect(collectOpenSpacePlan([], [plan]).sites.some(s => s.model === "cottage")).toBe(false);
});
