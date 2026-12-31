import { placementFootprint } from "@/buildings/placementModels";
import { polygonArea } from "@/city-editor/generators/geom";
import { civicSizeForPopulation } from "@/city-editor/generators/housing";
import {
  type CivicPlan,
  oppositeSide,
  PLAIN_CIVIC_PLAN,
  sideVector
} from "@/city-editor/generators/vector/generation/civicPlan";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { MODERN_BURIAL_PERIODS } from "@/city-editor/generators/wards";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorFeature } from "@/city-editor/types/vector/environment";
import type { VectorBurialSite, VectorCivicOptions, VectorPolygon } from "@/city-editor/types/vector/generation";
import { type BurialCultureProfile, getBurialCulturePreset } from "@/data/burialCultures";
import type { HistoricalPeriod } from "@/types/historicalPeriod";

export const box = (center: Point, width: number, height: number) => ({
  outer: [
    [center[0] - width / 2, center[1] - height / 2],
    [center[0] + width / 2, center[1] - height / 2],
    [center[0] + width / 2, center[1] + height / 2],
    [center[0] - width / 2, center[1] + height / 2]
  ] as Point[],
  holes: [] as Point[][]
});

export type CivicOptions = VectorCivicOptions;

/** A capital's least church tier sized as for this population (tier 3, `town-church-large`), and its plaza's widening. */
const CAPITAL_CIVIC_POPULATION = 3000;

const CAPITAL_PLAZA_SCALE = 1.35;

/** The capital's palace or government hall (plan §5.2.5): the town hall with its assembly loggia, in a forecourt. */
export const CIVIC_PALACE_MODEL_ID = "medieval-town-hall";

const PALACE_FORECOURT_METERS = 6;

/** The burial culture a town is generated with, as the mesh editor resolves it (settings, then the FMG descriptor),
 * and where it puts the cemetery: with no culture, beside the church, or away from the town in modern periods. */
export function vectorBurial(
  profile: BurialCultureProfile | undefined,
  period: HistoricalPeriod | undefined
): { profile: BurialCultureProfile; site: VectorBurialSite } {
  const zoning =
    profile?.zoning ?? (period && MODERN_BURIAL_PERIODS.has(period) ? "extramural_sanitary" : "intramural_core");
  return {
    profile: profile ? structuredClone(profile) : getBurialCulturePreset("medieval_parish"),
    site:
      zoning === "riverfront_ghat"
        ? "riverbank"
        : ["extramural_highway", "extramural_sanitary", "topographic_hill", "isolated_highland"].includes(zoning)
          ? "extramural"
          : "churchyard"
  };
}

/** The church's precinct, the plaza and the churchyard stand one lane apart, and that lane is laid between them
 * (`connectVectorCivicCentre`): the street blocks round them laid a lane along each, two lanes side by side in the
 * gap. As wide as the town's lanes. The church precinct's box reaches 2 m past the building, hence the offset. */
export const CIVIC_LANE_METERS = 2.4;

const CHURCH_OFFSET_METERS = CIVIC_LANE_METERS + 2;

/** Room across a square for its stocks or cross beside the ways over it. */
const LEAST_SQUARE_WIDTH_METERS = 16;

/** A church behind a row of houses stands this far from the square: a house and its yard deep, and the lane before it. */
export const CHURCH_APART_METERS = 30;

interface CivicSpec {
  id: string;
  kind: VectorFeature["kind"];
  boundary: VectorPolygon;
  center: Point;
  /** A churchyard's axes: along its gate's side, and away from the gate. */
  axes?: [Point, Point];
}

/** Plaza, church and churchyard around the site centre, from the target population and the plan they are laid by. */
export function vectorCivicLayout(population: number, options: CivicOptions, plan: CivicPlan = PLAIN_CIVIC_PLAN) {
  // Sized by the target population: the map window says nothing about how large the town is.
  const civic = civicSizeForPopulation(options.capital ? Math.max(population, CAPITAL_CIVIC_POPULATION) : population),
    side = civic.plazaSideMeters * (options.capital ? CAPITAL_PLAZA_SCALE : 1),
    church = civic.temple,
    graveDepth = church.tier === 1 ? 20 : church.tier === 2 ? 30 : 40,
    yardLength = Math.max(church.length, 20),
    // The square's sides, of the same area whatever its shape; a village's small square cannot be drawn out long.
    longest = Math.max(1, (side / LEAST_SQUARE_WIDTH_METERS) ** 2),
    ratio = Math.min(longest, Math.max(1 / longest, plan.ratio)),
    width = side * Math.sqrt(ratio),
    depth = side / Math.sqrt(ratio),
    toPlaza = sideVector(plan.plaza),
    toChurch = sideVector(plan.church),
    acrossSide = toChurch[0] !== 0,
    /** Half the square, and half a box, along the way to the church; and across it. */
    half = (w: number, d: number): [number, number] => (acrossSide ? [w / 2, d / 2] : [d / 2, w / 2]),
    across: Point = acrossSide ? [0, 1] : [1, 0],
    at = (origin: Point, along: number, over: number): Point => [
      origin[0] + toChurch[0] * along + across[0] * over,
      origin[1] + toChurch[1] * along + across[1] * over
    ],
    turn = (p: Point): Point =>
      plan.angle
        ? [
            p[0] * Math.cos(plan.angle) - p[1] * Math.sin(plan.angle),
            p[0] * Math.sin(plan.angle) + p[1] * Math.cos(plan.angle)
          ]
        : p,
    turned = (region: VectorPolygon): VectorPolygon =>
      plan.angle ? { outer: region.outer.map(turn), holes: [] } : region;
  const plazaReach = (toPlaza[0] ? width : depth) / 2 + 8,
    plaza: Point = [toPlaza[0] * plazaReach, toPlaza[1] * plazaReach],
    [plazaHalf, plazaSpan] = half(width, depth),
    [churchHalf, churchSpan] = half(church.length, church.width),
    gap = CHURCH_OFFSET_METERS + (plan.apart ? CHURCH_APART_METERS : 0),
    // The churchyard lies past the church's end along the square's side, in line with its front.
    slide = plan.flush ? -plan.yard * Math.max(0, plazaSpan - churchSpan - 2) : 0,
    churchAt = at(plaza, plazaHalf + gap + churchHalf, slide);
  const specs: CivicSpec[] = [];
  if (options.plaza) {
    // Its side away from the church a little shorter, where the plan tapers it.
    const far = plazaSpan * (1 - plan.taper),
      outer = plan.taper
        ? [
            at(plaza, plazaHalf, -plazaSpan),
            at(plaza, plazaHalf, plazaSpan),
            at(plaza, -plazaHalf, far),
            at(plaza, -plazaHalf, -far)
          ]
        : box(plaza, width, depth).outer;
    specs.push({
      id: "feature:civic-plaza",
      kind: "market",
      boundary: turned({ outer: polygonArea(outer) < 0 ? outer.reverse() : outer, holes: [] }),
      center: turn(plaza)
    });
  }
  if (options.temple)
    specs.push({
      id: "feature:civic-church",
      kind: "temple",
      boundary: turned(box(churchAt, church.length + 4, church.width + 4)),
      center: turn(churchAt)
    });
  const hall = (options.palace && placementFootprint(CIVIC_PALACE_MODEL_ID, "low")) || undefined,
    // Across the square from the church, or on its remaining side where the crossroads lie there.
    palaceSide = oppositeSide(plan.church) !== oppositeSide(plan.plaza) ? oppositeSide(plan.church) : plan.plaza,
    toPalace = sideVector(palaceSide),
    palace = hall && {
      along: hall.halfX * 2 + 2 * PALACE_FORECOURT_METERS,
      over: hall.halfZ * 2 + 2 * PALACE_FORECOURT_METERS
    },
    palaceReach = palace && (toPalace[0] ? width : depth) / 2 + CHURCH_OFFSET_METERS + palace.along / 2,
    palaceAt: Point | undefined =
      palaceReach === undefined
        ? undefined
        : [plaza[0] + toPalace[0] * palaceReach, plaza[1] + toPalace[1] * palaceReach],
    // The hall faces west where it stands east of the square.
    palaceAngle = plan.angle + Math.atan2(toPalace[1], toPalace[0]);
  if (palace && palaceAt)
    specs.push({
      id: "feature:civic-palace",
      kind: "palace",
      boundary: turned(
        toPalace[0] ? box(palaceAt, palace.along, palace.over) : box(palaceAt, palace.over, palace.along)
      ),
      center: turn(palaceAt)
    });
  // Every town buries its dead, with or without a church (the mesh editor's `placeCemetery`). A churchyard is laid out
  // with the civic centre; a cemetery outside the town or on a bank is sited later.
  if ((options.burial ?? "churchyard") === "churchyard") {
    // Beside the church, its front in line with the church precinct's, so one lane passes both on the plaza side.
    // A town without a church takes the church's place beside the plaza for it.
    const front = plazaHalf + gap - 2 + yardLength / 2,
      center = options.temple
        ? at(plaza, front, slide + plan.yard * (churchSpan + CHURCH_OFFSET_METERS + graveDepth / 2))
        : at(plaza, front, 0),
      [w, d] = acrossSide ? [yardLength, graveDepth] : [graveDepth, yardLength],
      // From the church into the yard; without one, from the square.
      into: Point = options.temple ? [across[0] * plan.yard, across[1] * plan.yard] : toChurch;
    specs.push({
      id: "feature:civic-cemetery",
      kind: "cemetery",
      boundary: turned(box(center, w, d)),
      center: turn(center),
      ...(plan === PLAIN_CIVIC_PLAN ? {} : { axes: [turn([into[1], -into[0]]), turn(into)] as [Point, Point] })
    });
  }
  const cemetery = { lengthMeters: yardLength, depthMeters: graveDepth };
  return {
    church,
    churchCenter: turn(churchAt),
    churchAngle: plan.angle,
    ...(palaceAt ? { palaceCenter: turn(palaceAt), palaceAngle } : {}),
    specs,
    cemetery,
    // The site sizing has always counted the church building on top of its precinct (the building is a reserved
    // placement inside the reserved precinct); it stays counted so the housing land is unchanged.
    areaM2:
      specs.reduce((n, s) => n + regionArea(s.boundary), 0) +
      (options.temple
        ? (placementFootprint(church.modelId, "low")?.halfX ?? church.length / 2) *
          2 *
          (placementFootprint(church.modelId, "low")?.halfZ ?? church.width / 2) *
          2
        : 0) +
      // A riverbank cemetery is sited in the town later, on land the houses would otherwise take.
      (options.burial === "riverbank" ? cemetery.lengthMeters * cemetery.depthMeters : 0),
    /** Farthest civic corner from the site centre. */
    radiusMeters: Math.max(0, ...specs.flatMap(s => s.boundary.outer.map(p => Math.hypot(p[0], p[1]))))
  };
}
