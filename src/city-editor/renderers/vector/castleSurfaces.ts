import { pointInPolygon } from "@/city-editor/generators/geom";
import { vectorStockadeAssembly } from "@/city-editor/generators/vector/compound/stockadeAssembly";
import { STOCKADE_FEATURE_ID } from "@/city-editor/generators/vector/compound/tradingPostCompound";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { vectorCastleAssembly } from "@/city-editor/generators/vector/generation/castleKitAssembly";
import {
  CASTLE_OUTPOST_WALL_SHARE,
  vectorCastleOutposts
} from "@/city-editor/generators/vector/generation/castleOutpostWorks";
import { isHillDitchId } from "@/city-editor/generators/vector/generation/hillCastlePlan";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import {
  castleGateCourtSurfaces,
  castleGateWorkSurfaces,
  castleInnerCurtainSurfaces,
  castleOutpostSurfaces,
  hillCastleSurfaces,
  isLegacyOutworkPiece
} from "./castleGateWorks";
import type { DrawnTerrain, FinishedGround } from "./finishedGround";
import { STONE_COLOR } from "./reliefYards";
import type { SurfacePlacer } from "./surfacePlacer";

/** The courts of a castle on a slope, on their terraces. */
export const CASTLE_COURT_COLORS = { outer: "#cfc3a8", inner: "#dfd5bc" } as const;

const HILL_CLEARING_COLOR = "#b4b77f";

/**
 * The castle and the stockade as the kits build them, with the castle's gate works, outposts and terraces. Its court
 * cuts the finished ground, so the terrain mesh comes after it.
 */
export function placeCastleWorks({
  doc,
  terrain,
  placer: { surfaces, prisms, add },
  finished
}: {
  doc: VectorCityDocument;
  terrain: DrawnTerrain;
  placer: SurfacePlacer;
  finished: FinishedGround;
}) {
  const castle = surfaces.some(s => s.id === CASTLE_FEATURE_ID) ? vectorCastleAssembly(doc) : undefined,
    stockade = surfaces.some(s => s.id === STOCKADE_FEATURE_ID) ? vectorStockadeAssembly(doc) : undefined,
    castleCurtain = `${CASTLE_FEATURE_ID}:curtain`;
  if (castle) {
    // The works before the gate are drawn from what the kit raises (fort approach consistency §9); a document saved
    // with the style's outwork among the castle's pieces leaves that piece out.
    for (let i = surfaces.length - 1; i >= 0; i--) {
      const s = surfaces[i];
      if (
        s.featureKind === "castle" &&
        s.pieceRole === "structure" &&
        s.polygons.length === 1 &&
        isLegacyOutworkPiece(s.polygons[0].outer, castle.legacyOutworkOutlines)
      ) {
        surfaces.splice(i, 1);
        const prism = prisms.findIndex(p => p.id === s.id);
        if (prism >= 0) prisms.splice(prism, 1);
      }
    }
    for (const item of castleGateWorkSurfaces(castle.gateWorks)) add(item);
    if (castle.innerCurtain) {
      const width = doc.paths[castleCurtain]?.width,
        before = surfaces.length;
      for (const item of castleInnerCurtainSurfaces(
        castle.innerCurtain,
        width ? width.leftMeters + width.rightMeters : castle.input.walls[0].thicknessMeters,
        castle.input.works === "shiro"
      ))
        add(item);
      // Under the towers and buildings, which the document holds as the castle's pieces.
      const first = surfaces.findIndex(s => s.featureKind === "castle" && s.pieceRole === "structure");
      if (first >= 0 && first < before) surfaces.splice(first, 0, ...surfaces.splice(before));
    }
    if (castle.hill) {
      // The document's curtain is the line round all the wards: each ward's own fences stand in its place.
      for (let i = surfaces.length - 1; i >= 0; i--) if (surfaces[i].id === castleCurtain) surfaces.splice(i, 1);
      const before = surfaces.length,
        first = surfaces.findIndex(s => s.featureKind === "castle" && s.pieceRole === "structure"),
        { under, over } = hillCastleSurfaces(
          castle.hill,
          (doc.environment?.relief?.earthworks ?? []).flatMap(w =>
            w.kind === "ditch" && isHillDitchId(w.id) ? [w] : []
          )
        );
      for (const item of [...under, ...over]) add(item);
      // The ground about the wards is the mountain's own, felled for the view.
      const site = surfaces.find(s => s.id === CASTLE_FEATURE_ID);
      if (site) site.color = HILL_CLEARING_COLOR;
      if (first >= 0 && first < before) surfaces.splice(first, 0, ...surfaces.splice(before));
    }
    if (castle.gateCourt)
      for (const item of castleGateCourtSurfaces(castle.gateCourt, castle.input.walls[0].thicknessMeters)) add(item);
    // A fort's buildings carry their own footings down to the ground: a plinth round them would hide their stonework.
    // So would one under the bridge up a motte, which stands on its own posts.
    const { buildings, bridges = [] } = castle.input,
      footed = buildings.length > 0 && buildings.every(b => b.skirtMeters),
      pieces = new Set(doc.environment?.features?.[CASTLE_FEATURE_ID]?.pieces.map(p => p.id)),
      bridged = (ring: Point[]) =>
        bridges.some(({ from, to }) => pointInPolygon([(from[0] + to[0]) / 2, -(from[1] + to[1]) / 2], ring));
    for (let i = prisms.length - 1; i >= 0; i--)
      if (pieces.has(prisms[i].id) && (footed || bridged(prisms[i].ring))) prisms.splice(i, 1);
  }
  // The scattered castle's outposts (scattered castle §7): walls of the main castle's curtain's material and height.
  const curtainWall = castle?.input.walls[0],
    outposts = curtainWall ? vectorCastleOutposts(doc, curtainWall) : [];
  if (outposts.length && curtainWall)
    for (const item of castleOutpostSurfaces(
      outposts.map(o => o.works),
      curtainWall.thicknessMeters * CASTLE_OUTPOST_WALL_SHARE
    ))
      add(item);
  // The castle's court on a slope: its platform built up with a stone face where the ground falls below it, the ground
  // cut down to it where the ground rises above it (natural relief §5.5). Added before the terrain mesh is sampled so
  // the ground lattice cuts down cleanly beneath the court.
  if (castle?.terrace) {
    const grounds = castle.terrace.map(p => terrain.heightAt(p)),
      surface = castle.baseMeters - 0.02;
    prisms.push({
      id: `${CASTLE_FEATURE_ID}:terrace`,
      ring: castle.terrace,
      bottom: grounds.map(g => Math.min(g, surface) - 0.3),
      top: castle.terrace.map(() => surface),
      sideColor: STONE_COLOR,
      capColor: CASTLE_COURT_COLORS.outer
    });
    finished.addCut({ ring: castle.terrace, level: castle.baseMeters });
  }
  if (castle?.innerTerrace) {
    const top = castle.innerTerrace.topMeters - 0.02,
      bottom = castle.baseMeters - 0.3;
    prisms.push({
      id: `${CASTLE_FEATURE_ID}:inner-terrace`,
      ring: castle.innerTerrace.ring,
      bottom: castle.innerTerrace.ring.map(() => bottom),
      top: castle.innerTerrace.ring.map(() => top),
      sideColor: STONE_COLOR,
      capColor: CASTLE_COURT_COLORS.inner
    });
  }
  return { castle, castleCurtain, stockade, outposts };
}
