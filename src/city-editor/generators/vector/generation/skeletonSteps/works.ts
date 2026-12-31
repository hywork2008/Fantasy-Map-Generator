import { bulkGatePoint } from "@/city-editor/generators/commerceGateFacilities";
import { raiseVectorCommerce, vectorCommerceRoles } from "@/city-editor/generators/vector/generation/commerce";
import { raiseExtramuralLand } from "@/city-editor/generators/vector/generation/extramuralLand";
import { raiseVectorFerries } from "@/city-editor/generators/vector/generation/ferries";
import { raiseVectorForest, vectorForestSettings } from "@/city-editor/generators/vector/generation/forest";
import { raiseVectorGuilds } from "@/city-editor/generators/vector/generation/guilds";
import { raiseVectorInns } from "@/city-editor/generators/vector/generation/inns";
import { deriveVectorBlocks } from "@/city-editor/generators/vector/generation/landBlocks";
import { raiseVectorOpenLandmarks } from "@/city-editor/generators/vector/generation/landmarks";
import { raiseVectorLandUse } from "@/city-editor/generators/vector/generation/landUse";
import { raiseVectorMonasteries } from "@/city-editor/generators/vector/generation/monasteries";
import { hasParishChurches, raiseParishChurches } from "@/city-editor/generators/vector/generation/parishChurches";
import { raisePortHarbor } from "@/city-editor/generators/vector/generation/portHarbor";
import { raiseVectorWatermills } from "@/city-editor/generators/vector/generation/watermills";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { SkeletonTown } from "./run";

/** The ferries and the harbour. */
function raiseShoreWorks(town: SkeletonTown) {
  const { settings, patches, diagnostics, timed } = town;
  let doc = town.doc;
  // Ferries where the roads end on the bank of a river no bridge of the period spans (P5b-4); the harbour keeps off
  // their landings.
  const ferried = raiseVectorFerries(doc);
  doc = ferried.document;
  for (const road of ferried.failures)
    diagnostics.push({ code: "ferry-unplaced", entityId: road, severity: "warning" });
  timed("connections-and-validation/ferries");
  if (settings.port) doc = raisePortHarbor(doc, settings, patches, diagnostics);
  timed("connections-and-validation/harbor");
  town.doc = doc;
}
/** Watermills on the river banks. */
function raiseTownMills(town: SkeletonTown) {
  const { settings, diagnostics } = town;
  let doc = town.doc;
  // Watermills on the river banks, after the harbour and the ferries have their shores (P9g-4).
  // An isolated fort compound has no peasant village or grain hinterland to sustain banal river mills.
  if (settings.settlement !== "fort") {
    const milled = raiseVectorWatermills(doc);
    doc = milled.document;
    // A river whose every bank site lies beyond the map's edge takes its mills there (the user's decision 2026-12-05).
    if (milled.placed < milled.wanted && milled.reason !== "frame")
      diagnostics.push({
        code: "watermill-unplaced",
        entityId: String(milled.wanted - milled.placed),
        severity: "warning",
        ...(milled.reason ? { reason: milled.reason } : {})
      });
  }
  town.doc = doc;
}
/** The monasteries and the lesser parish churches. */
function raiseReligiousHouses(town: SkeletonTown) {
  const { settings, compound, diagnostics } = town;
  let doc = town.doc;
  // A compound's own engine lays its precinct, inns and works: the town's are never founded (burg-group plan §4.0 (4)).
  if (!compound) {
    // Religious houses take whole land blocks between the streets (P6c), after the harbour has its
    // shore, as the mesh editor keeps harbour wards from them.
    const housed = raiseVectorMonasteries(doc, deriveVectorBlocks(doc));
    doc = housed.document;
    const founded = Object.keys(doc.environment?.monasteries ?? {}).length;
    if (founded < housed.wanted)
      diagnostics.push({
        code: "monastery-unplaced",
        entityId: String(housed.wanted - founded),
        severity: "warning",
        ...(housed.reason ? { reason: housed.reason } : {})
      });
  }
  // The lesser parish churches, once the religious houses have their blocks. Only a town laid with a varied centre
  // (`VectorCivicOptions.varied`) keeps them; its site was sized for them.
  if (!compound && hasParishChurches(doc, settings)) {
    const parishes = raiseParishChurches(doc);
    if (parishes.placed < parishes.wanted)
      diagnostics.push({
        code: "parish-church-unplaced",
        entityId: String(parishes.wanted - parishes.placed),
        severity: "warning"
      });
  }
  town.doc = doc;
}
/** The guilds' halls and yards. */
function raiseGuildWorks(town: SkeletonTown) {
  const { diagnostics } = town;
  let doc = town.doc;
  // The guilds of an FMG town's economy: halls in the core, yards outside the town (P6d).
  const guilds = raiseVectorGuilds(doc, deriveVectorBlocks(doc), bulkGatePoint(vectorCommerceRoles(doc)) ?? undefined);
  doc = guilds.document;
  if (guilds.placed < guilds.wanted)
    diagnostics.push({
      code: "guild-unplaced",
      entityId: String(guilds.wanted - guilds.placed),
      severity: "warning"
    });
  town.doc = doc;
}
/** The inns and the cargo gate works. */
function raiseTradeWorks(town: SkeletonTown) {
  const { diagnostics } = town;
  let doc = town.doc;
  // Inns and caravanserais on the busiest approach, beyond the town (P6e).
  const lodged = raiseVectorInns(doc, deriveVectorBlocks(doc));
  doc = lodged.document;
  if (lodged.placed < lodged.wanted)
    diagnostics.push({ code: "inn-unplaced", entityId: String(lodged.wanted - lodged.placed), severity: "warning" });
  // The cargo gate works of a town with approach commerce (P9f-2), after the wayside inn as in the mesh editor.
  const traded = raiseVectorCommerce(doc, deriveVectorBlocks(doc));
  doc = traded.document;
  if (traded.placed < traded.wanted)
    diagnostics.push({
      code: "commerce-unplaced",
      entityId: String(traded.wanted - traded.placed),
      severity: "warning"
    });
  town.doc = doc;
}
/** The gallows and the windmills. */
function raiseOpenLandmarks(town: SkeletonTown) {
  const { diagnostics } = town;
  let doc = town.doc;
  // The gallows and the windmills on open ground beyond the town (P6f).
  const marks = raiseVectorOpenLandmarks(doc, deriveVectorBlocks(doc));
  doc = marks.document;
  // Those whose distance from the town lies beyond the map's edge are no shortcoming (the user's decision 2026-12-05).
  const unplacedMarks = marks.wanted - marks.placed - marks.beyondFrame;
  if (unplacedMarks > 0)
    diagnostics.push({
      code: "landmark-unplaced",
      entityId: String(unplacedMarks),
      severity: "warning",
      ...(marks.reason ? { reason: marks.reason } : {})
    });
  town.doc = doc;
}
/** Everything raised on the finished streets, each part clear of those before it. `roadside`: the land along the
 * approaches an irregular town leaves to its roadside. */
export function raiseTownWorks(town: SkeletonTown, roadside: VectorPolygon[]) {
  const { settings, compound, patches, diagnostics, timed } = town;
  raiseShoreWorks(town);
  raiseTownMills(town);
  raiseReligiousHouses(town);
  timed("connections-and-validation/monasteries");
  if (!compound) raiseGuildWorks(town);
  timed("connections-and-validation/guilds");
  if (!compound) raiseTradeWorks(town);
  timed("connections-and-validation/inns");
  // A compound has no shanty, roadside ribbon or fair (burg-group plan §4.0 (4)).
  if (!compound) town.doc = raiseExtramuralLand(town.doc, settings, patches, roadside, diagnostics, timed);
  timed("connections-and-validation/ribbon");
  raiseOpenLandmarks(town);
  timed("connections-and-validation/landmarks");
}
/** The open land by use (U5b), then woodland over its wild ground by the forest settings, last: both keep clear of
 * everything raised before (P7b). */
export function dressOpenLand(town: SkeletonTown) {
  const { options, timed } = town;
  let doc = town.doc;
  // The urban pass splits the open land again round the finished town and drops this split: before it, the split is
  // drawn only for the woodland, which keeps off the farmed land, and its furlongs not at all.
  if (!options.urbanFollows) doc = raiseVectorLandUse(doc);
  else if (vectorForestSettings(doc)?.mode === "surroundings") doc = raiseVectorLandUse(doc, [], { furlongs: false });
  timed("connections-and-validation/land-use");
  doc = raiseVectorForest(doc);
  timed("connections-and-validation/forest");
  town.doc = doc;
}
