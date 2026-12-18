import { describe, expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { naturalHeightFunction, reliefHeightFunction } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorRelief, VectorReliefRockMassPart } from "@/city-editor/types/vector/relief";
import { rockMassHeight } from "./rockMass";

/** A 60 m square summit centred on the origin, counter-clockwise: edge 0 south, 1 east, 2 north, 3 west. */
const SQUARE: Point[] = [
  [-30, -30],
  [30, -30],
  [30, 30],
  [-30, 30]
];
const CLIFF = { kind: "cliff", batterDegrees: 80, talusRunMeters: 30, talusDropShare: 0.25 } as const;

function mass(over: Partial<VectorReliefRockMassPart> = {}): VectorReliefRockMassPart {
  return { kind: "rock-mass", id: "rock", brow: SQUARE, summitMeters: 150, faces: [], defaultFace: CLIFF, ...over };
}

function relief(parts: VectorRelief["parts"]): VectorRelief {
  return { version: 1, source: "settings", seed: 1, parts, earthworks: [] };
}

describe("rock mass (steep-stronghold H1)", () => {
  it("keeps its summit level inside the brow whatever the ground under it", () => {
    const part = mass();
    for (const p of [
      [0, 0],
      [29, 29],
      [-29.5, 10]
    ] as Point[]) {
      expect(rockMassHeight(part, 0, p)).toBe(150);
      expect(rockMassHeight(part, 40, p)).toBe(150);
    }
  });

  it("falls by its cliff at the batter, then eases out over the talus to the ground", () => {
    const part = mass(),
      at = (x: number) => rockMassHeight(part, 0, [-30 - x, 0]);
    // The cliff takes 75% of the 150 m drop at 80°: 112.5 m over ~19.8 m.
    const tan = Math.tan((80 * Math.PI) / 180);
    expect(150 - at(5)).toBeCloseTo(5 * tan, 3);
    expect(150 - at(19)).toBeCloseTo(19 * tan, 3);
    // Within the scree the face is gentler than the cliff and still above the ground.
    const scree = at(30) - at(31);
    expect(scree).toBeGreaterThan(0);
    expect(scree).toBeLessThan(tan);
    expect(at(19.8 + 30 + 1)).toBe(0);
    expect(at(200)).toBe(0);
  });

  it("rounds its crown off the brow and breaks a banded cliff into pitches over ledges (stepped castle §9.1)", () => {
    const banded = mass({
      defaultFace: { ...CLIFF, talusDropShare: 0, bandMeters: 20, ledgeRunMeters: 10 },
      crown: { dropMeters: 10, runMeters: 30 }
    });
    // The crown eases off the brow: a gentle fall first, steepening toward its foot.
    const crown = (y: number) => 150 - rockMassHeight(banded, 0, [0, -30 - y]);
    expect(crown(0)).toBeCloseTo(0, 6);
    expect(crown(10)).toBeLessThan(crown(30) / 4);
    expect(crown(30)).toBeCloseTo(10, 0);
    // Down the cliff below the crown: no stretch of 60° or more falls past a band (with its seeded variation).
    let run = 0,
      longest = 0,
      prev = rockMassHeight(banded, 0, [0, -60]);
    for (let y = 61; y < 200; y++) {
      const h = rockMassHeight(banded, 0, [0, -y]);
      run = prev - h >= Math.tan((60 * Math.PI) / 180) ? run + prev - h : 0;
      longest = Math.max(longest, run);
      prev = h;
    }
    expect(longest).toBeGreaterThan(10);
    expect(longest).toBeLessThanOrEqual(20 * 1.4 + 1);
    expect(rockMassHeight(banded, 0, [0, -400])).toBe(0);
  });

  it("narrows the crown past cliffs to cliffRunMeters and keeps it wide past slopes (castle scarp §6.1)", () => {
    // Edge 0 (south) a natural slope the tiers descend, the others cliffs.
    const part = mass({
        faces: [{ from: 0, to: 0, face: { kind: "steep", slopeDegrees: 32 } }],
        crown: { dropMeters: 20, runMeters: 64, cliffRunMeters: 6 }
      }),
      south = (y: number) => 150 - rockMassHeight(part, 0, [0, -30 - y]),
      north = (y: number) => 150 - rockMassHeight(part, 0, [0, 30 + y]);
    // Past the slope the crown keeps its full width: 20 m over 64 m.
    expect(south(64)).toBeCloseTo(20, 0);
    expect(south(20)).toBeLessThan(3);
    // Past a cliff the crown is 6 m wide with its drop scaled (20 × 6 / 64), and the cliff falls from its foot.
    expect(north(6)).toBeCloseTo((20 * 6) / 64, 1);
    expect(north(16)).toBeGreaterThan(north(6) + 40);
    // Without cliffRunMeters every face keeps the full crown, as saved maps do.
    const old = mass({ crown: { dropMeters: 20, runMeters: 64 } });
    expect(150 - rockMassHeight(old, 0, [0, 30 + 20])).toBeLessThan(3);
  });

  it("gives each run of the brow its own face and blends them where they meet", () => {
    const part = mass({ faces: [{ from: 1, to: 1, face: { kind: "slope", runMeters: 300 } }] });
    const east = rockMassHeight(part, 0, [50, 0]),
      west = rockMassHeight(part, 0, [-50, 0]);
    expect(east).toBeGreaterThan(140);
    expect(west).toBeLessThan(80);
    // Near the south-east corner the two faces blend: between the slope's height and the cliff's.
    const corner = rockMassHeight(part, 0, [30, -35]),
      slopeOnly = rockMassHeight(mass({ defaultFace: { kind: "slope", runMeters: 300 } }), 0, [30, -35]),
      cliffOnly = rockMassHeight(mass(), 0, [30, -35]);
    expect(corner).toBeLessThan(slopeOnly);
    expect(corner).toBeGreaterThan(cliffOnly);
  });

  it("carries a way up at its grade through the cliff, its sides falling at 1:1", () => {
    const part = mass({
      access: [
        {
          line: [
            [-30, 0],
            [-400, 0]
          ],
          widthMeters: 6,
          gradePercent: 15
        }
      ]
    });
    for (const s of [10, 50, 200]) expect(rockMassHeight(part, 0, [-30 - s, 0])).toBeCloseTo(150 - 0.15 * s, 6);
    expect(rockMassHeight(part, 0, [-80, 8])).toBeCloseTo(150 - 0.15 * 50 - 5, 6);
    // Beyond where the way meets the ground it adds nothing.
    expect(rockMassHeight(part, 0, [-30 - 1100, 0])).toBe(0);
    expect(rockMassHeight(part, 0, [0, 0])).toBe(150);
  });

  it("starts a way at its own level, keeps its flanks at sideDegrees, and buries no cliff behind its start (H2)", () => {
    const line: Point[] = [
      [-30, 0],
      [-400, 0]
    ];
    const part = mass({
      access: [{ line, widthMeters: 6, gradePercent: 20, startMeters: 100, sideDegrees: 30 }]
    });
    expect(rockMassHeight(part, 0, [-80, 0])).toBeCloseTo(100 - 0.2 * 50, 6);
    expect(rockMassHeight(part, 0, [-80, 13])).toBeCloseTo(90 - 10 * Math.tan(Math.PI / 6), 6);
    // Behind the way's first point the cliff on the summit's south side is the cliff's alone.
    const cliffOnly = rockMassHeight(mass(), 0, [-20, -40]);
    expect(rockMassHeight(part, 0, [-20, -40])).toBeCloseTo(cliffOnly, 6);
    // A terrace with its own face falls by it, not by the default face.
    const terrace = { brow: SQUARE.map(([x, y]) => [x + 60, y] as Point), levelMeters: 120 },
      slope = { kind: "slope", runMeters: 200 } as const;
    const byDefault = mass({ terraces: [terrace], faces: [{ from: 0, to: 3, face: CLIFF }], defaultFace: slope }),
      byOwn = mass({
        terraces: [{ ...terrace, face: CLIFF }],
        faces: [{ from: 0, to: 3, face: CLIFF }],
        defaultFace: slope
      });
    expect(rockMassHeight(byOwn, 0, [100, 0])).toBeLessThan(rockMassHeight(byDefault, 0, [100, 0]) - 20);
  });

  it("holds a lower terrace beside the summit at its own level", () => {
    const part = mass({
      terraces: [
        {
          brow: [
            [30, -30],
            [90, -30],
            [90, 30],
            [30, 30]
          ],
          levelMeters: 120
        }
      ]
    });
    expect(rockMassHeight(part, 0, [60, 0])).toBe(120);
    expect(rockMassHeight(part, 0, [0, 0])).toBe(150);
    expect(rockMassHeight(part, 0, [100, 0])).toBeLessThan(120);
  });

  it("recedes its brow only inward and roughens its faces deterministically", () => {
    const part = mass({ roughness: { browMeters: 4, faceMeters: 3, seed: 7 } }),
      again = mass({ roughness: { browMeters: 4, faceMeters: 3, seed: 7 } });
    for (let a = 0; a < 64; a++) {
      const angle = (a / 64) * Math.PI * 2,
        r = 30 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))),
        outside: Point = [Math.cos(angle) * (r + 0.5), Math.sin(angle) * (r + 0.5)],
        inner: Point = [Math.cos(angle) * (r - 5), Math.sin(angle) * (r - 5)];
      expect(rockMassHeight(part, 0, outside)).toBeLessThan(150);
      expect(rockMassHeight(part, 0, inner)).toBe(150);
      expect(rockMassHeight(part, 0, outside)).toBe(rockMassHeight(again, 0, outside));
    }
  });

  it("is composed with the other parts by max, after them, and not added to them", () => {
    const parts: VectorRelief["parts"] = [mass(), { kind: "offset", meters: 20 }],
      at = naturalHeightFunction(relief(parts));
    expect(at([0, 0])).toBe(150);
    expect(at([-500, 0])).toBe(20);
    // A rock lower than the ground under it leaves the ground as it is.
    const buried = naturalHeightFunction(relief([mass({ summitMeters: 10 }), { kind: "offset", meters: 20 }]));
    expect(buried([0, 0])).toBe(20);
    // The earthworks still apply on top of it.
    const withDitch = reliefHeightFunction({
      ...relief(parts),
      earthworks: [
        {
          kind: "ditch",
          id: "d",
          line: [
            [-10, -40],
            [-10, 40]
          ],
          closed: false,
          widthMeters: 8,
          floorMeters: 140,
          floorWidthMeters: 4
        }
      ]
    });
    expect(withDitch([-10, 0])).toBe(140);
  });

  it("evaluates a 96-point brow in a couple of microseconds", () => {
    const brow: Point[] = Array.from({ length: 96 }, (_, i) => {
      const a = (i / 96) * Math.PI * 2;
      return [Math.cos(a) * (60 + 8 * Math.sin(a * 5)), Math.sin(a) * (60 + 8 * Math.sin(a * 5))];
    });
    const part = mass({
      brow,
      faces: [{ from: 10, to: 40, face: { kind: "steep", slopeDegrees: 50 } }],
      access: [
        {
          line: [
            [60, 0],
            [600, 0]
          ],
          widthMeters: 6,
          gradePercent: 12
        }
      ],
      roughness: { browMeters: 3, faceMeters: 2, seed: 3 }
    });
    const count = 200_000;
    let sum = 0;
    const started = performance.now();
    for (let i = 0; i < count; i++) sum += rockMassHeight(part, 5, [((i * 7) % 800) - 400, ((i * 13) % 800) - 400]);
    const microseconds = ((performance.now() - started) * 1000) / count;
    expect(sum).toBeGreaterThan(0);
    // Design target 2 µs; the bound leaves room for slow CI machines.
    expect(microseconds).toBeLessThan(4);
  });

  it("passes the document check and survives a save and load", () => {
    const doc = createVectorDocument("rock", 1200),
      part = mass({
        faces: [{ from: 3, to: 0, face: { kind: "steep", slopeDegrees: 55 } }],
        terraces: [
          {
            brow: [
              [30, -30],
              [70, -30],
              [70, 30],
              [30, 30]
            ],
            levelMeters: 130
          }
        ],
        access: [
          {
            line: [
              [-30, 0],
              [-400, 0]
            ],
            widthMeters: 5,
            gradePercent: 14
          }
        ],
        roughness: { browMeters: 2, faceMeters: 2, seed: 9 }
      });
    doc.environment = { features: {}, hidden: [], relief: relief([{ kind: "offset", meters: 2 }, part]) };
    expect(validateVectorDocument(doc).filter(e => e.includes("relief"))).toEqual([]);
    const loaded = JSON.parse(JSON.stringify(doc)) as typeof doc;
    expect(validateVectorDocument(loaded).filter(e => e.includes("relief"))).toEqual([]);
    for (const p of [
      [0, 0],
      [-45, 3],
      [50, 0],
      [-150, 1]
    ] as Point[])
      expect(vectorTerrain(loaded).heightAt(p)).toBeCloseTo(vectorTerrain(doc).heightAt(p), 9);

    const bad = (mutate: (p: VectorReliefRockMassPart) => void) => {
      const broken = structuredClone(doc);
      mutate(broken.environment!.relief!.parts[1] as VectorReliefRockMassPart);
      return validateVectorDocument(broken).includes("environment-relief");
    };
    expect(bad(p => (p.brow = p.brow.slice(0, 2)))).toBe(true);
    expect(
      bad(p => (p.defaultFace = { kind: "cliff", batterDegrees: 95, talusRunMeters: 1, talusDropShare: 0.2 }))
    ).toBe(true);
    expect(bad(p => (p.faces = [{ from: 0, to: 9, face: CLIFF }]))).toBe(true);
    expect(bad(p => (p.terraces![0].levelMeters = 200))).toBe(true);
    expect(bad(p => (p.access![0].gradePercent = 0))).toBe(true);
    const crowded = structuredClone(doc);
    crowded.environment!.relief!.parts.push(...Array.from({ length: 4 }, (_, i) => mass({ id: `r${i}` })));
    expect(validateVectorDocument(crowded).includes("environment-relief")).toBe(true);
  });
});
