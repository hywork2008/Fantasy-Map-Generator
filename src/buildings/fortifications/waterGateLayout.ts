import { type FortificationPartInfo, fortificationPart } from "./fortificationManifest";
import { isTimberWallStyle, type TownWallStyle, townWallPartScale } from "./townWallStyle";

/**
 * Where the Blender-built parts of a water gate stand (docs/plan/ce-meshless-water-gates.md): towers on both banks and,
 * between them, arched bays with their grates and windlasses, or over deep water a boom. Used by the 3D view and, for
 * the outlines, by the 2D plan.
 */

interface StyleParts {
  /** Bay parts, each spanning one width. */
  bays: readonly string[];
  /** A plain palisade has no towers. */
  tower?: string;
}

const arches = (prefix: string) => [`${prefix}.water-arch-narrow`, `${prefix}.water-arch-wide`];
const TIMBER_BAYS = ["timber.water-bay"];
const STYLE_WATER_GATES: Record<TownWallStyle, StyleParts> = {
  roman: { bays: arches("roman"), tower: "roman.water-tower" },
  "late-roman": { bays: arches("late-roman"), tower: "late-roman.water-tower" },
  "high-medieval-square": { bays: arches("high-medieval"), tower: "high-medieval.water-tower-square" },
  "high-medieval-round": { bays: arches("high-medieval"), tower: "high-medieval.water-tower-round" },
  "late-medieval": { bays: arches("late-medieval"), tower: "late-medieval.water-tower" },
  artillery: { bays: arches("artillery"), tower: "artillery.water-tower" },
  "timber-palisade": { bays: TIMBER_BAYS },
  "timber-towered": { bays: TIMBER_BAYS, tower: "timber-towered.watchtower" }
};

/** Thickness of the wall the stone bays are built for, and the level over the water their masonry ends at. */
const BAY_DEPTH_METERS = 4.5;
const BAY_TOP_METERS = 5.9;
/** Curtain left over the bays at the least, where the walk beside them is low. */
const LEAST_CURTAIN_METERS = 0.6;
/** A timber bay's deck over the water, and how far its height may be stretched to meet the walk. */
const TIMBER_DECK_METERS = 5.5;
const TIMBER_STRETCH = [0.9, 1.5] as const;
/** The grate's groove, field side of the wall's centre line, and its points over the water. */
const GRATE_FIELD_METERS = 0.9;
const GRATE_DOWN_METERS = -1.15;
/** Drawn up, it clears a river cargo vessel's 4 m. */
const GRATE_UP_METERS = 4.1;
/** A timber bay is lower: so is its grate. */
const TIMBER_GRATE_SCALE = 0.9;
const TIMBER_GRATE_UP_METERS = 4;
/** A windlass shed's width between two piers, with room to pass. */
const WINCH_SPAN_METERS = 5;
const BOOM_PITCH_METERS = 5;

export interface WaterGateSite {
  style: TownWallStyle;
  /** Clear width between the bank towers, along the wall. */
  openingMeters: number;
  wallWidthMeters: number;
  /** Height of the curtain body. */
  wallHeightMeters: number;
  /** Level of the river's surface. */
  waterMeters: number;
  /** Levels of the wall-walk at the two banks: at the negative and the positive end of `along`. */
  walkMeters: readonly [number, number];
  works: { kind: "arch" | "chain"; raised: boolean };
  /** The widest span between two piers. */
  maxSpanMeters: number;
}

export interface WaterGatePlacement {
  part: string;
  role: "bay" | "grate" | "winch" | "boom" | "tower";
  /** Metres from the crossing: along the wall (the field side turned a quarter left) and toward the field. */
  along: number;
  field: number;
  /** Level of the part's origin. */
  base: number;
  scale: [along: number, up: number, field: number];
}

export interface WaterGateLayout {
  placements: WaterGatePlacement[];
  /** The curtain the city editor sweeps over stone bays, from their top to the walk. */
  curtain?: { base: number; top: number };
}

const halfWidth = (part: FortificationPartInfo) => Math.max(...part.footprint.map(p => Math.abs(p[0])));
const bayWidth = (part: FortificationPartInfo) => 2 * halfWidth(part);

export function waterGateLayout(site: WaterGateSite): WaterGateLayout | undefined {
  const { bays, tower: towerId } = STYLE_WATER_GATES[site.style],
    timber = isTimberWallStyle(site.style),
    half = site.openingMeters / 2,
    water = site.waterMeters,
    placements: WaterGatePlacement[] = [];
  const tower = towerId ? fortificationPart(towerId) : undefined;
  if (tower) {
    const scale = townWallPartScale(site.wallHeightMeters, tower),
      socket = tower.sockets.find(s => s.kind === "curtain")!,
      walk = socket.kind === "curtain" ? socket.walkHeight : 0;
    for (const [i, sign] of [-1, 1].entries())
      placements.push({
        part: tower.id,
        role: "tower",
        along: sign * (half + Math.abs(socket.position[0]) * scale),
        field: 0,
        base: site.walkMeters[i] - walk * scale,
        scale: [scale, scale, scale]
      });
  }
  if (site.works.kind === "chain") {
    const count = Math.max(1, Math.round(site.openingMeters / BOOM_PITCH_METERS)),
      pitch = site.openingMeters / count;
    for (let i = 0; i < count; i++)
      placements.push({
        part: "water-gate.boom",
        role: "boom",
        along: -half + pitch * (i + 0.5),
        field: 0,
        base: water,
        scale: [pitch / BOOM_PITCH_METERS, 1, 1]
      });
    return { placements };
  }
  const count = Math.max(1, Math.ceil(site.openingMeters / site.maxSpanMeters - 1e-9)),
    span = site.openingMeters / count,
    candidates = bays.flatMap(id => fortificationPart(id) ?? []);
  if (!candidates.length) return undefined;
  const bay = candidates.reduce((best, part) =>
      Math.abs(Math.log(span / bayWidth(part))) < Math.abs(Math.log(span / bayWidth(best))) ? part : best
    ),
    along = span / bayWidth(bay),
    walk = Math.max(Math.min(...site.walkMeters), water + BAY_TOP_METERS + LEAST_CURTAIN_METERS),
    deep = timber ? 1 : site.wallWidthMeters / BAY_DEPTH_METERS,
    up = timber
      ? Math.min(
          TIMBER_STRETCH[1],
          Math.max(TIMBER_STRETCH[0], (Math.min(...site.walkMeters) - water) / TIMBER_DECK_METERS)
        )
      : 1,
    deck = timber ? water + TIMBER_DECK_METERS * up : walk,
    // The timber bay's opening is a little over the wide arch's: its grate runs between the piles.
    grate = bay.id.endsWith("-narrow") ? "water-gate.grate-narrow" : "water-gate.grate-wide",
    grateInfo = fortificationPart(grate),
    passage = bay.sockets.find(s => s.kind === "passage"),
    grateAlong =
      timber && grateInfo && passage?.kind === "passage"
        ? (passage.passageWidth * along) / (2 * halfWidth(grateInfo))
        : along,
    grateUp = timber ? TIMBER_GRATE_SCALE * up : 1,
    grateRaised = timber ? TIMBER_GRATE_UP_METERS * up : GRATE_UP_METERS;
  for (let i = 0; i < count; i++) {
    const at = -half + span * (i + 0.5);
    placements.push(
      { part: bay.id, role: "bay", along: at, field: 0, base: water, scale: [along, up, deep] },
      {
        part: grate,
        role: "grate",
        along: at,
        field: timber ? 0 : GRATE_FIELD_METERS * deep,
        base: water + (site.works.raised ? grateRaised : GRATE_DOWN_METERS),
        scale: [grateAlong, grateUp, 1]
      },
      {
        part: "water-gate.winch",
        role: "winch",
        along: at,
        // Its ropes hang over the grate; a timber bay's walk lies further into the town.
        field: timber ? -GRATE_FIELD_METERS : 0,
        base: deck,
        scale: [Math.min(1, span / WINCH_SPAN_METERS), 1, 1]
      }
    );
  }
  return timber ? { placements } : { placements, curtain: { base: water + BAY_TOP_METERS, top: walk } };
}

type Point = [number, number];

/** A placement's ground plan in plan metres, at a crossing whose field side is `field` (a unit vector). */
export function waterGateFootprint(placement: WaterGatePlacement, point: Point, field: Point): Point[] {
  const [fx, fy] = field,
    [sx, , sz] = placement.scale;
  return (fortificationPart(placement.part)?.footprint ?? []).map(([x, z]) => {
    const a = placement.along + x * sx,
      f = placement.field + z * sz;
    return [point[0] - fy * a + fx * f, point[1] + fx * a + fy * f];
  });
}
