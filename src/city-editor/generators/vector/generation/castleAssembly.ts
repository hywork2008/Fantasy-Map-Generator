import type { CastleKitInput, KitBuilding, KitPoint, KitTower } from "../../../../buildings/fortresses/castleKit";
import type { Point } from "../../../types/primitives";
import type { FortressPlan } from "../../castleLayoutBuilder";
import { polygonCentroid } from "../../geom";

/** Curtain heights by style (castle overhaul §7): a bastioned citadel's rampart is as low as its bastions. */
const CURTAIN_HEIGHT: Partial<Record<FortressPlan["style"], number>> = {
  "bastion-citadel": 6,
  "motte-bailey": 4
};
const CURTAIN_HEIGHT_METERS = 10;
const INNER_WALL_RISE_METERS = 3;
const TOWER_HEIGHT: Record<KitTower["kind"], number> = { drum: 14, square: 14, gun: 9, watch: 10 };
const BASTION_HEIGHT_METERS = 6;
const OUTWORK_HEIGHT_METERS = 4;
const GATE_WIDTH_METERS = 4.5;
/** A building's height over its foot (the CE's castle pieces use the same). */
const BUILDING_HEIGHT: Record<string, number> = {
  main_keep: 24,
  small_keep: 16,
  great_hall: 12,
  palace_wing: 11,
  chapel: 14,
  barracks: 8,
  service: 7,
  watari_yagura: 9,
  tamon_yagura: 9
};
const MOTTE_KEEP_HEIGHT_METERS = 12;

export interface CastleAssemblyOptions {
  id: string;
  /** Plan point to the kit's ground plane. */
  toGround: (p: Point) => KitPoint;
  /** The castle's own curtain where it is not the whole ring (a castle on the town wall: its town side alone). */
  curtainLine?: Point[];
  /** The motte's height when the mound is drawn as a solid; absent where the ground is raised for it. */
  motteHeightMeters?: number;
  /** Ground the motte's summit stands above the castle's ground (its keep stands on it). */
  motteSummitMeters?: number;
}

/**
 * The kit's input for a castle plan (castle overhaul C5, §7.2): the plan's curtain, towers, bastions, buildings, gate
 * and outworks as the kit's parts, each sized from the plan.
 */
export function castleAssemblyInput(
  plan: FortressPlan,
  ring: Point[],
  gatePoint: Point,
  options: CastleAssemblyOptions
): CastleKitInput {
  const g = options.toGround,
    // A motte-and-bailey is a timber castle; every later style is a stone one, whatever the town's own wall is built
    // of (a town of 1,000 behind a palisade still has a stone castle with stone towers).
    timber = plan.style === "motte-bailey",
    material = timber ? ("timber" as const) : ("stone" as const),
    curtainHeight = CURTAIN_HEIGHT[plan.style] ?? CURTAIN_HEIGHT_METERS,
    thickness = timber ? 0.5 : (plan.wallWidthMeters ?? 4.2) * 0.7,
    inside = g(polygonCentroid(ring)),
    inner = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon,
    motte = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon,
    motteCentre = motte && polygonCentroid(motte),
    motteRadius =
      motte && motteCentre ? Math.max(...motte.map(p => Math.hypot(p[0] - motteCentre[0], p[1] - motteCentre[1]))) : 0,
    summit = options.motteSummitMeters ?? options.motteHeightMeters ?? 0,
    onMotte = (p: Point) =>
      !!motteCentre && Math.hypot(p[0] - motteCentre[0], p[1] - motteCentre[1]) < motteRadius * 0.6;
  const line = options.curtainLine ?? ring;
  const walls: CastleKitInput["walls"] = [
    {
      line: line.map(g),
      closed: !options.curtainLine,
      thicknessMeters: thickness,
      heightMeters: curtainHeight,
      material
    }
  ];
  if (inner)
    walls.push({
      line: inner.map(g),
      closed: true,
      thicknessMeters: thickness,
      heightMeters: curtainHeight + INNER_WALL_RISE_METERS,
      material
    });
  const towers: KitTower[] = [],
    bastions: CastleKitInput["bastions"] = [];
  for (const t of plan.towers) {
    if (t.kind === "star_bastion" && t.polygon) {
      bastions.push({ outline: t.polygon.map(g), heightMeters: BASTION_HEIGHT_METERS });
      continue;
    }
    const kind: KitTower["kind"] =
      t.kind === "wood_watchtower"
        ? "watch"
        : t.kind === "gun_tower"
          ? "gun"
          : t.kind === "drum_tower"
            ? "drum"
            : "square";
    const up = kind === "watch" && onMotte(t.point) ? summit : 0;
    towers.push({
      kind,
      at: g(t.point),
      radiusMeters: t.radius ?? 3.5,
      heightMeters:
        TOWER_HEIGHT[kind] + (inner && kind === "drum" && inner.some(p => p === t.point) ? INNER_WALL_RISE_METERS : 0),
      ...(up ? { baseMeters: up } : {})
    });
  }
  const buildings: KitBuilding[] = plan.buildings.map(b => {
    const outline = b.polygon.map(g),
      height = BUILDING_HEIGHT[b.kind] ?? 9,
      range = b.id.startsWith("curtain-range-");
    if (b.kind === "main_keep" && plan.style === "motte-bailey")
      return {
        kind: "timber-keep",
        outline,
        heightMeters: MOTTE_KEEP_HEIGHT_METERS,
        roof: "timber-deck",
        ...(onMotte(polygonCentroid(b.polygon)) && summit ? { baseMeters: summit } : {})
      };
    if (b.kind === "main_keep" || b.kind === "small_keep")
      return { kind: "keep", outline, heightMeters: height, roof: "battlements" };
    if (range) {
      // Its roof rises to the curtain behind it: the ring point nearest its middle.
      const c = polygonCentroid(b.polygon),
        nearest = ring.reduce(
          (best, a, i) => {
            const p = nearestOnSegment(c, a, ring[(i + 1) % ring.length]);
            const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
            return d < best.d ? { p, d } : best;
          },
          { p: ring[0], d: Infinity }
        ).p;
      return {
        kind: b.kind === "barracks" ? "barracks" : "service",
        outline,
        heightMeters: height,
        roof: "lean-to",
        highSide: g(nearest)
      };
    }
    return {
      kind:
        b.kind === "great_hall"
          ? "hall"
          : b.kind === "chapel"
            ? "chapel"
            : b.kind === "palace_wing"
              ? "residence"
              : b.kind === "barracks"
                ? "barracks"
                : "service",
      outline,
      heightMeters: height,
      roof: "gable"
    };
  });
  // The gate on the curtain's nearest side.
  const gateIndex = line.reduce(
      (best, a, i) => {
        if (!options.curtainLine || i < line.length - 1) {
          const p = nearestOnSegment(gatePoint, a, line[(i + 1) % line.length]),
            d = Math.hypot(p[0] - gatePoint[0], p[1] - gatePoint[1]);
          if (d < best.d) return { i, d };
        }
        return best;
      },
      { i: 0, d: Infinity }
    ).i,
    ga = g(line[gateIndex]),
    gb = g(line[(gateIndex + 1) % line.length]);
  const gates: CastleKitInput["gates"] = [
    {
      at: g(gatePoint),
      wallAngle: Math.atan2(gb[1] - ga[1], gb[0] - ga[0]),
      widthMeters: GATE_WIDTH_METERS,
      wallHeightMeters: curtainHeight,
      wallThicknessMeters: thickness,
      material
    }
  ];
  const outworks = plan.defensiveGates.flatMap(d =>
    d.polygon && d.kind === "barbican" ? [{ outline: d.polygon.map(g), heightMeters: OUTWORK_HEIGHT_METERS }] : []
  );
  return {
    id: options.id,
    inside,
    walls,
    towers,
    bastions,
    buildings,
    gates,
    outworks,
    ...(motte && motteCentre && options.motteHeightMeters
      ? {
          motte: {
            center: g(motteCentre),
            baseRadiusMeters: motteRadius,
            summitRadiusMeters: motteRadius * 0.52,
            heightMeters: options.motteHeightMeters
          }
        }
      : {})
  };
}

function nearestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    d = dx * dx + dy * dy,
    t = d ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d)) : 0;
  return [a[0] + dx * t, a[1] + dy * t];
}
