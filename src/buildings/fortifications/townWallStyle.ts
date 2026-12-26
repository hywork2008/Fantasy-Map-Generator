import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { type FortificationPartInfo, fortificationPart } from "./fortificationManifest";

/**
 * Town wall styles by historical period (docs/plan/town-wall-period-variants.md §5.1, decisions 3–6 of §9). One
 * town's circuit takes one style; its parts come from the Blender-built manifest. Timber walls take their style from
 * the town's size instead (`timberWallStyle`, docs/plan/timber-town-walls.md).
 */
export type TownWallStyle =
  | "roman"
  | "late-roman"
  | "high-medieval-square"
  | "high-medieval-round"
  | "late-medieval"
  | "artillery"
  | "timber-palisade"
  | "timber-towered";

/**
 * Share of a circuit's masonry volume laid as fired brick: the tile lacing courses of late-Roman town walls. In
 * Gaul the bands mostly ran through the facing only (Le Mans: three courses, two bricks deep, 400,000 bricks in a
 * wall of about 52,000 m3, ~3%; Orléans: bands 45-85 cm into the core, ~5-9%); through-courses (Bavay, London) reach
 * 8-14%. Styles not listed are all stone (docs/plan/castle-valuation-from-materials.md §9.3, Decision 12A).
 */
export const TOWN_WALL_BRICK_VOLUME_SHARE: Readonly<Partial<Record<TownWallStyle, number>>> = {
  "late-roman": 0.04
};

/** Share of high-medieval towns with square towers rather than round ones (decision 4). */
const HIGH_MEDIEVAL_SQUARE_SHARE = 0.6;

/** The Blender-built tower parts of each style, chosen per town; styles without parts keep the procedural towers. */
const STYLE_TOWERS: Partial<Record<TownWallStyle, readonly string[]>> = {
  roman: ["roman.square-tower"],
  "late-roman": ["late-roman.u-tower"],
  "high-medieval-square": ["high-medieval.square-tower"],
  "high-medieval-round": ["high-medieval.round-tower"],
  artillery: ["artillery.roundel"],
  // Decision 6: D-shaped or square flanking towers, one kind per town.
  "late-medieval": ["late-medieval.d-tower", "late-medieval.square-tower"],
  "timber-towered": ["timber-towered.watchtower"]
};

/** The Blender-built gate of each style; styles without one keep the procedural gate. */
const STYLE_GATES: Partial<Record<TownWallStyle, string>> = {
  roman: "roman.gate",
  "late-roman": "late-roman.gate",
  "high-medieval-square": "high-medieval.gate-tower",
  "high-medieval-round": "high-medieval.twin-round-gate",
  "late-medieval": "late-medieval.gatehouse",
  artillery: "artillery.gate",
  "timber-palisade": "timber-palisade.gate",
  "timber-towered": "timber-towered.gate-tower"
};

/** Styles whose curtain CE sweeps along the wall line (townWallCurtain.ts) instead of the Codex modules. */
const STYLE_CURTAINS: ReadonlySet<TownWallStyle> = new Set([
  "roman",
  "late-roman",
  "high-medieval-square",
  "high-medieval-round",
  "late-medieval",
  "artillery"
]);

/** People from which a timber wall has a fighting walk and watchtowers; a smaller place has a plain palisade. */
export const TIMBER_TOWERED_MIN_PEOPLE = 500;

/** FNV-1a of a string to [0, 1): a stable per-town draw. */
function unitHash(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 2 ** 32;
}

/** The style of a town's stone circuit; undefined before the classical period's types apply. */
export function townWallStyle(period: HistoricalPeriod | string | undefined, seed: string): TownWallStyle | undefined {
  switch (period) {
    case "classicalAntiquity":
      return "roman";
    case "lateAntiquity":
    case "earlyMedieval":
      // Decision 3: early-medieval stone walls are the late-Roman circuits kept in use.
      return "late-roman";
    case "highMedieval":
      return unitHash(`${seed}:town-wall-style`) < HIGH_MEDIEVAL_SQUARE_SHARE
        ? "high-medieval-square"
        : "high-medieval-round";
    case "lateMedieval":
      return "late-medieval";
    case undefined:
      return undefined;
    default:
      // Decision 5: the age of exploration and later keep the artillery style where the town is not bastioned.
      return "artillery";
  }
}

/** The style of a town's timber circuit by its people; a town of unknown size keeps its towers. */
export function timberWallStyle(people: number | undefined): TownWallStyle {
  return people !== undefined && people < TIMBER_TOWERED_MIN_PEOPLE ? "timber-palisade" : "timber-towered";
}

export function isTimberWallStyle(style: TownWallStyle | undefined): boolean {
  return style === "timber-palisade" || style === "timber-towered";
}

/** The tower part a town of this style strings along its curtain, if the style has one built. */
export function townWallTowerPart(style: TownWallStyle | undefined, seed: string): FortificationPartInfo | undefined {
  const towers = style ? STYLE_TOWERS[style] : undefined;
  if (!towers?.length) return undefined;
  return fortificationPart(towers[Math.floor(unitHash(`${seed}:town-wall-tower`) * towers.length)]);
}

/** The gate part of a style, if it has one built. */
export function townWallGatePart(style: TownWallStyle | undefined): FortificationPartInfo | undefined {
  const id = style ? STYLE_GATES[style] : undefined;
  return id ? fortificationPart(id) : undefined;
}

/** Whether CE sweeps this style's curtain from its profile. */
export function townWallHasCurtain(style: TownWallStyle | undefined): boolean {
  return style !== undefined && STYLE_CURTAINS.has(style);
}

/** The style a part was built for (part ids are `<style>.<name>`). */
export function townWallPartStyle(partId: string): TownWallStyle | undefined {
  return fortificationPart(partId)?.style as TownWallStyle | undefined;
}

/** Uniform scale that brings a part's wall-walk to the curtain's (`wallHeight` is the curtain body height). */
export function townWallPartScale(wallHeight: number, part: FortificationPartInfo): number {
  const walk = part.sockets.find(socket => socket.kind === "curtain")?.walkHeight ?? wallHeight;
  return Math.max(0.6, Math.min(1.5, wallHeight / walk));
}

type Point = [number, number];

/**
 * Where a part stands in the plan: on `point` of the curtain centre line, its +Z toward `field` (a unit vector away
 * from the town). Its +X is `field` turned a quarter left, so the placement is a rotation, never a mirror: the 2D
 * plan and the instanced 3D draw agree, and instanced draws cannot flip a mirrored winding.
 */
export interface TownWallPartFrame {
  part: string;
  point: Point;
  field: Point;
  scale: number;
}

/** A part-frame point [x, z] in plan metres. */
export function townWallFramePoint(frame: TownWallPartFrame, x: number, z: number): Point {
  const [fx, fy] = frame.field;
  return [frame.point[0] + (-fy * x + fx * z) * frame.scale, frame.point[1] + (fx * x + fy * z) * frame.scale];
}

/** The part's ground plan in plan metres. */
export function townWallPartFootprint(frame: TownWallPartFrame, part: FortificationPartInfo): Point[] {
  return part.footprint.map(([x, z]) => townWallFramePoint(frame, x, z));
}

/** The frame of a part on a curtain station: the field side is the one away from `inside` (a point in the town). */
export function townWallStationFrame(
  part: FortificationPartInfo,
  point: Point,
  tangent: Point,
  inside: Point,
  wallHeight: number
): TownWallPartFrame {
  const length = Math.hypot(tangent[0], tangent[1]) || 1;
  let field: Point = [-tangent[1] / length, tangent[0] / length];
  if (field[0] * (point[0] - inside[0]) + field[1] * (point[1] - inside[1]) < 0) field = [-field[0], -field[1]];
  return { part: part.id, point, field, scale: townWallPartScale(wallHeight, part) };
}
