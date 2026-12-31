import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { isBurgageFabric } from "@/city-editor/generators/burgage/profiles";
import { facilityPlacementOrder } from "@/city-editor/generators/facilityUses";
import {
  buildPopulationFacilityRequests,
  economyHorseMills
} from "@/city-editor/generators/populationFacilityRequests";
import { vectorFacilityCulture, vectorTownProfile } from "@/city-editor/generators/vector/generation/housingCulture";
import { vectorMiningTown } from "@/city-editor/generators/vector/generation/miningGround";
import { TOWN_GUILDHALL_ID } from "@/city-editor/generators/vector/generation/townGuildhall";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import type { UrbanSource } from "./source";

/** What the town has to hold: its dwellings, and its population's facilities in placement order. */
export interface UrbanProgramme {
  required: number;
  requests: BVFacilityRequest[];
}

export function urbanProgramme(
  { doc, site }: Pick<UrbanSource, "doc" | "site">,
  settings: Pick<VectorUrbanSettings, "population" | "mode" | "plotFabric">
): UrbanProgramme {
  const burg = site.descriptor?.burg,
    required =
      settings.population === 0
        ? 0
        : burg && settings.population === burg.population
          ? burg.dwellings
          : getUrbanDwellings(settings.population);
  const requests =
    settings.mode === "medieval-facilities" && settings.population > 0
      ? facilityPlacementOrder(
          buildPopulationFacilityRequests(settings.population, {
            period: doc.context.historicalPeriod,
            port: !!burg?.port,
            culture: vectorFacilityCulture(vectorTownProfile(doc), doc.context.requestedSettings),
            plots: isBurgageFabric(settings.plotFabric) || isVillageFabric(settings.plotFabric),
            horseMills: economyHorseMills(site.descriptor?.economy),
            mining: vectorMiningTown(doc, settings.population)
          })
            // The town's guildhall raised in its market place with the civic centre (plan W5c) is not placed again.
            .requests.filter(r => !(doc.placements[TOWN_GUILDHALL_ID] && r.id.endsWith(":guild:town")))
            // A hamlet keeps its smithy alone, if it has one (docs/plan/ce-meshless-burg-group-generation.md §5.2.5).
            .filter((r, _, all) => doc.context.settlementGroup !== "hamlet" || r === all.find(x => /smith/.test(x.id)))
        )
      : [];
  return { required, requests };
}
