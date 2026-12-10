import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import type { Point } from "@/city-editor/types/primitives";
import { roofOutline } from "@/utils/roofOutline";

/** Two walls closer than this, nearly parallel and overlapping, are one party wall between two houses. */
const PARTY_GAP_METERS = 0.35;
const PARTY_ANGLE_DEGREES = 12;
/** The shared stretch must cover this share of the shorter wall and at least a metre. */
const PARTY_OVERLAP = 0.4;
/** A plot whose street front is narrower than this share of its depth turns its gable to the street. */
const GABLE_FRONT_RATIO = 0.7;

interface Edge {
  house: number;
  index: number;
  a: Point;
  b: Point;
  length: number;
  u: Point;
}

function edgesOf(house: number, ring: readonly Point[]): Edge[] {
  return ring.flatMap((a, index) => {
    const b = ring[(index + 1) % ring.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return length < 0.5
      ? []
      : [{ house, index, a, b, length, u: [(b[0] - a[0]) / length, (b[1] - a[1]) / length] as Point }];
  });
}

function shared(e: Edge, f: Edge): boolean {
  const cos = Math.abs(e.u[0] * f.u[0] + e.u[1] * f.u[1]);
  if (cos < Math.cos((PARTY_ANGLE_DEGREES * Math.PI) / 180)) return false;
  // Distance of each end of the shorter wall from the other wall's line.
  const [short, long] = e.length <= f.length ? [e, f] : [f, e];
  const off = (p: Point) => Math.abs((p[0] - long.a[0]) * long.u[1] - (p[1] - long.a[1]) * long.u[0]);
  if (off(short.a) > PARTY_GAP_METERS || off(short.b) > PARTY_GAP_METERS) return false;
  const along = (p: Point) => (p[0] - long.a[0]) * long.u[0] + (p[1] - long.a[1]) * long.u[1];
  const s0 = along(short.a),
    s1 = along(short.b);
  const overlap = Math.min(long.length, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1));
  return overlap >= Math.max(1, PARTY_OVERLAP * short.length);
}

/**
 * The walls each house shares with a neighbour, as edge indices of its `roofOutline`. Houses are compared through a
 * 4 m grid of their walls, so a town's worth of lots stays cheap.
 */
export function partyWalls(rings: readonly (readonly Point[])[]): number[][] {
  const outlines = rings.map(ring => roofOutline(ring));
  const result = outlines.map(() => new Set<number>());
  const cell = 4,
    grid = new Map<string, Edge[]>();
  const keys = (e: Edge) => {
    const x0 = Math.floor((Math.min(e.a[0], e.b[0]) - PARTY_GAP_METERS) / cell),
      x1 = Math.floor((Math.max(e.a[0], e.b[0]) + PARTY_GAP_METERS) / cell),
      y0 = Math.floor((Math.min(e.a[1], e.b[1]) - PARTY_GAP_METERS) / cell),
      y1 = Math.floor((Math.max(e.a[1], e.b[1]) + PARTY_GAP_METERS) / cell),
      out: string[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${x},${y}`);
    return out;
  };
  outlines.forEach((ring, house) => {
    for (const e of edgesOf(house, ring)) {
      const seen = new Set<Edge>();
      for (const key of keys(e))
        for (const f of grid.get(key) ?? []) {
          if (f.house === house || seen.has(f)) continue;
          seen.add(f);
          if (shared(e, f)) {
            result[house].add(e.index);
            result[f.house].add(f.index);
          }
        }
      for (const key of keys(e)) grid.set(key, [...(grid.get(key) ?? []), e]);
    }
  });
  return result.map(set => [...set].sort((a, b) => a - b));
}

function wrapAzimuth(radians: number): number {
  const turns = (radians + Math.PI) / (Math.PI * 2);
  return (turns - Math.floor(turns)) * Math.PI * 2 - Math.PI;
}

/**
 * Terrace roofs (docs/plan/house-kit.md §5.2): a house that shares walls with its neighbours turns those walls into
 * gable ends, so the ridge runs on along the row and no hip stands between two houses, unless its plot is narrow and
 * deep, when it turns its gable to the street and meets its neighbours at the eaves, as narrow medieval plots did.
 * Neighbours in a row have like plots, so the same rule gives the row one roof direction. Only four-cornered pitched
 * roofs change; the party walls are recorded on every roof for the detailed houses.
 */
export function alignTerraceRoofs(
  houses: readonly { polygon: readonly Point[]; massing: BuildingMassing }[]
): BuildingMassing[] {
  const walls = partyWalls(houses.map(house => house.polygon));
  return houses.map(({ polygon, massing }, i) => {
    const party = walls[i];
    if (!party.length) return massing;
    const roof = { ...massing.roof, partyWalls: party };
    const ring = roofOutline(polygon);
    if (ring.length !== 4 || (roof.form !== "gable" && roof.form !== "hip")) return { ...massing, roof };
    const mid = (k: number): Point => [
      (ring[k][0] + ring[(k + 1) % 4][0]) / 2,
      (ring[k][1] + ring[(k + 1) % 4][1]) / 2
    ];
    const length = (k: number) => Math.hypot(ring[(k + 1) % 4][0] - ring[k][0], ring[(k + 1) % 4][1] - ring[k][1]);
    // Option k: walls k and k + 2 are the gable ends, the ridge runs between their midpoints.
    const option = (k: number) => {
      const a = mid(k),
        b = mid(k + 2),
        ridge = Math.hypot(b[0] - a[0], b[1] - a[1]),
        span = (length(k) + length(k + 2)) / 2,
        ends = [k, k + 2].filter(e => party.includes(e)).length;
      return { k, azimuth: Math.atan2(b[1] - a[1], b[0] - a[0]), ridge, span, ends };
    };
    const [first, second] = [option(0), option(1)];
    let chosen = first.ends > second.ends ? first : second.ends > first.ends ? second : null;
    if (chosen && chosen.ridge < GABLE_FRONT_RATIO * chosen.span) chosen = chosen === first ? second : first;
    if (!chosen) return { ...massing, roof };
    const partyEnds = [chosen.k, chosen.k + 2].filter(e => party.includes(e)).length;
    return {
      ...massing,
      roof: {
        ...roof,
        ridgeAzimuth: wrapAzimuth(chosen.azimuth),
        // A hip may stand only at a free end; with both ends shared the roof is a plain gable.
        form: partyEnds === 2 ? "gable" : roof.form
      }
    };
  });
}
