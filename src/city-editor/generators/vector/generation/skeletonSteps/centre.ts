import { connectVectorCivicCentre } from "@/city-editor/generators/vector/generation/civic";
import {
  raiseVectorPlazaFurniture,
  vectorCrossTown,
  vectorPlazaKeepsBasin
} from "@/city-editor/generators/vector/generation/civicFurniture";
import { widenVectorMarketStreet } from "@/city-editor/generators/vector/generation/commerce";
import { CIVIC_PLAZA_ID, raiseVectorPlazaMarket } from "@/city-editor/generators/vector/generation/market";
import { hasParishChurches } from "@/city-editor/generators/vector/generation/parishChurches";
import { raiseTownGuildhall, townGuildhallRole } from "@/city-editor/generators/vector/generation/townGuildhall";
import type { SkeletonTown } from "./run";

/** The market street, the civic square with its market day, and what stands on it. */
export function layTownCentre({ doc, settings, compound, diagnostics }: SkeletonTown) {
  // The market street of a town with approach commerce, a step wider inside its gate (P9f-2).
  widenVectorMarketStreet(doc);
  connectVectorCivicCentre(doc, !compound && hasParishChurches(doc, settings));
  // An English-style town's guildhall stands in its market place before the stalls set out round it (plan W5c). A
  // square too small for it keeps the hall among the town's facilities, as designed, so nothing is reported.
  const townHall = doc.environment?.features[CIVIC_PLAZA_ID] && townGuildhallRole(doc);
  if (townHall) raiseTownGuildhall(doc, townHall);
  // The civic plaza holds a market day once its streets are laid (P6b).
  let marketReason = "";
  if (
    doc.environment?.features[CIVIC_PLAZA_ID] &&
    !raiseVectorPlazaMarket(doc, reason => (marketReason = reason), vectorPlazaKeepsBasin(doc))
  )
    diagnostics.push({
      code: "market-unplaced",
      entityId: CIVIC_PLAZA_ID,
      severity: "warning",
      ...(marketReason ? { reason: marketReason } : {})
    });
  // The square's stocks or cross (B6b), after its stalls and aisles.
  // Only a Christian town's square takes one; any other keeps the public basin in its middle (`wells.ts`).
  if (doc.environment?.features[CIVIC_PLAZA_ID] && vectorCrossTown(doc) && !raiseVectorPlazaFurniture(doc))
    diagnostics.push({ code: "plaza-furniture-unplaced", entityId: CIVIC_PLAZA_ID, severity: "warning" });
  // An FMG city or a synthesized site whose roads and water left no room for the civic centre it asks for (P9d).
  const burg = doc.site?.kind === "fmg" ? doc.site.descriptor?.burg : undefined;
  if (
    burg &&
    !compound &&
    (burg.plaza || burg.temple) &&
    !Object.keys(doc.environment?.features ?? {}).some(id => id.startsWith("feature:civic-"))
  )
    diagnostics.push({ code: "civic-centre-unplaced", entityId: doc.site!.id, severity: "warning" });
}
/** Says so when the town has a civic centre and no cemetery. */
export function noteMissingCemetery({ doc, diagnostics }: SkeletonTown) {
  // A burial culture with nowhere to bury (a riverbank rite with no river, no room beside an approach road) leaves the
  // town without a cemetery, as the mesh editor's zoning does; it is said rather than moved into the town (P6a).
  const civicIds = Object.keys(doc.environment?.features ?? {}).filter(id => id.startsWith("feature:civic-"));
  if (civicIds.length && !civicIds.includes("feature:civic-cemetery"))
    diagnostics.push({
      code: "cemetery-unplaced",
      entityId: civicIds.includes("feature:civic-church") ? "feature:civic-church" : civicIds[0],
      severity: "warning"
    });
}
