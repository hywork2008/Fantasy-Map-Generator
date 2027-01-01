import { raiseVectorCastle } from "@/city-editor/generators/vector/generation/castle";
import { detachedVectorCastleSite } from "@/city-editor/generators/vector/generation/castleDetachedSite";
import { castleTakesBlock, gridCastleSite } from "@/city-editor/generators/vector/generation/castleGridSite";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { applyCastleSiteLandform } from "@/city-editor/generators/vector/generation/castleLandform";
import { isWallIntegratedPlacement } from "@/city-editor/generators/vector/generation/castlePlacementMode";
import { raiseCastlePostern } from "@/city-editor/generators/vector/generation/castlePostern";
import { castleSiteToAvoid, reserveVectorCastle } from "@/city-editor/generators/vector/generation/castleSite";
import { gridTownRoads } from "@/city-editor/generators/vector/generation/irregularTown";
import { hasFortStrongholdRelief } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import type { ResolvedCastlePlacementMode } from "@/city-editor/types/castle";
import { CastleBlockedError, type SkeletonCastle, type SkeletonTown } from "./run";

/** Says so when a castle asked for on the town wall found no wall line to take it. */
export function noteWallCastle({ doc, settings, options, diagnostics }: SkeletonTown) {
  // A castle asked for on the town wall (P9h-1 / placementMode) that no wall line takes falls back and says so.
  const askedWallIntegrated =
    settings.castle?.relationship === "integrated" ||
    (!!settings.castle?.placementMode &&
      settings.castle.placementMode !== "auto" &&
      isWallIntegratedPlacement(settings.castle.placementMode));
  if (askedWallIntegrated && !doc.regions[CASTLE_SITE_ID] && !options.castleUnplaced)
    diagnostics.push({ code: "castle-integration-unavailable", entityId: CASTLE_FEATURE_ID, severity: "warning" });
}
/** Reserves the castle's ground, unless it stands on the wall already, and shapes the land under it. */
export function siteTownCastle({ doc, settings, options, patches, diagnostics }: SkeletonTown, castle: SkeletonCastle) {
  // Non-integrated placements (`detached` and `interior`) tried in fallback order when not already placed on the wall.
  let castleReason = "blocks-streets";
  if (patches && !options.castleUnplaced && !doc.regions[CASTLE_SITE_ID] && castleTakesBlock(doc, settings)) {
    const block = gridCastleSite(doc, settings, gridTownRoads(doc), options.castleAvoid);
    if (block) {
      doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...block };
      castle.placement = "interior";
    }
  }
  if (settings.castle && !doc.regions[CASTLE_SITE_ID] && !options.castleUnplaced) {
    const nonWallModes = castle.order.filter(m => !isWallIntegratedPlacement(m));
    const modesToTry: ResolvedCastlePlacementMode[] = nonWallModes.length ? nonWallModes : ["detached", "interior"];
    for (const mode of modesToTry) {
      if (mode === "detached") {
        const apart = detachedVectorCastleSite(doc, settings, options.castleAvoid, {
          allowAnyLand: true,
          onExistingHill: v => (castle.existingHill = v)
        });
        if (apart) {
          doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...apart };
          castle.placement = "detached";
          break;
        }
      } else if (
        reserveVectorCastle(doc, settings, options.castleAvoid, {
          ...(patches ? { preferEdge: true } : { preferInterior: true }),
          why: reason => (castleReason = reason),
          approachKeepOut: keepOut => (castle.approachKeepOut = keepOut)
        })
      ) {
        castle.placement = "interior";
        break;
      }
    }
  }
  if (settings.castle && doc.regions[CASTLE_SITE_ID] && castle.placement) {
    applyCastleSiteLandform(
      doc,
      settings,
      doc.regions[CASTLE_SITE_ID],
      castle.placement,
      castle.existingHill || (settings.settlement === "fort" && hasFortStrongholdRelief(doc))
    );
  }
  if (settings.castle && !doc.regions[CASTLE_SITE_ID])
    diagnostics.push({
      code: "castle-unplaced",
      entityId: CASTLE_FEATURE_ID,
      severity: "warning",
      reason: castleReason
    });
}
/** The castle on the ground reserved for it, reached from its gate. */
export function raiseTownCastle(town: SkeletonTown, castle: SkeletonCastle) {
  const { settings, diagnostics } = town;
  let doc = town.doc;
  if (doc.regions[CASTLE_SITE_ID]) {
    const castleSite = doc.regions[CASTLE_SITE_ID];
    doc = raiseVectorCastle(
      doc,
      castle.placement && settings.castle
        ? { ...settings, castle: { ...settings.castle, placement: castle.placement } }
        : settings,
      diagnostics,
      mode => {
        castle.approach = mode;
      }
    );
    // A castle that no road reaches from its gate (apart on a height, or on a bastioned trace whose town side is
    // all bastion) is sought elsewhere, or in the town, in the next pass (C7; 2026-11-27).
    if (!doc.environment?.features[CASTLE_FEATURE_ID])
      throw new CastleBlockedError(
        castleSiteToAvoid(doc, settings, { outer: castleSite.outer, holes: castleSite.holes })
      );
    if (!doc.environment?.features[CASTLE_FEATURE_ID])
      diagnostics.push({ code: "castle-unplaced", entityId: CASTLE_FEATURE_ID, severity: "warning" });
    // A castle on the town wall has a way out of its own.
    const opened = raiseCastlePostern(doc, settings);
    if (opened) doc = opened;
    else diagnostics.push({ code: "castle-postern-unplaced", entityId: CASTLE_FEATURE_ID, severity: "warning" });
  }
  town.doc = doc;
}
