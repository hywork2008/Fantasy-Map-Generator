import type { Point } from "@/city-editor/types/primitives";
import { type BankStyle, SHORE_WIDTH_MAX, type ShoreStation } from "@/city3d/three/shoreMap";
import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";

/**
 * What each stretch of a river's banks is: a natural shore, or a bank that the town holds, or a levee
 * (docs/plan/ce-meshless-river-shores.md §3). Derived when drawn, never saved.
 */
export type BankKind = "shore" | "revetted" | "levee";

export interface BankStation extends ShoreStation {
  kind: BankKind;
}

export interface BankRiver {
  id: string;
  centerline: readonly Point[];
  /** Half the water's width at each centre-line point. */
  halfWidths: readonly number[];
}

export interface BankSite {
  rivers: readonly BankRiver[];
  /** A fort leaves its river as it is. */
  fort: boolean;
  /** The water's level at a point of a river. */
  waterLevelAt: (p: Point) => number;
  groundAt: (p: Point) => number;
  roads: readonly { line: readonly Point[]; half: number }[];
  /** Outlines of houses, facilities and walls. */
  buildings: readonly (readonly Point[])[];
  bridges: readonly { from: Point; to: Point; half: number }[];
  /** Where a bank is something else's: another water, a quay, the land beyond the frame. */
  excluded: (p: Point, riverId: string) => boolean;
}

const STATION_METERS = 3;
/** Riprap at an abutment reaches about this far along the bank (FHWA: twice the depth, or 7.6 m). */
const BRIDGE_REACH_METERS = 8;
const BUILDING_REACH_METERS = 6;
const ROAD_REACH_METERS = 4;
/** A swift river, or the outside of a bend, gnaws at roads further off. */
const GNAWED_ROAD_REACH_METERS = 8;
const SWIFT_GRADIENT = 0.015;
const OUTER_BEND = -0.35;
/** A levee's land lies below the water within these distances of the edge, with the town this near. */
const LEVEE_LAND_METERS = [8, 14] as const;
const LEVEE_TOWN_METERS = 40;
/** A gap in the held bank shorter than this is held too. */
const GAP_METERS = 12;
/** Shares of the river's width: on the outside of the sharpest bend, along a straight, and inside the bend. */
const SHORE_SHARE = { outer: 0.04, straight: 0.16, inner: 0.45 } as const;
const SHORE_METERS = { min: 1.2, max: 12 } as const;
const HELD_METERS = { min: 1, max: 3 } as const;
/** The shore does not climb higher than this over the water. */
const SHORE_CLIMB_METERS = 1.2;
/** Most of a river's half width a bank may take on level ground, and its run for each metre it falls. */
const RUN = { share: 0.3, shore: 1.9, held: 0.45, fall: 1.015 } as const;
const GRADIENT_SPAN_METERS = 60;

export function bankStyle(period: HistoricalPeriod | undefined): BankStyle {
  const at = historicalPeriodIndex(period ?? "lateMedieval");
  if (at <= historicalPeriodIndex("highMedieval")) return "wattle";
  if (at <= historicalPeriodIndex("maritimeEra")) return "pitching";
  return at <= historicalPeriodIndex("industrialChemistryEra") ? "masonry" : "concrete";
}

/** Stone size by the river's fall: gravel up to 1.5%, cobbles to 3%, boulders on steeper beds (Montgomery and Buffington 1997). */
export function grainOf(gradient: number): number {
  const steps = [
    [0, 0.15],
    [0.002, 0.35],
    [0.015, 0.6],
    [0.03, 0.8],
    [0.065, 1]
  ];
  for (let i = 1; i < steps.length; i++)
    if (gradient <= steps[i][0]) {
      const [x0, y0] = steps[i - 1],
        [x1, y1] = steps[i];
      return y0 + ((gradient - x0) / (x1 - x0)) * (y1 - y0);
    }
  return 1;
}

/** `bend`: 1 inside the sharpest bend, -1 outside it. */
export function shoreWidth(riverWidth: number, bend: number): number {
  const { outer, straight, inner } = SHORE_SHARE,
    share = straight + (bend > 0 ? (inner - straight) * bend : (straight - outer) * bend);
  return Math.min(SHORE_METERS.max, Math.max(SHORE_METERS.min, riverWidth * share));
}

/** Nearest distance to a set of lines within `reach`, from points along them. */
function nearness(reach: number) {
  const cells = new Map<string, [number, number, number][]>(),
    SPACING = 1.5;
  return {
    add(line: readonly Point[], half: number, closed: boolean) {
      for (let i = 0; i + (closed ? 0 : 1) < line.length; i++) {
        const a = line[i],
          b = line[(i + 1) % line.length],
          n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SPACING));
        for (let k = 0; k <= n; k++) {
          const x = a[0] + ((b[0] - a[0]) * k) / n,
            y = a[1] + ((b[1] - a[1]) * k) / n,
            key = `${Math.floor(x / reach)},${Math.floor(y / reach)}`,
            list = cells.get(key);
          if (list) list.push([x, y, half]);
          else cells.set(key, [[x, y, half]]);
        }
      }
    },
    /** Infinity when nothing lies within the reach. */
    to([x, y]: Point): number {
      let best = Infinity;
      const cx = Math.floor(x / reach),
        cy = Math.floor(y / reach);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const [px, py, half] of cells.get(`${cx + i},${cy + j}`) ?? [])
            best = Math.min(best, Math.max(0, Math.hypot(px - x, py - y) - half));
      return best <= reach ? best : Infinity;
    }
  };
}

const along = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Turn toward a bank, in radians a metre, from which its stations may cross. */
const SHARP_TURN = 0.04;

/** The centre line at even steps, with its direction, half width, and its turn to the left in radians a metre. */
function stationsOf({ centerline, halfWidths }: BankRiver) {
  const points: { p: Point; half: number; s: number }[] = [];
  let s = 0,
    next = 0;
  for (let i = 0; i + 1 < centerline.length; i++) {
    const a = centerline[i],
      b = centerline[i + 1],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (; length > 1e-9 && next <= s + length; next += STATION_METERS) {
      const t = (next - s) / length;
      points.push({ p: along(a, b, t), half: halfWidths[i] + (halfWidths[i + 1] - halfWidths[i]) * t, s: next });
    }
    s += length;
  }
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))],
    heading = (i: number, span: number) =>
      Math.atan2(at(i + span).p[1] - at(i - span).p[1], at(i + span).p[0] - at(i - span).p[0]);
  return points.map((point, i) => {
    const h = heading(i, 1),
      span = Math.max(2, Math.round((point.half * 1.5) / STATION_METERS)),
      [low, high] = [Math.max(0, i - span), Math.min(points.length - 1, i + span)],
      turn = heading(high, 1) - heading(low, 1),
      wrapped = Math.atan2(Math.sin(turn), Math.cos(turn));
    return {
      ...point,
      left: [-Math.sin(h), Math.cos(h)] as Point,
      curvature: high > low ? wrapped / ((high - low) * STATION_METERS) : 0
    };
  });
}

/** The banks in unbroken stretches. */
export function planRiverBanks(site: BankSite): BankStation[][] {
  const roads = nearness(LEVEE_TOWN_METERS),
    buildings = nearness(LEVEE_TOWN_METERS),
    bridges = nearness(BRIDGE_REACH_METERS * 3),
    runs: BankStation[][] = [];
  for (const { line, half } of site.roads) roads.add(line, half, false);
  for (const ring of site.buildings) buildings.add(ring, 0, true);
  for (const { from, to, half } of site.bridges) bridges.add([from, to], half, false);
  for (const river of site.rivers) {
    const centre = stationsOf(river);
    if (centre.length < 2) continue;
    const levels = centre.map(({ p }) => site.waterLevelAt(p)),
      reach = Math.round(GRADIENT_SPAN_METERS / STATION_METERS),
      gradient = levels.map((_, i) => {
        const [low, high] = [Math.max(0, i - reach), Math.min(levels.length - 1, i + reach)];
        return Math.abs(levels[high] - levels[low]) / Math.max(1, (high - low) * STATION_METERS);
      });
    for (const side of [1, -1]) {
      let run: BankStation[] = [];
      const close = () => {
        if (run.length > 2) runs.push(settle(run));
        run = [];
      };
      centre.forEach(({ p, half, left, curvature }, i) => {
        const out: Point = [left[0] * side, left[1] * side],
          at = (d: number): Point => [p[0] + out[0] * (half + d), p[1] + out[1] * (half + d)],
          point = at(0);
        // Within a sharp turn the banks of the two reaches cross: what lies in the other's water is left out.
        if (curvature * side > SHARP_TURN) {
          const near = Math.ceil((half * 2) / STATION_METERS);
          for (let k = Math.max(0, i - near); k <= Math.min(centre.length - 1, i + near); k++)
            if (Math.hypot(centre[k].p[0] - point[0], centre[k].p[1] - point[1]) < half - 0.2) return;
        }
        if (site.excluded(at(0.6), river.id)) {
          close();
          return;
        }
        const bend = Math.max(-1, Math.min(1, curvature * side * half * 2 * 2.5)),
          road = roads.to(point),
          building = buildings.to(point),
          level = levels[i],
          gnawed = gradient[i] >= SWIFT_GRADIENT || bend <= OUTER_BEND;
        let kind: BankKind = "shore";
        if (!site.fort) {
          if (
            bridges.to(point) <= BRIDGE_REACH_METERS ||
            building <= BUILDING_REACH_METERS ||
            road <= (gnawed ? GNAWED_ROAD_REACH_METERS : ROAD_REACH_METERS)
          )
            kind = "revetted";
          else if (Math.min(road, building) < Infinity && LEVEE_LAND_METERS.every(d => site.groundAt(at(d)) < level))
            kind = "levee";
        }
        const room = Math.max(0.6, Math.min(road, building) - 0.3);
        let width =
          kind === "shore"
            ? shoreWidth(half * 2, bend)
            : Math.min(HELD_METERS.max, Math.max(HELD_METERS.min, room === Infinity ? HELD_METERS.min * 2 : room));
        width = Math.min(width, room, SHORE_WIDTH_MAX);
        for (let d = 1; d < width; d++)
          if (site.groundAt(at(d)) > level + SHORE_CLIMB_METERS) {
            width = Math.max(SHORE_METERS.min, d);
            break;
          }
        run.push({
          kind,
          point,
          out,
          width,
          grain: grainOf(gradient[i]),
          armour: kind === "shore" ? 0 : 1,
          run: Math.min(half * RUN.share, RUN.fall * (kind === "shore" ? RUN.shore : RUN.held)),
          level
        });
      });
      close();
    }
  }
  return runs;
}

/** Holds the short gaps in a held bank, and eases one kind of bank into the next. */
function settle(run: BankStation[]): BankStation[] {
  const gap = Math.ceil(GAP_METERS / STATION_METERS);
  let last = -Infinity;
  run.forEach((station, i) => {
    if (station.kind === "shore") return;
    if (i - last > 1 && i - last <= gap)
      for (let k = last + 1; k < i; k++) {
        const { kind, run: reach } = run[last];
        run[k] = { ...run[k], kind, run: reach, armour: 1, width: Math.min(run[k].width, HELD_METERS.max) };
      }
    last = i;
  });
  const eased = (get: (s: BankStation) => number, i: number) => {
    let sum = 0,
      n = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(run.length - 1, i + 2); k++) {
      sum += get(run[k]);
      n++;
    }
    return sum / n;
  };
  return run.map((station, i) => ({
    ...station,
    // Never wider than the room there is.
    width: Math.min(
      station.width,
      eased(s => s.width, i)
    ),
    run: eased(s => s.run, i),
    grain: eased(s => s.grain, i),
    armour: eased(s => s.armour, i)
  }));
}
