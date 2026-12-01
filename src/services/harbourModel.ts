/**
 * Harbour read model, stage H1 (docs/plan/fmg-harbour-model.md §4, §8).
 *
 * Derives one `Harbour` per water body a port town faces from the legacy port flags
 * (`burg.port`, `waterAccess.port.*`) and the town's current position. Nothing is written:
 * the flags stay the source of truth until stage H3, and a stored copy would go stale when a
 * town or its flags are edited. Each harbour carries the H2/H3 verdict (valid / invalid and
 * why), measured against the same geometry City Editor draws.
 */
import { type WorldContext, worldContext } from "../context/worldContext";
import { worldRuntime } from "../runtime/worldRuntime";
import type {
  Harbour,
  HarbourFrontage,
  HarbourFrontageKind,
  HarbourInvalidReason,
  HarbourKind,
  HarbourVessel
} from "../types/harbour";
import type { Burg } from "../types/models";
import type { HarbourQuayScope } from "../types/WorldState";
import type { FractalizedShape } from "../utils/coastlineFractal";
import { harbourQuayScope } from "../utils/harbourQuayScope";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { burgCityRadiusMeters, drawnShoreNearBurg, waterfrontIssues } from "./waterfrontSettlement";

type Point = [number, number];
type World = Readonly<WorldContext>;
type Shapes = Map<number, FractalizedShape | null>;

function insideRing(p: readonly number[], ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

const cellPolygon = (world: World, cellId: number): Point[] =>
  (world.pack.cells.v[cellId] ?? []).map(v => world.pack.vertices.p[v] as Point);

/** The pack cell whose polygon holds the point: the hint, its neighbours, then a full scan. */
export function cellAtPoint(world: World, x: number, y: number, hint: number): number | null {
  const { cells } = world.pack;
  for (const id of [hint, ...(cells.c[hint] ?? [])]) if (insideRing([x, y], cellPolygon(world, id))) return id;
  for (let id = 0; id < cells.i.length; id++) if (insideRing([x, y], cellPolygon(world, id))) return id;
  return null;
}

/** The bank point of a placed river site and the unit vector into the river (map units). */
export function riverQuay(burg: Readonly<Burg>, metersPerMapUnit: number): { quay: Point; normal: Point } | null {
  const placement = burg.riverPlacement;
  const f = placement?.footprintMeters;
  if (burg.riverSiteStatus?.status !== "placed" || f?.length !== 4 || placement?.bankDistanceMeters === undefined)
    return null;
  // footprint = centre + along·u + normal·v; the bank lies at v = -(r + gap) (settledRiverSite).
  const side = Math.hypot(f[3][0] - f[0][0], f[3][1] - f[0][1]);
  if (!(side > 0)) return null;
  const away: Point = [(f[3][0] - f[0][0]) / side, (f[3][1] - f[0][1]) / side];
  const d = placement.bankDistanceMeters;
  return {
    quay: [burg.x - (away[0] * d) / metersPerMapUnit, burg.y - (away[1] * d) / metersPerMapUnit],
    normal: [-away[0], -away[1]]
  };
}

export interface DeriveHarboursOptions {
  /** H2 quay area; the map's `harbourQuayScope` option when omitted. */
  quayScope?: HarbourQuayScope;
  /** Shared coast-shape cache (drawnFeatureShape per feature). */
  shapes?: Shapes;
  /** Town radius override (City Editor radius from the burg's current population by default). */
  radiusMeters?: (burg: Burg) => number;
}

const VESSELS: Record<HarbourKind, HarbourVessel[]> = {
  sea: ["sea"],
  // Lake lanes are sea lanes today; whether sea ships may enter lakes is open (§10).
  lake: ["sea"],
  river: ["river"],
  estuary: ["sea", "river"]
};

/** Harbours of every live port town, in burg order. Read-only. */
export function deriveHarbours(world: World, unit: string, options: DeriveHarboursOptions = {}): Harbour[] {
  const { pack } = world;
  const { cells } = pack;
  const metres = mapUnitMeters(world.distanceScale, unit);
  const scope = options.quayScope ?? harbourQuayScope(world.options);
  const shapes = options.shapes ?? new Map();
  const radiusOf =
    options.radiusMeters ?? ((b: Burg) => burgCityRadiusMeters(pack, b, world.populationRate, world.urbanization));
  const harbours: Harbour[] = [];

  for (const burg of pack.burgs) {
    if (!burg?.i || burg.removed || !burg.port) continue;
    const port = burg.waterAccess?.port;
    if (!port || !(port.sea || port.lake || port.river)) continue;
    const radius = radiusOf(burg);
    const issues = waterfrontIssues(world, burg, radius, metres, shapes);
    const shoreIssue = issues.find(i => i.kind === "shore-missing" || i.kind === "shore-distance");
    const riverIssue = issues.find(i => i.kind === "river-unresolved" || i.kind === "bank-distance");
    let shore: ReturnType<typeof drawnShoreNearBurg> | undefined;
    const shoreOf = () => (shore ??= drawnShoreNearBurg(world, burg, metres, Math.max(radius * 6, 2000), shapes));

    const frontage = (kind: HarbourFrontageKind): { frontage: HarbourFrontage; normal: Point | null } => {
      const issue = kind === "river" ? riverIssue : shoreIssue;
      if (issue) {
        return {
          frontage: {
            kind,
            quay: null,
            quayCell: null,
            status: "invalid",
            reason: issue.kind,
            ...("excessMeters" in issue ? { excessMeters: issue.excessMeters } : {})
          },
          normal: null
        };
      }
      let quay: Point | null = null,
        normal: Point | null = null;
      if (kind === "river") {
        const bank = riverQuay(burg, metres);
        if (bank) [quay, normal] = [bank.quay, bank.normal];
      } else {
        const s = shoreOf();
        if (s) {
          quay = s.point;
          const dx = s.point[0] - burg.x,
            dy = s.point[1] - burg.y;
          const length = Math.hypot(dx, dy);
          normal = length ? [dx / length, dy / length] : null;
        }
      }
      if (!quay)
        return { frontage: { kind, quay: null, quayCell: null, status: "invalid", reason: "quay-missing" }, normal };
      const quayCell = cellAtPoint(world, quay[0], quay[1], burg.cell);
      const inScope =
        quayCell === burg.cell ||
        (scope === "cellAndAdjacentWater" &&
          quayCell !== null &&
          cells.h[quayCell] < 20 &&
          (cells.c[burg.cell] ?? []).includes(quayCell));
      return {
        frontage: inScope
          ? { kind, quay, quayCell, status: "valid" }
          : { kind, quay, quayCell, status: "invalid", reason: "quay-outside-scope" },
        normal
      };
    };

    // The water a harbour faces: the haven's feature when it is one of the town's, else the first.
    const haven = cells.haven?.[burg.cell];
    const waterFeatureOf = (ids: readonly number[]) => {
      const havenFeature = haven ? cells.f[haven] : undefined;
      return havenFeature !== undefined && ids.includes(havenFeature) ? havenFeature : (ids[0] ?? null);
    };
    const add = (kind: HarbourKind, kinds: HarbourFrontageKind[]) => {
      const built = kinds.map(frontage);
      const fronts = built.map(b => b.frontage);
      // The quay of an estuary is its sea quay (where sea and river cargo meet); else the only one.
      const lead = built.find(b => b.frontage.quay) ?? built[0];
      const failing = fronts.find(f => f.status === "invalid");
      const water =
        kind === "river"
          ? null
          : kind === "lake"
            ? waterFeatureOf(burg.waterAccess!.lakeFeatureIds)
            : waterFeatureOf(burg.waterAccess!.seaFeatureIds);
      harbours.push({
        i: harbours.length,
        burg: burg.i!,
        kind,
        waterFeature: water,
        ...(kinds.includes("river") && burg.waterAccess!.riverId !== null
          ? { riverId: burg.waterAccess!.riverId }
          : {}),
        cell: burg.cell,
        quay: lead.frontage.quay,
        normal: lead.frontage.quay ? lead.normal : null,
        vessels: [...VESSELS[kind]],
        status: failing ? "invalid" : "valid",
        ...(failing?.reason ? { reason: failing.reason } : {}),
        frontages: fronts,
        source: "port-flags"
      });
    };
    if (port.sea && port.river) add("estuary", ["sea", "river"]);
    else {
      if (port.sea) add("sea", ["sea"]);
      if (port.river) add("river", ["river"]);
    }
    if (port.lake) add("lake", ["lake"]);
  }
  return harbours;
}

const cache = new WeakMap<object, { key: string; harbours: readonly Harbour[] }>();

/**
 * The live world's harbours, recomputed after any committed world change (revision), a
 * distance-unit change or a quay-scope change. Other worlds are derived without caching.
 */
export function getHarbours(world: World, unit: string): readonly Harbour[] {
  if (world.pack !== worldContext.pack) return deriveHarbours(world, unit);
  const key = JSON.stringify([worldRuntime.readTrusted().revision, unit, harbourQuayScope(world.options)]);
  const cached = cache.get(world.pack);
  if (cached?.key === key) return cached.harbours;
  const harbours = Object.freeze(deriveHarbours(world, unit));
  cache.set(world.pack, { key, harbours });
  return harbours;
}

/** The harbours of one town. */
export function burgHarbours(world: World, unit: string, burgId: number): Harbour[] {
  return getHarbours(world, unit).filter(h => h.burg === burgId);
}

export type { Harbour } from "../types/harbour";
export type { HarbourInvalidReason };
