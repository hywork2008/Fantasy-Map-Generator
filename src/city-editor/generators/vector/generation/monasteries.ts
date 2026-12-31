import { MONASTERY_NAMES, monasteryCountFor, monasteryKindsFor } from "@/city-editor/generators/aerialLandmarks";
import { facilityMonasteryKinds, requestedFacilityCounts } from "@/city-editor/generators/facilitySettings";
import {
  bufferPolygon,
  convexHull,
  nearestOnPolyline,
  pointInPolygon,
  polygonArea,
  polygonCentroid
} from "@/city-editor/generators/geom";
import { fitMonastery, type Monastery, type MonasteryKind } from "@/city-editor/generators/monasteryLayout";
import { makeRng } from "@/city-editor/generators/prng";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsExceed,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorMonasteries } from "@/city-editor/generators/vector/monastery";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { vectorTownFaith } from "./housingCulture";
import { joinedLand } from "./joinedLand";

/** The mesh editor's precinct rules (`aerialLandmarks.ts`): a block pulled back from its streets and big enough. */
const STREET_VERGE = 1.8;
const MIN_BLOCK_AREA = 3600;
/** A walled town's abbey stands outside the walls (P9i-1). Where the site has no land block there, it takes a piece
 * beside an approach road, this long along the road and this deep, every `ROADSIDE_STEP_METERS`; the site grows to
 * take it, as it takes the guild yards and inns. The mesh editor's outskirts cells are about this size. */
const ROADSIDE_PIECES: [number, number][] = [
  [124, 92],
  [100, 78]
];
const ROADSIDE_STEP_METERS = 20;
/** A meshless town's land blocks are few and large, often bent round their streets, where the mesh editor's are its
 * cells. Where no whole block takes a house, it takes a piece of one along a street, this long and deep (the roadside
 * pieces and a smaller one), its rest left to the houses (docs/analytics/ce-meshless-fmg-20261205.md E). */
const BLOCK_PIECES: [number, number][] = [...ROADSIDE_PIECES, [84, 64]];
/** The mesh editor's glacis clearance for works outside the walls (`clearsGlacis`). */
const GLACIS_CLEARANCE = 10;
/** Half the width of the ground joining a precinct laid beyond the site to its road, about the gatehouse's. */
const APRON_HALF_METERS = 4;

/** The checks a land block passes, in order, for a house's precinct: where it stands from the town and the walls,
 * apart from the other houses, a friary's walk from a gate, the precinct fitting the block, then clear of the water,
 * the streets, the reserved works, the other precincts, the glacis, and within the site. */
const MONASTERY_CHECKS = [
  "place",
  "spacing",
  "gate",
  "fit",
  "water",
  "road",
  "reserved",
  "overlap",
  "glacis",
  "site"
] as const;

const ring = (outer: Point[]): VectorPolygon => ({ outer, holes: [] });
const hits = (polygon: Point[], regions: VectorPolygon[], grow = 0) =>
  regionsOverlap(
    [
      ring(
        grow
          ? bufferPolygon(
              polygon,
              polygon.map(() => -grow)
            )
          : polygon
      )
    ],
    regions,
    1e-3
  );

/**
 * Religious houses by the mesh editor's rules (P6c): the faith and period found abbeys, friaries or Orthodox
 * monasteries, as many as the town's size calls for; each takes the best land block for `fitMonastery`'s precinct
 * (church on the nearest street, cloister or courtyard behind it). A friary stands inside the walls some 150 m from a
 * gate, a walled town's abbey outside them; precincts stay 140 m apart. A walled town's abbey may take a piece of land
 * beside an approach road beyond the walls, and the site grows to take its precinct (P9i-1).
 */
export function raiseVectorMonasteries(
  doc: VectorCityDocument,
  blocks: VectorBlock[],
  /** A monastery settlement's own house (docs/plan/ce-meshless-burg-group-generation.md §5.2.2): these houses
   * whatever the town's size, faith and period call for, each kept `margin` metres of ground round its buildings for
   * its outer court. */
  options: { kinds?: MonasteryKind[]; margin?: number } = {}
): { document: VectorCityDocument; wanted: number; reason?: string } {
  const site = doc.site!,
    period = doc.context.historicalPeriod,
    walls = Object.values(doc.paths).filter(p => p.role === "wall"),
    // The town's own wall: a castle's curtain is not the town's (castle overhaul C2), nor does it make the town walled.
    outerWall = townWallPaths(doc).find(w => pathIsClosed(w) && !w.id.includes("inner")),
    walled = !!outerWall,
    // The counts set in the city settings replace the automatic ones kind by kind (P9i-2).
    kinds =
      options.kinds ??
      facilityMonasteryKinds(
        monasteryKindsFor(
          vectorTownFaith(site.descriptor, doc.context.requestedSettings?.plotFabric),
          period,
          walled
        ).slice(0, monasteryCountFor(getUrbanDwellings(doc.context.targetPopulation ?? 0), period)),
        requestedFacilityCounts(doc.context.requestedSettings)
      );
  if (!kinds.length) return { document: doc, wanted: 0 };
  const town = outerWall
      ? samplePath(outerWall).map(s => s.point)
      : site.domain.reduce((a, b) => (regionArea(b) > regionArea(a) ? b : a)).outer,
    townDistance = (p: Point) =>
      Math.min(...town.map((a, i) => pointSegmentDistance(p, a, town[(i + 1) % town.length]))),
    gates = Object.values(doc.connections.gates)
      .map(g => doc.connections.nodes[g.nodeId]?.position)
      .filter(Boolean),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    roadLines = roads.map(r => ({
      line: samplePath(r).map(s => s.point),
      half: Math.max(r.width.leftMeters, r.width.rightMeters)
    })),
    nearestRoad = (p: Point) =>
      Math.min(
        ...roadLines.flatMap(({ line, half }) =>
          line.slice(1).map((b, i) => pointSegmentDistance(p, line[i], b) - half)
        )
      ),
    water = allVectorWater(doc),
    blocked: VectorPolygon[] = [
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...walls.map(pathSurface)
    ],
    roadSurfaces = roads.map(pathSurface),
    rng = makeRng(`${doc.recipe.seed}:monastery`);
  // Land blocks a precinct can fill, pulled back from their streets.
  const candidates = blocks.flatMap(b => {
    if (b.holes.length || Math.abs(polygonArea(b.outer)) < MIN_BLOCK_AREA * 1.2) return [];
    if (Math.abs(polygonArea(b.outer)) < 0.82 * Math.abs(polygonArea(convexHull(b.outer)))) return [];
    const pulled = bufferPolygon(
      b.outer,
      b.outer.map(() => STREET_VERGE)
    );
    if (pulled.length < 3 || Math.abs(polygonArea(pulled)) < MIN_BLOCK_AREA) return [];
    return [{ id: b.id, ring: pulled, centre: polygonCentroid(pulled), roadside: false }];
  });
  // Pieces beside the approach roads beyond the walls (or the settlement), within 280 m of it.
  const half = doc.frame.extentMeters / 2,
    wallSurfaces = walls.map(pathSurface),
    roadsidePieces = (beyond: (p: Point) => boolean): typeof candidates => {
      const found: typeof candidates = [];
      for (const road of roads) {
        const line = samplePath(road).map(s => s.point),
          roadHalf = Math.max(road.width.leftMeters, road.width.rightMeters);
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1],
            b = line[i],
            span = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (span < 1e-6) continue;
          const u: Point = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
          for (let t = 0; t < span; t += ROADSIDE_STEP_METERS) {
            const p: Point = [a[0] + u[0] * t, a[1] + u[1] * t];
            if (!beyond(p) || townDistance(p) > 280) continue;
            for (const [length, depth] of ROADSIDE_PIECES)
              for (const side of [1, -1]) {
                const v: Point = [-u[1] * side, u[0] * side],
                  near = roadHalf + STREET_VERGE + 0.5,
                  corner = (du: number, dv: number): Point => [
                    p[0] + u[0] * du + v[0] * dv,
                    p[1] + u[1] * du + v[1] * dv
                  ],
                  square = [
                    corner(-length / 2, near),
                    corner(length / 2, near),
                    corner(length / 2, near + depth),
                    corner(-length / 2, near + depth)
                  ],
                  outer = polygonArea(square) < 0 ? square.reverse() : square;
                if (outer.some(q => Math.abs(q[0]) > half - 10 || Math.abs(q[1]) > half - 10)) continue;
                found.push({
                  id: `roadside:${road.id}:${i}:${t}:${length}:${side}`,
                  ring: outer,
                  centre: polygonCentroid(outer),
                  roadside: true
                });
              }
          }
        }
      }
      return found;
    };
  // The abbey of a walled town stands beyond its walls (P9i-1).
  if (outerWall && kinds.includes("abbey")) candidates.push(...roadsidePieces(p => !pointInPolygon(p, town)));
  // An unwalled settlement's abbey or Orthodox monastery that finds no land in it stands beside it on an approach road,
  // and the site grows to take it, as an abbey village grew at its gate (the user's decision 2026-12-05, plan A;
  // docs/analytics/ce-meshless-fmg-20261205.md E). Laid out only then, so a settlement that had its house keeps it.
  let besides: typeof candidates | undefined;
  const besideSettlement = (): typeof candidates => (besides ??= roadsidePieces(p => !containsRegion(site.domain, p)));
  // Pieces of the land blocks along their streets, laid out only when a house finds no whole block.
  let pieces: typeof candidates | undefined;
  const blockPieces = (): typeof candidates =>
    (pieces ??= blocks.flatMap(b => {
      if (Math.abs(polygonArea(b.outer)) < MIN_BLOCK_AREA * 1.2) return [];
      const pulled = bufferPolygon(
        b.outer,
        b.outer.map(() => STREET_VERGE)
      );
      if (pulled.length < 3) return [];
      // `polygonArea` is positive for a ring turning left on the page (y down): the inside is on its right there.
      const inward = polygonArea(pulled) > 0 ? -1 : 1,
        within: VectorPolygon[] = [{ outer: pulled, holes: b.holes }];
      // The block's outline by length: a street front bends, so a piece fronts the chord between two points on it
      // a piece's length apart, every `ROADSIDE_STEP_METERS` round it.
      const lengths = [0];
      for (let k = 1; k <= pulled.length; k++) {
        const a = pulled[k - 1],
          c = pulled[k % pulled.length];
        lengths.push(lengths[k - 1] + Math.hypot(c[0] - a[0], c[1] - a[1]));
      }
      const perimeter = lengths.at(-1)!,
        at = (d: number): Point => {
          const m = ((d % perimeter) + perimeter) % perimeter;
          let k = 1;
          while (k < lengths.length - 1 && lengths[k] < m) k++;
          const a = pulled[k - 1],
            c = pulled[k % pulled.length],
            t = (m - lengths[k - 1]) / (lengths[k] - lengths[k - 1] || 1);
          return [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
        },
        found: typeof candidates = [];
      for (const [length, depth] of BLOCK_PIECES)
        for (let d = 0; d < perimeter; d += ROADSIDE_STEP_METERS) {
          const a = at(d),
            c = at(d + length * 1.05),
            span = Math.hypot(c[0] - a[0], c[1] - a[1]);
          if (span < length * 0.95 || nearestRoad(a) > 8 || nearestRoad(c) > 8 || nearestRoad(at(d + length / 2)) > 8)
            continue;
          const u: Point = [(c[0] - a[0]) / span, (c[1] - a[1]) / span],
            v: Point = [-u[1] * inward, u[0] * inward],
            corner = (du: number, dv: number): Point => [a[0] + u[0] * du + v[0] * dv, a[1] + u[1] * du + v[1] * dv],
            square = [corner(0, 0), corner(span, 0), corner(span, depth), corner(0, depth)],
            outer = polygonArea(square) < 0 ? square.reverse() : square;
          // The front may bow a little off the street's bend.
          if (regionsExceed([ring(outer)], within, span * depth * 0.03)) continue;
          found.push({
            id: `${b.id}:piece:${length}:${d}`,
            ring: outer,
            centre: polygonCentroid(outer),
            roadside: false
          });
        }
      return found;
    }));
  const houses: Record<string, Monastery> = {};
  // Why the first house left unfounded found no land: the furthest check any block got to (`MONASTERY_CHECKS`).
  let reason: string | undefined;
  kinds.forEach((kind, index) => {
    const outside = kind === "abbey" && walled,
      // Pools of land, tried in turn until one takes the house.
      pools: [() => typeof candidates, boolean][] = [
        [() => candidates, false],
        [blockPieces, false],
        ...(!walled && kind !== "friary" ? [[besideSettlement, true] as [() => typeof candidates, boolean]] : [])
      ];
    let best: { score: number; monastery: Monastery } | undefined,
      furthest = -1;
    const fail = (check: (typeof MONASTERY_CHECKS)[number]) => {
      furthest = Math.max(furthest, MONASTERY_CHECKS.indexOf(check));
    };
    // Whole blocks first; pieces of them only when none takes the house, so a town that had its houses keeps them.
    for (const [pool, beside] of pools) {
      if (best) break;
      for (const block of pool()) {
        if (block.roadside && !outside && !beside) continue;
        const inside = !outerWall || pointInPolygon(block.centre, town),
          edge = townDistance(block.centre);
        if (
          beside
            ? containsRegion(site.domain, block.centre) || edge > 280
            : outside
              ? inside || edge < 40 || edge > 280
              : !inside || edge < 25
        ) {
          fail("place");
          continue;
        }
        if (
          Object.values(houses).some(m => Math.hypot(m.gate[0] - block.centre[0], m.gate[1] - block.centre[1]) < 140)
        ) {
          fail("spacing");
          continue;
        }
        const nearGate = gates.length
          ? Math.min(...gates.map(g => Math.hypot(g![0] - block.centre[0], g![1] - block.centre[1])))
          : 0;
        if (kind === "friary" && gates.length && (nearGate < 50 || nearGate > 340)) {
          fail("gate");
          continue;
        }
        const distances = block.ring.map((a, i) => {
            const b = block.ring[(i + 1) % block.ring.length];
            return nearestRoad([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
          }),
          nearest = Math.min(...distances),
          frontEdges = distances.flatMap((d, i) => (d <= nearest + 8 ? [i] : []));
        const fit = fitMonastery({
          kind,
          id: `monastery:${index}`,
          faceId: block.id,
          ring: block.ring,
          rng: makeRng(`${block.id}:${kind}:${index}`),
          frontEdges,
          margin: options.margin ?? (outside || beside ? 22 : 8)
        });
        if (!fit) {
          fail("fit");
          continue;
        }
        const precinct = fit.monastery.precinct,
          clash = hits(precinct, water, 3)
            ? "water"
            : hits(precinct, roadSurfaces)
              ? "road"
              : hits(precinct, blocked)
                ? "reserved"
                : Object.values(houses).some(m => hits(precinct, [ring(m.precinct)]))
                  ? "overlap"
                  : (outside || beside) && hits(precinct, wallSurfaces, GLACIS_CLEARANCE)
                    ? "glacis"
                    : !block.roadside && regionsExceed([ring(precinct)], site.domain, 1)
                      ? "site"
                      : undefined;
        if (clash) {
          fail(clash);
          continue;
        }
        const score =
          fit.scale * 8 -
          Math.abs(fit.looseness - 1.9) * 0.7 -
          Math.min(nearest, 60) * 0.03 -
          (kind === "friary" && gates.length ? Math.abs(nearGate - 150) * 0.008 : 0) -
          (outside ? Math.abs(edge - 110) * 0.01 : 0) -
          // Beside the settlement, the nearer the better.
          (beside ? edge * 0.01 : 0) +
          rng() * 0.4;
        // A precinct whose outline crosses itself would fail the stored house's check and drop every house; tried
        // after the score so the draws of the other blocks stay as they were.
        if (!simpleContour(precinct, true)) {
          fail("fit");
          continue;
        }
        if (!best || score > best.score) best = { score, monastery: fit.monastery };
      }
    }
    if (!best) {
      reason ??= `${kind}:${furthest < 0 ? "no-block" : MONASTERY_CHECKS[furthest]}`;
      return;
    }
    best.monastery.name = `${MONASTERY_NAMES[kind]} #${index + 1}`;
    houses[best.monastery.id] = best.monastery;
  });
  if (!Object.keys(houses).length) return { document: doc, wanted: kinds.length, reason };
  // The site takes in a precinct laid beyond it, and the ground from its gate out to the road.
  const beyond = Object.values(houses)
    .filter(m => regionsExceed([ring(m.precinct)], site.domain, 1e-3))
    .flatMap(m => {
      const road = roadLines
          .map(({ line }) => nearestOnPolyline(m.gate, line))
          .reduce((a, b) => (b.dist < a.dist ? b : a)),
        d: Point = [(road.point[0] - m.gate[0]) / (road.dist || 1), (road.point[1] - m.gate[1]) / (road.dist || 1)],
        w: Point = [-d[1] * APRON_HALF_METERS, d[0] * APRON_HALF_METERS],
        from: Point = [m.gate[0] - d[0], m.gate[1] - d[1]],
        apron = [
          [from[0] + w[0], from[1] + w[1]],
          [road.point[0] + w[0], road.point[1] + w[1]],
          [road.point[0] - w[0], road.point[1] - w[1]],
          [from[0] - w[0], from[1] - w[1]]
        ] as Point[];
      return [ring(m.precinct), ring(polygonArea(apron) < 0 ? apron.reverse() : apron)];
    });
  const next: VectorCityDocument = {
    ...doc,
    site: beyond.length ? { ...site, domain: joinedLand(regionBoolean(site.domain, beyond, "union")) } : site,
    environment: { features: {}, hidden: [], ...doc.environment, monasteries: houses }
  };
  return validateVectorMonasteries(next).length
    ? { document: doc, wanted: kinds.length, reason: "invalid" }
    : { document: next, wanted: kinds.length, ...(reason ? { reason } : {}) };
}
