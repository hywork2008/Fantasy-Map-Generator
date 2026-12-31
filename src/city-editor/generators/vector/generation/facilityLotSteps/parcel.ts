import { pointInPolygon } from "@/city-editor/generators/geom";
import { plotArea } from "@/city-editor/generators/parcelGeometry";
import { boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import {
  FACILITY_CUT_KEEP,
  FACILITY_CUT_MIN_M2,
  restRectangle
} from "@/city-editor/generators/vector/generation/perimeterPlan/lotFit";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsExceed,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { FacilityLot, FacilityLots } from "./lots";
import { frontAxes, type SeedFrame } from "./seedFrame";
import type { SiteTests } from "./siteTests";

/** Largest leftover of a lot a compact-v2 facility joins to its parcel, as a share of the lot. */
const COMPACT_LEFTOVER_SHARE = 0.35;
/** Counted against a compact-v2 facility for each lot of an opposing street it reaches through to. */
const BACK_ROW_AREA_M2 = 250;
/**
 * The most a lot can take from the waste again. The house left of it may be larger than the rest it stands on, which
 * gives up vertices within 10 cm of their neighbours' line (`restRectangle`): each adds at most a triangle that high.
 */
const mostRegained = ({ polygon, box }: FacilityLot, site: VectorPolygon) =>
  0.05 * Math.hypot(box.maxX - box.minX, box.maxY - box.minY) * (polygon.length + site.outer.length) + 0.01;

/**
 * The land the building wastes: what it leaves of the lots under it that no rectangular house can take. A piece no
 * house takes joins the facility's own parcel instead of standing empty beside it (U3).
 */
export function wastedLand(
  { lots, compactV2 }: { lots: FacilityLots; compactV2: boolean },
  { seed, inward }: SeedFrame,
  under: readonly FacilityLot[],
  /** The area each of them shares with the site. */
  shared: ReadonlyMap<FacilityLot, number>,
  site: VectorPolygon,
  /** Undefined is returned as soon as the waste surely comes to this much. */
  limit = Infinity
): { area: number; leftovers: VectorPolygon[] } | undefined {
  // On compact-v2, strongly prefer placements that stay within the seed's own street row without punching
  // through to opposing-street lots behind it.
  let backRowArea = 0;
  if (compactV2 && under.length > 1) {
    const backRow = under.filter(l => {
      const front = l.i === seed.i ? undefined : lots.frontOf(l),
        axes = front && frontAxes(front, l.polygon);
      return !!axes && axes.inward[0] * inward[0] + axes.inward[1] * inward[1] < -0.3;
    });
    backRowArea = backRow.length * BACK_ROW_AREA_M2;
  }
  // Most slides that cannot win waste too much by their areas alone.
  if (under.reduce((n, l) => n + leastWaste(l, shared.get(l)!, site), backRowArea) >= limit) return undefined;
  let area = 0,
    regained = under.reduce((n, l) => n + mostRegained(l, site), 0);
  const leftovers: VectorPolygon[] = [];
  for (const l of under) {
    if (area + backRowArea - regained >= limit) return undefined;
    regained -= mostRegained(l, site);
    // A lot wholly under the site, which is convex, leaves nothing.
    if (l.polygon.every(p => pointInPolygon(p, site.outer))) continue;
    const rest = regionBoolean([{ outer: l.polygon, holes: [] }], [site], "difference").filter(
      r => regionArea(r) > 0.05
    );
    const whole = Math.abs(plotArea(l.polygon)),
      house = rest.length === 1 && !rest[0].holes.length ? restRectangle(rest[0].outer, whole) : undefined;
    if (house) area += regionArea(rest[0]) - Math.abs(plotArea(house));
    else {
      area += rest.reduce((n, r) => n + regionArea(r), 0);
      leftovers.push(...(compactV2 ? rest.filter(r => regionArea(r) <= whole * COMPACT_LEFTOVER_SHARE) : rest));
    }
  }
  return { area: area + backRowArea, leftovers };
}

/** The least a lot can waste: all the site leaves of it, where that is too little for a house (`restRectangle`). */
function leastWaste(l: FacilityLot, shared: number, site: VectorPolygon): number {
  const regained = mostRegained(l, site);
  if (!l.convex) return -regained;
  const whole = Math.abs(plotArea(l.polygon)),
    rest = whole - shared;
  // Pieces of no more than 0.05 m² are not counted, at most one for each corner of the two.
  return rest + regained < Math.max(FACILITY_CUT_MIN_M2, whole * FACILITY_CUT_KEEP)
    ? Math.max(0, rest - 0.05 * (l.polygon.length + site.outer.length) - 0.01)
    : -regained;
}

/** The outline joined with the leftovers of its lots, or undefined when the outline must stand alone. */
export function joinedParcel(
  tests: SiteTests,
  outline: VectorPolygon,
  leftovers: readonly VectorPolygon[],
  footprint: VectorPolygon[],
  door: Point
): VectorPolygon | undefined {
  try {
    // On a lattice of hundredths of a micrometre: the leftovers share the outline's edges to within rounding,
    // and the clipping kernel can sweep such near-coincident edges without end (seed sw6, a gently meandering
    // river; docs/plan/ce-outskirts-workshop-sizes.md §8.21).
    const rounded = (ring: Point[]) =>
        ring.map(q => [Math.round(q[0] * 1e8) / 1e8, Math.round(q[1] * 1e8) / 1e8] as Point),
      lattice = (p: VectorPolygon): VectorPolygon => ({ outer: rounded(p.outer), holes: p.holes.map(rounded) }),
      parcel = regionBoolean([outline, ...leftovers].map(lattice), [], "union");
    const fits =
      parcel.length === 1 &&
      !parcel[0].holes.length &&
      simpleContour(parcel[0].outer, true) &&
      !tests.occupied.search(boxOf(parcel[0].outer)).some(o => regionsOverlap(parcel, [o.polygon], 1e-5)) &&
      !tests.onProtectedLand(parcel[0]) &&
      // The leftovers of the lots reach no street or lane either.
      !tests.crossesLine(parcel[0]) &&
      // The building footprint must remain wholly inside the merged parcel, in every lot fabric: the
      // lattice the lots are joined on can draw the parcel's edge a hair inside a footprint that stood on
      // the outline alone, which validation then refuses (docs/analytics/ce-meshless-fmg-20261205.md).
      !regionsExceed(footprint, parcel, 1e-5) &&
      // A leftover can fold the parcel's edge back along itself, which validation reads as land outside it.
      !regionsExceed(parcel, parcel, 1e-5) &&
      // The door keeps standing on the parcel as validation tests it.
      containsRegion(parcel, door);
    return fits ? parcel[0] : undefined;
  } catch {
    return undefined;
  }
}
