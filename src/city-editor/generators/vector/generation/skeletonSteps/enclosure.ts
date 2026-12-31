import { detachedVectorCastleSite } from "@/city-editor/generators/vector/generation/castleDetachedSite";
import {
  castlePlacementFallbackOrder,
  resolveCastlePlacementMode
} from "@/city-editor/generators/vector/generation/castlePlacementMode";
import { vectorCastleProfile } from "@/city-editor/generators/vector/generation/castleProfile";
import { assertRoadsBridged, bridgeRivers } from "@/city-editor/generators/vector/generation/riverBridges";
import { placeTownWall } from "@/city-editor/generators/vector/generation/townWallPlacement";
import type { SkeletonCastle, SkeletonEnclosure, SkeletonTown } from "./run";

/** The town wall with a castle on it where one is asked for, and the bridges its rivers take. */
export function encloseTown(town: SkeletonTown): { enclosure: SkeletonEnclosure; castle: SkeletonCastle } {
  const { doc, settings, options, before, diagnostics } = town;
  const hasWall = settings.wall !== "none" || Object.values(doc.paths).some(p => p.role === "wall");
  // Read only without a town wall: searching the hills round a walled town would be for nothing.
  const hasNaturalDetachedHill =
    !hasWall &&
    !!settings.castle &&
    !!doc.environment?.relief &&
    !options.castleUnplaced &&
    !!detachedVectorCastleSite(doc, settings, options.castleAvoid);
  const preferredCastlePlacement = settings.castle
    ? resolveCastlePlacementMode(doc, settings, {
        hasWall,
        hasNaturalDetachedHill,
        bastionCitadel: vectorCastleProfile(doc, settings, true).profile.style === "bastion-citadel"
      })
    : undefined;
  const castlePlacementOrder = preferredCastlePlacement
    ? castlePlacementFallbackOrder(preferredCastlePlacement, hasWall)
    : [];
  const enclosure: SkeletonEnclosure = { extended: new Set(), wallSides: settings.wallSides },
    castle: SkeletonCastle = { order: castlePlacementOrder, existingHill: false };
  if (settings.wall !== "none" && !Object.values(doc.paths).some(p => p.role === "wall")) {
    const placed = placeTownWall(
      doc,
      settings,
      enclosure.extended,
      {
        preferred: preferredCastlePlacement,
        order: castle.order,
        avoid: options.castleAvoid,
        unplaced: options.castleUnplaced
      },
      diagnostics
    );
    town.doc = placed.document;
    enclosure.wallSides = placed.sides;
    enclosure.wallTown = placed.wallTown;
    enclosure.deferredInner = placed.deferredInner;
    castle.placement = placed.castlePlacement;
  }
  town.doc = bridgeRivers(town.doc, settings, before, diagnostics);
  assertRoadsBridged(town.doc);
  town.timed("walls-gates-bridges");
  return { enclosure, castle };
}
