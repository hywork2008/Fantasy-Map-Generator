import { polygonCentroid } from "@/city-editor/generators/geom";
import { joinVectorGenerationAnchors } from "@/city-editor/generators/vector/editing/network";
import { reserveEdgeWorks } from "@/city-editor/generators/vector/generation/edgeWorks";
import { deriveVectorBlocks } from "@/city-editor/generators/vector/generation/landBlocks";
import { raiseVectorOpenLandmarks } from "@/city-editor/generators/vector/generation/landmarks";
import { isMiningWorks, reserveMiningWorks } from "@/city-editor/generators/vector/generation/miningWorks";
import { reserveRopewalks } from "@/city-editor/generators/vector/generation/ropewalks";
import { reserveTanneryRow } from "@/city-editor/generators/vector/generation/tanneryReservation";
import { vectorWindmillSiting } from "@/city-editor/generators/vector/generation/windmillSiting";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { validateVectorOpenLandmarks } from "@/city-editor/generators/vector/landmark";
import type { Point } from "@/city-editor/types/primitives";
import type { UrbanTimer } from "./run";
import type { UrbanTown } from "./town";

/** The works that take ground of their own before the street plan, so the streets and lots keep off them. */
export interface ReservedWorks {
  tanneryRow: ReturnType<typeof reserveTanneryRow>;
  ropewalks: ReturnType<typeof reserveRopewalks>;
  edgeWorks: ReturnType<typeof reserveEdgeWorks>;
  miningWorks: ReturnType<typeof reserveMiningWorks>;
}

/** The outlines of the tanners' yards. */
export const tanneryYards = ({ doc }: UrbanTown, { tanneryRow }: Pick<ReservedWorks, "tanneryRow">): Point[][] =>
  tanneryRow.placed.flatMap(id => (doc.placements[id] ? [doc.placements[id].site.outer] : []));

/** A windmill downwind of the tanners' row would take its smell into the flour: those mills are sited again, before
 * the houses are laid round them (docs/plan/ce-windmill-siting.md W2). */
function resiteWindmills({ doc, reasons }: UrbanTown, stench: Point[][]): void {
  if (!stench.length || !doc.environment?.landmarks?.windmills.length) return;
  const siting = vectorWindmillSiting(doc, stench),
    had = doc.environment.landmarks.windmills.length;
  if (!doc.environment.landmarks.windmills.some(m => !siting.clearsStench(m.center))) return;
  const resited = raiseVectorOpenLandmarks(doc, deriveVectorBlocks(doc), { stench });
  if (validateVectorOpenLandmarks(resited.document).length) return;
  doc.environment = resited.document.environment;
  if (resited.placed < had) reasons.push("windmill-unplaced");
}

/** The street plan keeps off the tanners' yards, their revetments and the ground between their leats and the river. */
function protectTanneryRow({ doc, protectedRegions }: UrbanTown, tanneryRow: ReservedWorks["tanneryRow"]): void {
  // A little wider than the yards themselves: a lane ending on the block's edge, rounded to the centimetre, must not
  // reach into a yard.
  for (const id of tanneryRow.placed)
    for (const r of doc.placements[id].building!.reserved) {
      const c = polygonCentroid(r.outer),
        size = Math.sqrt(regionArea(r)),
        k = 1 + 0.6 / Math.max(1, size);
      protectedRegions.push({
        outer: r.outer.map((q): Point => [c[0] + (q[0] - c[0]) * k, c[1] + (q[1] - c[1]) * k]),
        holes: []
      });
    }
  protectedRegions.push(...tanneryRow.islands);
}

export function reserveTownWorks(town: UrbanTown, timed: UrbanTimer): ReservedWorks {
  const { doc, settings, continuation, organicMode, protectedRegions, ground } = town,
    { requests } = town.programme,
    facilityTown = !continuation && organicMode && settings.mode === "medieval-facilities",
    joinAnchors = (anchors: Parameters<typeof joinVectorGenerationAnchors>[1]) =>
      joinVectorGenerationAnchors(doc, anchors);
  // The tanners' row is reserved on the bank below the town before the street plan, so streets and lots keep off it.
  const tanneryRow: ReservedWorks["tanneryRow"] = facilityTown
    ? reserveTanneryRow(doc, requests, ground.core, joinAnchors, settings.tanneryBends ?? "continuous")
    : { placed: [], unplaced: [], lanes: [], leats: [], islands: [] };
  timed("programme-and-domain/tannery-row");
  resiteWindmills(town, tanneryYards(town, { tanneryRow }));
  /** Whether works stand along the roads out of the town. */
  const beyondEdge = () => facilityTown && (ground.ownEdge || Object.values(doc.paths).some(p => p.role === "wall"));
  // Ropewalks beside the roads out of the gates (docs/plan/ce-outskirts-workshop-sizes.md S1), laid as the tanners'
  // row is: the street plan keeps off them.
  const ropewalks: ReservedWorks["ropewalks"] = beyondEdge()
    ? // A coastal town's wall is open to the shore and makes no circuit: the ropewalks close it themselves.
      reserveRopewalks(doc, requests, ground.pastEdge)
    : { placed: [], sites: [], unplaced: [] };
  protectedRegions.push(...structuredClone(ropewalks.sites));
  timed("programme-and-domain/ropewalks");
  // Kiln works (lime and tile yards, potters) past the houses along those roads, apart, as many as the map shows; the
  // rest lie beyond its edge (ce-outskirts-workshop-sizes.md §8.15).
  const edgeWorks: ReservedWorks["edgeWorks"] = beyondEdge()
    ? reserveEdgeWorks(doc, requests, ground.pastEdge)
    : { placed: [], sites: [], offMap: [] };
  protectedRegions.push(...structuredClone(edgeWorks.sites));
  timed("programme-and-domain/edge-works");
  // A mining town's shafts, dressing floors and furnaces on ground of their own (docs/plan/ce-meshless-mining-town.md).
  const miningWorks: ReservedWorks["miningWorks"] =
    !continuation && organicMode && requests.some(isMiningWorks)
      ? reserveMiningWorks(
          doc,
          requests,
          protectedRegions,
          joinAnchors,
          ground.walls.length ? ground.inside : undefined
        )
      : { placed: [], sites: [], lanes: [], offMap: [] };
  protectedRegions.push(...structuredClone(miningWorks.sites));
  timed("programme-and-domain/mining-works");
  protectTanneryRow(town, tanneryRow);
  timed("programme-and-domain/reservation-margins");
  town.ownedPaths.push(...tanneryRow.lanes, ...tanneryRow.leats, ...miningWorks.lanes);
  town.ownedPlacements.push(...ropewalks.placed, ...edgeWorks.placed, ...miningWorks.placed);
  return { tanneryRow, ropewalks, edgeWorks, miningWorks };
}
