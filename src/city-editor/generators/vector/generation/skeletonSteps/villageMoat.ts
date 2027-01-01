import { layMoatedVillage } from "@/city-editor/generators/vector/generation/moatedVillage";
import { digSogamae, hasSogamae } from "@/city-editor/generators/vector/generation/sogamae";
import { TOWN_MOAT_ID } from "@/city-editor/generators/vector/generation/townMoatIds";
import { urbanProgramme } from "@/city-editor/generators/vector/generation/urbanSteps/programme";
import { villageFacilityPlots, villageNeed } from "@/city-editor/generators/vector/generation/villagePlan";
import type { SkeletonTown } from "./run";

/** The ring of a moated Japanese village, for the homesteads and workshops of its people
 * (docs/plan/ce-meshless-japanese-plot-patterns.md §5.2). Without room for one the village lies along its roads. */
export function digVillageMoat(town: SkeletonTown): void {
  const { doc, options, diagnostics } = town,
    requested = doc.context.requestedSettings;
  if (requested?.plotFabric !== "jp-moated-village" || !doc.site || !doc.context.targetPopulation) return;
  const { required, requests } = urbanProgramme(
    { doc, site: doc.site },
    {
      plotFabric: requested.plotFabric,
      population: doc.context.targetPopulation,
      mode: requested.facilityLayout === "population" ? "medieval-facilities" : "medieval"
    }
  );
  if (!layMoatedVillage(doc, villageNeed(required, options.lotOccupancy ?? 1, villageFacilityPlots(requests))))
    diagnostics.push({ code: "village-moat-unplaced", entityId: TOWN_MOAT_ID, severity: "warning" });
}

/** The bank and moat round a Japanese town, once its land, castle and roads are laid (docs/plan/ce-meshless-japanese-plot-patterns.md §5.8). */
export function digTownSogamae({ doc, patches, diagnostics }: SkeletonTown): void {
  const requested = doc.context.requestedSettings;
  if (!patches || !requested || !doc.site || !hasSogamae({ ...requested, descriptor: doc.site.descriptor })) return;
  if (!digSogamae(doc)) diagnostics.push({ code: "sogamae-unplaced", entityId: TOWN_MOAT_ID, severity: "warning" });
}
