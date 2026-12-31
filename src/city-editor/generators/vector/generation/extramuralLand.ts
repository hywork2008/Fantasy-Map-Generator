import { barbicanEra, MAX_BARBICAN_REACH_METERS } from "@/city-editor/generators/defenseClearance";
import { economyHorseMills } from "@/city-editor/generators/populationFacilityRequests";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { FAIR_FEATURE_ID, raiseVectorFair, vectorGrowthPlan } from "./growthPlan";
import { vectorFacilityCulture, vectorTownProfile } from "./housingCulture";
import { vectorHousingHeights } from "./housingHeights";
import { raiseVectorMarketDay } from "./market";
import { vectorMiningTown } from "./miningGround";
import { raiseVectorShantyLand, wantsShanty } from "./shanty";
import { raiseVectorRibbonLand, vectorFacilityLand, vectorRibbonShortfall } from "./suburbs";
import { raiseTownRoadside } from "./townOutskirts";

/** The land beyond a town's edge: its shanty, the ribbons along its approaches and its fairground. `patches`: an unwalled
 * town in uneven blocks, whose main roads `roadside` lines. */
export function raiseExtramuralLand(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  patches: boolean,
  roadside: VectorPolygon[],
  diagnostics: VectorGeneration["diagnostics"],
  timed: (phase: string) => void
): VectorCityDocument {
  // Land for the extramural shanty along the busiest approaches beyond the wall (P6h), before the open landmarks.
  const faubourg = raiseVectorShantyLand(doc, !!settings.wallShare);
  doc = faubourg.document;
  // A castle's curtain does not make the town walled, and a fort has no shanty (castle overhaul §6.2). A town whose
  // wall holds a share of it finds its shanty on its residential outskirts (P9h-3).
  if (wantsShanty(doc) && !faubourg.grown && !settings.wallShare && townWallPaths(doc).length)
    diagnostics.push({ code: "shanty-unplaced", entityId: "land", severity: "warning" });
  timed("connections-and-validation/shanty");
  // Land for the roadside ribbon along each approach beyond the glacis (P7a).
  // Dwellings the interior cannot hold lengthen the ribbon, which keeps a barbican's reach in its era (W2).
  // The interior is counted at the storeys its houses take: a tradition without varied heights builds every house
  // at its period's standard (docs/analytics/ce-meshless-fmg-20261205.md, L).
  // A town in uneven blocks lines its main roads with the blocks beside them instead, unless its growth plan (P9b)
  // lays out the roadside.
  const ownRoadside = patches && !doc.site?.descriptor?.urbanMorphology;
  if (ownRoadside) doc = raiseTownRoadside(doc, roadside);
  const period = doc.context.historicalPeriod ?? "ageOfExploration",
    shortfall = vectorRibbonShortfall(
      doc,
      vectorHousingHeights(doc).expectedStoreys,
      1,
      vectorFacilityLand(
        doc.context.targetPopulation ?? 0,
        period,
        !!doc.site?.descriptor?.burg.port,
        doc.context.requestedSettings?.facilityLayout,
        vectorFacilityCulture(vectorTownProfile(doc), doc.context.requestedSettings),
        economyHorseMills(doc.site?.descriptor?.economy),
        vectorMiningTown(doc)
      ),
      !!settings.wallShare
    );
  const ribbon = ownRoadside
    ? { document: doc, unplacedLength: 0 }
    : raiseVectorRibbonLand(
        doc,
        !!faubourg.added,
        shortfall.dwellings,
        barbicanEra(period) ? MAX_BARBICAN_REACH_METERS : 0,
        shortfall.riverside,
        !!settings.wallShare,
        shortfall.works
      );
  doc = ribbon.document;
  if (ribbon.unplacedLength > 0)
    diagnostics.push({
      code: "ribbon-extent",
      entityId: String(Math.round(ribbon.unplacedLength)),
      severity: "warning"
    });
  // The fairground of an FMG burg that holds a fair, beside its busiest major approach (P9e-2).
  const fair = raiseVectorFair(doc);
  doc = fair.document;
  // The fair holds its market day (P9f-3).
  if (fair.placed) raiseVectorMarketDay(doc, FAIR_FEATURE_ID, { port: false, stallPrefix: "growth:fair-stall" });
  if (!fair.placed && vectorGrowthPlan(doc)?.fair)
    diagnostics.push({
      code: "fair-unplaced",
      entityId: FAIR_FEATURE_ID,
      severity: "warning",
      ...(fair.reason ? { reason: fair.reason } : {})
    });
  return doc;
}
