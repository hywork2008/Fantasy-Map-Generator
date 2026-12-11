import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { adoptedVariant } from "@/city3d/adoption";
import { POLYGON_HOUSE_VARIANTS } from "./houseVariants";
import { createKitHouse, createKitHouseGeometry, kitHouseSupported, kitTerraceSpecs } from "./kitHouses";
import { defaultPolygonHouseSpec, type PolygonHouseSpec } from "./polygonHouses";

const thatched = (footprint: Point[], entrance: Point, jetty = 0.4): PolygonHouseSpec => {
  const base = defaultPolygonHouseSpec(0);
  return {
    ...base,
    footprint,
    entrance,
    massing: {
      ...base.massing,
      jettyMeters: jetty,
      roof: { form: "gable", pitchDeg: 45, ridgeAzimuth: Math.PI / 2, material: "thatch" }
    }
  };
};
// A skewed lot: the back wall is 25 degrees off square.
const skewed = thatched(
  [
    [-3, -5],
    [3, -5],
    [3, 5],
    [-3, 7.8]
  ],
  [0, -5]
);
// A rectangle with a 1 cm grid jog in its side wall, which CE used to roof flat.
const jogged = thatched(
  [
    [-3, -5],
    [3, -5],
    [3, 0],
    [3.01, 0],
    [3.01, 5],
    [-3, 5]
  ],
  [0, -5]
);

function bounds(geometry: THREE.BufferGeometry) {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

describe("kit houses", () => {
  it("are registered for house.polygon and adopted by CE at both levels", () => {
    for (const level of ["low", "high"]) {
      const ids = POLYGON_HOUSE_VARIANTS.filter(v => v.level === level).map(v => v.id);
      expect(ids).toContain(`house.polygon@${level}#codex-gpt-6.1-sol`);
      expect(ids).toContain(`house.polygon@${level}#claude-opus-5.5`);
      expect(adoptedVariant("house.polygon", level).id).toBe(`house.polygon@${level}#claude-opus-5.5`);
    }
  });

  it.each([
    ["skewed", skewed],
    ["jogged", jogged],
    ["narrow", defaultPolygonHouseSpec(0)],
    ["trapezoidal hip", defaultPolygonHouseSpec(1)]
  ] as const)("build a %s lot on its outline with a pitched roof, finite and coloured", (_, spec) => {
    expect(kitHouseSupported(spec)).toBe(true);
    for (const quality of ["low", "high"] as const) {
      const geometry = createKitHouseGeometry(spec, quality);
      const box = bounds(geometry);
      const xs = spec.footprint.map(p => p[0]),
        zs = spec.footprint.map(p => -p[1]);
      // Walls stand on the lot; only eaves (0.35 m), the jettied front and ridge pieces reach past it.
      expect(box.min.x).toBeGreaterThan(Math.min(...xs) - 1.3);
      expect(box.max.x).toBeLessThan(Math.max(...xs) + 1.3);
      expect(box.min.z).toBeGreaterThan(Math.min(...zs) - 1.3);
      expect(box.max.z).toBeLessThan(Math.max(...zs) + 1.3);
      expect(box.min.y).toBeCloseTo(0, 5);
      const eave = spec.massing.eaveHeightMeters;
      // A pitched roof: well above the eaves, never above CE's 4 m rise plus covering and chimney.
      expect(box.max.y).toBeGreaterThan(eave + 1);
      expect(box.max.y).toBeLessThan(eave + 4 + 0.4 + 1.3);
      for (const name of ["position", "normal", "color"]) {
        const values = Array.from(geometry.getAttribute(name).array);
        expect(values.every(Number.isFinite)).toBe(true);
        if (name === "color") expect(values.every(v => v >= 0 && v <= 1)).toBe(true);
      }
      const triangles = geometry.getAttribute("position").count / 3;
      expect(triangles).toBeLessThan(quality === "high" ? 6000 : 600);
      geometry.dispose();
    }
  });

  it("puts a wall under every side of the outline and faces walls outwards", () => {
    const geometry = createKitHouseGeometry(skewed, "low");
    const position = geometry.getAttribute("position"),
      normal = geometry.getAttribute("normal");
    const centre = new THREE.Vector3(0, 0, -1);
    let walls = 0;
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(normal.getY(i)) > 0.01 || position.getY(i) > 3) continue;
      const out = new THREE.Vector3(position.getX(i) - centre.x, 0, position.getZ(i) - centre.z);
      expect(out.dot(new THREE.Vector3(normal.getX(i), 0, normal.getZ(i)))).toBeGreaterThan(0);
      walls++;
    }
    // The low tier has no parts: each side shows at least its ground-floor wall's foot.
    expect(walls).toBeGreaterThanOrEqual(4 * 3);
    geometry.dispose();
  });

  it("is the same house every time and owns its resources", () => {
    const a = createKitHouseGeometry(skewed, "high"),
      b = createKitHouseGeometry(skewed, "high");
    expect(Array.from(a.getAttribute("position").array)).toEqual(Array.from(b.getAttribute("position").array));
    expect(Array.from(a.getAttribute("color").array)).toEqual(Array.from(b.getAttribute("color").array));
    a.dispose();
    b.dispose();
    const house = createKitHouse(skewed, "high");
    const mesh = house.pickables[0];
    const spies = [mesh.geometry, mesh.material as THREE.Material].map(r => vi.spyOn(r, "dispose"));
    house.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });

  it("leaves a truly concave lot to the polygon house", () => {
    expect(kitHouseSupported(defaultPolygonHouseSpec(2))).toBe(false);
    const geometry = createKitHouseGeometry(defaultPolygonHouseSpec(2), "low");
    expect(geometry.getAttribute("position").count).toBeGreaterThan(0);
    geometry.dispose();
  });
  it("keeps a party wall blind and without eaves, also when the ring runs clockwise", () => {
    const rect: Point[] = [
      [-3, -5],
      [3, -5],
      [3, 5],
      [-3, 5]
    ];
    const free = thatched(rect, [0, -5], 0);
    const party = {
      ...free,
      massing: { ...free.massing, roof: { ...free.massing.roof, partyWalls: [1] } }
    };
    // The same house drawn clockwise: edge 1 (x = 3) becomes edge n - 2 - 1 = 1 of [-3,5],[3,5],[3,-5],[-3,-5].
    const clockwise = { ...party, footprint: [...rect].reverse() };
    const maxX = (spec: PolygonHouseSpec) => bounds(createKitHouseGeometry(spec, "high")).max.x;
    expect(maxX(free)).toBeGreaterThan(3.2);
    expect(maxX(party)).toBeLessThan(3.05);
    expect(maxX(clockwise)).toBeLessThan(3.05);
    expect(bounds(createKitHouseGeometry(party, "high")).min.x).toBeLessThan(-3.2);
  });
  it("jetties a skewed terrace house over the street only, along its party walls", () => {
    // Side walls lean 17 degrees off square; both are shared with neighbours.
    const lot: Point[] = [
      [-3, -5],
      [3, -5],
      [6, 5],
      [0, 5]
    ];
    const base = thatched(lot, [0, -5], 0.4);
    const spec = { ...base, massing: { ...base.massing, roof: { ...base.massing.roof, partyWalls: [1, 3] } } };
    expect(spec.massing.floors.length).toBeGreaterThan(1);
    const p = createKitHouseGeometry(spec, "low").getAttribute("position");
    let front = 0;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k),
        y = -p.getZ(k);
      // Never past either side wall's line...
      expect(x).toBeLessThan(3 + 0.3 * (y + 5) + 0.06);
      expect(x).toBeGreaterThan(-3 + 0.3 * (y + 5) - 0.06);
      front = Math.min(front, y);
    }
    // ...but out over the street.
    expect(front).toBeLessThan(-5.3);
  });
  it("dresses a jettied shop front with the Blender door, shop and windows inside its plot and budget", () => {
    const [shop] = kitTerraceSpecs();
    const home = {
      ...shop,
      massing: {
        ...shop.massing,
        floors: shop.massing.floors.map(f => (f.level === 0 ? { ...f, use: "residential" } : f))
      }
    } as PolygonHouseSpec;
    const triangles = (spec: PolygonHouseSpec, quality: "high" | "low") =>
      createKitHouseGeometry(spec, quality).getAttribute("position").count / 3;
    // The shop part's counter and pentice reach into the street below the jetty (front wall at z = 2.9).
    const reach = (spec: PolygonHouseSpec) => {
      const p = createKitHouseGeometry(spec, "high").getAttribute("position");
      let z = -Infinity;
      for (let k = 0; k < p.count; k++) if (p.getY(k) < 2.4) z = Math.max(z, p.getZ(k));
      return z;
    };
    expect(reach(shop)).toBeGreaterThan(3.3);
    expect(reach(home)).toBeLessThan(3.1);
    // Budgets: a detailed street house stays under 3,000 triangles, the far one under 100.
    expect(triangles(shop, "high")).toBeLessThan(3000);
    expect(triangles(shop, "low")).toBeLessThan(100);
    // The parts stay between the party wall lines (the plot runs x -6.3..-2.1, its far end 0.25 m over).
    const p = createKitHouseGeometry(shop, "high").getAttribute("position");
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k),
        y = -p.getZ(k);
      expect(x).toBeLessThan(-2.1 + (0.25 * (y + 2.9)) / 5.8 + 0.07);
    }
  });
  it("frames a free gable and keeps the windows where they are whatever the wall finish", () => {
    const [end] = kitTerraceSpecs();
    const plain = { ...end, appearance: { ...end.appearance, wallFinish: "limewash" } } as PolygonHouseSpec;
    // The free end wall runs from (-6.05, 2.9) to (-6.3, -2.9); its gable stands above the 5.3 m eaves.
    const gableTimbers = (spec: PolygonHouseSpec) => {
      const p = createKitHouseGeometry(spec, "high").getAttribute("position");
      let count = 0;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k),
          y = -p.getZ(k);
        if (p.getY(k) > 5.6 && x < -6.3 + (0.25 * (y + 2.9)) / 5.8 - 0.03) count++;
      }
      return count;
    };
    expect(gableTimbers(end)).toBeGreaterThan(30);
    expect(gableTimbers(plain)).toBe(0);
    // Window and shop backings (the darkest faces) sit in the same places with or without the timbers.
    const dark = (spec: PolygonHouseSpec) => {
      const g = createKitHouseGeometry(spec, "high");
      const p = g.getAttribute("position"),
        c = g.getAttribute("color");
      const out: string[] = [];
      for (let k = 0; k < p.count; k++)
        if (Math.max(c.getX(k), c.getY(k), c.getZ(k)) < 0.13)
          out.push([p.getX(k), p.getY(k), p.getZ(k)].map(v => v.toFixed(3)).join(","));
      return out.sort();
    };
    // (The framed house has dark timbers too, so its set holds the plain house's backings and more.)
    const framedDark = new Set(dark(end));
    const plainDark = dark(plain);
    expect(plainDark.length).toBeGreaterThan(0);
    expect(plainDark.filter(v => !framedDark.has(v))).toEqual([]);
  });
});
