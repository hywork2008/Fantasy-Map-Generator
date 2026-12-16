/**
 * The stepped castle's tiers (docs/plan/ce-meshless-fort-stepped-castle.md §4–§5, stage P1): the level floors of its
 * wards, their heights against the ground beneath them, the foundations that make up the difference, and their saved
 * form, a `platform` earthwork each (`feature:castle:tier:<n>:<role>`). A leaf module: the castle's generator, the
 * document's check and the audits read it.
 */
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import type { FortReliefClass } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorEarthwork, VectorEarthworkFace } from "@/city-editor/types/vector/relief";
import { CASTLE_FEATURE_ID } from "./castleIds";

export type CastleTierRole = "summit" | "upper-ward" | "lower-ward" | "gate-ward";
/** Which spine branch a tier lies on (§3.2, §4.1): main approach spine, or opposite/flank slopes. */
export type CastleTierBranch = "main" | "flank-1" | "flank-2";
/** How a tier's floor is made (§4.1, §5.2): cut into rock, levelled with shallow cut and fill, or built up on stone. */
export type CastleTierBed = "rock-cut" | "levelled" | "podium";
/** What lies under a tier or a part to meet the ground (§5.1). */
export type CastleFoundationKind = "rock-cut" | "cut" | "podium" | "retaining-wall";

/** One level floor of the stepped castle (§4.1). `n` is 0 at the summit, then main spine, then flank branches. */
export interface CastleTier {
  id: string;
  n: number;
  role: CastleTierRole;
  /** Which branch this tier belongs to (omitted means `"main"`). */
  branch?: CastleTierBranch;
  /** The upper tier's `n` this tier connects to (`undefined` for the summit). */
  parentN?: number;
  /** The floor's outline (the curtain's inner face). */
  outline: Point[];
  /** Absolute level of the floor. */
  levelMeters: number;
  bed: CastleTierBed;
}

/** Most tiers of one castle (§4.1): summit, main spine wards/gate wards and flank wards. */
export const CASTLE_TIER_MAX_COUNT = 9;
export const CASTLE_WARD_TIER_MAX = 4;
export const CASTLE_GATE_WARD_TIER_MAX = 3;
/** Adjacent tiers against a retaining wall (§4.2): under the least step the floors merge; the most is the wall's. */
export const TIER_STEP_METERS = { min: 2.5, max: 12 } as const;
/** Most one walled corridor climbs between tiers apart (§4.2, §7). */
export const TIER_CORRIDOR_RISE_METERS = 40;
/** Steepest a tier's floor falls (§4.2). */
export const TIER_FLOOR_MAX_GRADE = 0.02;
/** Deepest cut under a tier's floor (§5.2): into rock, into the soft ground. */
export const TIER_MAX_CUT_METERS = { rock: 8, soft: 3 } as const;
/** Highest fill under a floor (§5.2): behind a retaining wall, on a tower's or building's podium. */
export const TIER_MAX_FILL_METERS = { "retaining-wall": 10, podium: 14 } as const;
/** Cut or fill no deeper than this leaves a floor `levelled` (the flat castle's `CASTLE_MAX_CUT_METERS`). */
export const TIER_SHALLOW_METERS = 1.2;
/** Most the castle climbs inside it, from its gate ward to its summit (§4.2). */
export const CASTLE_INNER_CLIMB_MAX_METERS: Record<FortReliefClass, number> = { hill: 15, upland: 60, mountain: 120 };
/** Least floor of each tier (§4.2). */
export const TIER_MIN_AREA_M2: Record<CastleTierRole, number> = {
  summit: 250,
  "upper-ward": 200,
  "lower-ward": 200,
  "gate-ward": 150
};
/** Tiers of one castle that come closer than this without touching leave a sliver of natural ground (§5.4). */
export const TIER_GAP_TOLERANCE_METERS = 0.05;
/** Tiers further apart than this stand apart (a corridor joins them), not side by side with a gap between. */
export const TIER_APART_METERS = 1;
/** Overlap of two tiers' floors past this many m² is an error (§5.4). */
const TIER_OVERLAP_M2 = 0.5;

const ROLES: readonly CastleTierRole[] = ["summit", "upper-ward", "lower-ward", "gate-ward"];
export const CASTLE_TIER_ID_PREFIX = `${CASTLE_FEATURE_ID}:tier:`;

export function castleTierId(n: number, role: CastleTierRole): string {
  return `${CASTLE_TIER_ID_PREFIX}${n}:${role}`;
}

/** The order and role a tier's id holds (§5.4), or nothing when `id` is not a tier's. */
export function parseCastleTierId(id: string): { n: number; role: CastleTierRole } | undefined {
  if (!id.startsWith(CASTLE_TIER_ID_PREFIX)) return undefined;
  const [count, role, ...rest] = id.slice(CASTLE_TIER_ID_PREFIX.length).split(":");
  if (rest.length || !/^\d$/.test(count ?? "") || !ROLES.includes(role as CastleTierRole)) return undefined;
  return { n: Number(count), role: role as CastleTierRole };
}

export const isCastleTierId = (id: string) => id.startsWith(CASTLE_TIER_ID_PREFIX);

/**
 * How the floor of a tier stands over the ground (§5.2): the cut is the ground above it, the fill the ground below.
 * Where both are shallow it is `levelled`; else the deeper makes it, the cut where they are even (the floor is dug
 * first, its spoil the fill). A deep cut into soft ground falls back in a slope: it is `levelled`, not cut rock.
 */
export function tierBed(
  levelMeters: number,
  ground: { low: number; high: number },
  on: "rock" | "soft"
): CastleTierBed {
  const cut = ground.high - levelMeters,
    fill = levelMeters - ground.low;
  if (Math.max(cut, fill) <= TIER_SHALLOW_METERS) return "levelled";
  if (fill > cut + 1e-9) return "podium";
  return on === "rock" ? "rock-cut" : "levelled";
}

/**
 * The floor of a tier over ground between `low` and `high` (§5.2): the middle of the two, kept within the deepest cut
 * on `rock` or soft ground and the highest fill behind a retaining wall. Nothing when no level keeps both: the tier is
 * narrowed or split (`splitTierRange`).
 */
export function tierFloor(
  ground: { low: number; high: number },
  on: "rock" | "soft"
): { levelMeters: number; bed: CastleTierBed } | undefined {
  const lowest = ground.high - TIER_MAX_CUT_METERS[on],
    highest = ground.low + TIER_MAX_FILL_METERS["retaining-wall"];
  if (lowest > highest + 1e-9) return undefined;
  const levelMeters = Math.min(highest, Math.max(lowest, (ground.low + ground.high) / 2));
  return { levelMeters, bed: tierBed(levelMeters, ground, on) };
}

/**
 * Ground from `low` to `high` split into the fewest bands of equal height whose floors each hold (§5.2) and step no
 * more than a retaining wall from the next (§4.2), the highest first (as `n` counts). One band when one floor holds.
 */
export function splitTierRange(
  ground: { low: number; high: number },
  on: "rock" | "soft"
): { low: number; high: number; levelMeters: number; bed: CastleTierBed }[] {
  const span = Math.max(0, ground.high - ground.low),
    whole = tierFloor(ground, on);
  if (whole) return [{ ...ground, ...whole }];
  const band = Math.min(TIER_MAX_CUT_METERS[on] + TIER_MAX_FILL_METERS["retaining-wall"], TIER_STEP_METERS.max),
    count = Math.ceil(span / band - 1e-9),
    height = span / count;
  return Array.from({ length: count }, (_, i) => {
    const high = ground.high - i * height,
      low = high - height,
      floor = tierFloor({ low, high }, on)!;
    return { low, high, ...floor };
  });
}

/**
 * How two tiers `stepMeters` apart meet (§4.2, §7): floors too close to step are one, a retaining wall takes up to
 * 12 m, a walled corridor up to 40 m; past that another tier is wanted between them.
 */
export function tierStepKind(stepMeters: number): "merge" | "retaining-wall" | "corridor" | "too-high" {
  const step = Math.abs(stepMeters);
  if (step < TIER_STEP_METERS.min) return "merge";
  if (step <= TIER_STEP_METERS.max) return "retaining-wall";
  return step <= TIER_CORRIDOR_RISE_METERS ? "corridor" : "too-high";
}

/**
 * Height of the stone under a part whose floor stands at `levelMeters` (§5.2, §5.3): from its floor down to the lowest
 * natural ground at its foot. The skirt the 3D view sinks beyond the foot (`skirtMeters`, read past the wall's outer
 * face) is not counted: it is buried, or stands against the rock's own face.
 */
export function foundationHeightMeters(levelMeters: number, groundAtFoot: readonly number[]): number {
  const finite = groundAtFoot.filter(Number.isFinite);
  return finite.length ? Math.max(0, levelMeters - Math.min(...finite)) : 0;
}

/** The face a tier's platform shows (§5.4): rock where it is cut, masonry where it is built up, earth where levelled. */
export function castleTierFace(bed: CastleTierBed): VectorEarthworkFace {
  return bed === "rock-cut" ? "rock" : bed === "podium" ? "masonry" : "earth";
}

const BED_OF_FACE: Record<VectorEarthworkFace, CastleTierBed> = {
  rock: "rock-cut",
  masonry: "podium",
  earth: "levelled"
};

/**
 * A tier as its saved `platform` (§5.4). Its `edge` is `"cliff"` where it meets another tier (no slope runs onto the
 * next floor) and may be `"slope"` only for a tier that meets none.
 */
export function castleTierEarthwork(
  tier: CastleTier,
  edge: { edge: "cliff" } | { edge: "slope"; runMeters: number } = { edge: "cliff" }
): Extract<VectorEarthwork, { kind: "platform" }> {
  return {
    kind: "platform",
    id: castleTierId(tier.n, tier.role),
    ownerId: CASTLE_FEATURE_ID,
    outline: tier.outline.map(p => [p[0], p[1]] as Point),
    levelMeters: tier.levelMeters,
    edge: edge.edge,
    runMeters: edge.edge === "slope" ? edge.runMeters : 0,
    face: castleTierFace(tier.bed)
  };
}

/**
 * `earthworks` with the castle's tiers in place of any it held, appended from the bottom of the spine to the summit
 * (§5.4): `earthworkHeight` reads platforms in order, so each floor wins over the one below it where they meet.
 */
export function withCastleTierEarthworks(
  earthworks: readonly VectorEarthwork[],
  tiers: readonly CastleTier[],
  edgeOf: (tier: CastleTier) => { edge: "cliff" } | { edge: "slope"; runMeters: number } = () => ({ edge: "cliff" })
): VectorEarthwork[] {
  return [
    ...earthworks.filter(w => !isCastleTierId(w.id)),
    ...[...tiers].sort((a, b) => b.n - a.n).map(t => castleTierEarthwork(t, edgeOf(t)))
  ];
}

/** The castle's tiers as its saved platforms hold them (§5.4), the summit first; none for a castle saved flat. */
export function castleTiersFromEarthworks(earthworks: readonly VectorEarthwork[]): CastleTier[] {
  const tiers: CastleTier[] = [];
  for (const w of earthworks) {
    if (w.kind !== "platform") continue;
    const parsed = parseCastleTierId(w.id);
    if (!parsed) continue;
    tiers.push({
      id: w.id,
      ...parsed,
      outline: w.outline.map(p => [p[0], p[1]] as Point),
      levelMeters: w.levelMeters,
      bed: w.face ? BED_OF_FACE[w.face] : "levelled"
    });
  }
  return tiers.sort((a, b) => a.n - b.n);
}

/** Least distance between two rings' outlines. */
function ringDistance(a: readonly Point[], b: readonly Point[]): number {
  let best = Infinity;
  for (const [ring, other] of [
    [a, b],
    [b, a]
  ] as const)
    for (const p of ring)
      for (let i = 0; i < other.length; i++)
        best = Math.min(best, pointSegmentDistance(p, other[i], other[(i + 1) % other.length]));
  return best;
}

/**
 * What is wrong with the castle's saved tiers (§4.1, §5.4), as codes; none when they hold together or there are none.
 * `overlaps(a, b)` says whether two floors overlap by more than `minArea` m² (the region boolean the caller has).
 */
export function castleTierProblems(
  earthworks: readonly VectorEarthwork[],
  overlaps: (a: Point[], b: Point[], minArea: number) => boolean
): string[] {
  const problems: string[] = [];
  const entries = earthworks.flatMap((w, index) => {
    if (!isCastleTierId(w.id)) return [];
    const parsed = parseCastleTierId(w.id);
    if (!parsed || w.kind !== "platform" || w.ownerId !== CASTLE_FEATURE_ID) {
      problems.push("tier-id");
      return [];
    }
    return [{ ...parsed, w, index }];
  });
  if (!entries.length) return problems;
  if (entries.length > CASTLE_TIER_MAX_COUNT) problems.push("tier-count");
  const byN = [...entries].sort((a, b) => a.n - b.n);
  if (byN.some((e, i) => e.n !== i)) problems.push("tier-order");
  // Saved from the bottom of the spine up: the summit last.
  if (entries.some((e, i) => i > 0 && e.n >= entries[i - 1].n)) problems.push("tier-sequence");
  const roles = byN.map(e => e.role),
    rank = (r: CastleTierRole) => ROLES.indexOf(r);
  if (
    roles[0] !== "summit" ||
    roles.filter(r => r === "summit").length !== 1 ||
    roles.some((r, i) => i > 0 && rank(r) < rank(roles[i - 1])) ||
    roles.filter(r => r !== "gate-ward").length > CASTLE_TIER_MAX_COUNT ||
    roles.filter(r => r === "gate-ward").length > CASTLE_GATE_WARD_TIER_MAX
  )
    problems.push("tier-roles");
  for (let i = 0; i < entries.length; i++)
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i].w,
        b = entries[j].w;
      if (a.kind !== "platform" || b.kind !== "platform") continue;
      if (overlaps(a.outline, b.outline, TIER_OVERLAP_M2)) problems.push("tier-overlap");
      else {
        const gap = ringDistance(a.outline, b.outline);
        if (gap > TIER_GAP_TOLERANCE_METERS && gap < TIER_APART_METERS) problems.push("tier-gap");
      }
    }
  return [...new Set(problems)];
}
