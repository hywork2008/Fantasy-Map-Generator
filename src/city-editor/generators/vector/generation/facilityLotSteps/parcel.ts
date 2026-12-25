import { plotArea } from "@/city-editor/generators/parcelGeometry";
import { boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import { restRectangle } from "@/city-editor/generators/vector/generation/perimeterPlan/lotFit";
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
 * The land the building wastes: what it leaves of the lots under it that no rectangular house can take. A piece no
 * house takes joins the facility's own parcel instead of standing empty beside it (U3).
 */
export function wastedLand(
  { lots, compactV2 }: { lots: FacilityLots; compactV2: boolean },
  { seed, inward }: SeedFrame,
  under: readonly FacilityLot[],
  site: VectorPolygon
): { area: number; leftovers: VectorPolygon[] } {
  let area = 0;
  const leftovers: VectorPolygon[] = [];
  for (const l of under) {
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
  // On compact-v2, strongly prefer placements that stay within the seed's own street row without punching
  // through to opposing-street lots behind it.
  if (compactV2 && under.length > 1) {
    const backRow = under.filter(l => {
      const front = l.i === seed.i ? undefined : lots.frontOf(l.polygon),
        axes = front && frontAxes(front, l.polygon);
      return !!axes && axes.inward[0] * inward[0] + axes.inward[1] * inward[1] < -0.3;
    });
    area += backRow.length * BACK_ROW_AREA_M2;
  }
  return { area, leftovers };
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
