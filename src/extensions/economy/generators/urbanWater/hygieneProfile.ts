import type { CultureType } from "@/extensions/hostTypes";
import {
  CLEANSING_MATERIALS,
  type CleansingMaterial,
  type CulturalHygieneProfile,
  ORGANIC_WASTE_ROUTES,
  type OrganicWasteRoute
} from "../urbanWaterTypes";

function normalizeWeights<T extends string>(raw: Record<T, number>, keys: readonly T[]): Record<T, number> {
  let sum = 0;
  for (const key of keys) sum += Math.max(0, raw[key] ?? 0);
  const out = {} as Record<T, number>;
  if (sum <= 0) {
    const even = 1 / keys.length;
    for (const key of keys) out[key] = even;
    return out;
  }
  for (const key of keys) out[key] = Math.max(0, raw[key] ?? 0) / sum;
  return out;
}

/**
 * Cultural cleansing / organic-waste weights by culture type (§8–9 of the design).
 * Phase 1 stores nothing permanent: profiles are recomputed for UI and waste modifiers.
 */
export function culturalHygieneProfile(cultureType: CultureType | string | undefined): CulturalHygieneProfile {
  const type = cultureType || "Generic";
  const cleansingRaw: Record<CleansingMaterial, number> = {
    water: 0.35,
    plant: 0.4,
    cloth: 0.15,
    paper: 0.05,
    sharedTool: 0.05
  };
  const wasteRaw: Record<OrganicWasteRoute, number> = {
    openDisposal: 0.28,
    cesspit: 0.22,
    nightSoilCollection: 0.12,
    managedComposting: 0.15,
    animalScavenging: 0.13,
    waterDischarge: 0.1
  };

  switch (type) {
    case "River":
    case "Lake":
      cleansingRaw.water = 0.5;
      cleansingRaw.plant = 0.3;
      wasteRaw.waterDischarge = 0.22;
      wasteRaw.nightSoilCollection = 0.18;
      wasteRaw.openDisposal = 0.18;
      wasteRaw.managedComposting = 0.18;
      break;
    case "Naval":
      cleansingRaw.water = 0.48;
      cleansingRaw.plant = 0.28;
      wasteRaw.waterDischarge = 0.28;
      wasteRaw.openDisposal = 0.22;
      wasteRaw.cesspit = 0.18;
      wasteRaw.animalScavenging = 0.12;
      break;
    case "Nomadic":
      cleansingRaw.water = 0.2;
      cleansingRaw.plant = 0.55;
      cleansingRaw.cloth = 0.15;
      wasteRaw.openDisposal = 0.4;
      wasteRaw.animalScavenging = 0.22;
      wasteRaw.cesspit = 0.1;
      wasteRaw.managedComposting = 0.12;
      wasteRaw.waterDischarge = 0.06;
      wasteRaw.nightSoilCollection = 0.1;
      break;
    case "Highland":
      cleansingRaw.water = 0.22;
      cleansingRaw.plant = 0.5;
      cleansingRaw.cloth = 0.18;
      wasteRaw.managedComposting = 0.28;
      wasteRaw.cesspit = 0.25;
      wasteRaw.openDisposal = 0.2;
      wasteRaw.waterDischarge = 0.08;
      break;
    case "Hunting":
      cleansingRaw.plant = 0.55;
      cleansingRaw.water = 0.25;
      wasteRaw.openDisposal = 0.35;
      wasteRaw.animalScavenging = 0.2;
      wasteRaw.managedComposting = 0.18;
      wasteRaw.cesspit = 0.15;
      break;
    // Added 2026-08-23 alongside docs/plan/modern-urban-water-treatment-and-governance.md.
    case "Desert":
      // Fixed oasis/caravan settlements minimize water for cleansing (cloth/sand wiping over
      // washing) but, unlike Nomadic camps, cannot just relocate away from their own waste.
      cleansingRaw.water = 0.12;
      cleansingRaw.plant = 0.35;
      cleansingRaw.cloth = 0.35;
      cleansingRaw.sharedTool = 0.1;
      wasteRaw.cesspit = 0.35;
      wasteRaw.managedComposting = 0.2;
      wasteRaw.openDisposal = 0.25;
      wasteRaw.animalScavenging = 0.14;
      wasteRaw.waterDischarge = 0.04;
      break;
    case "Marsh":
      // Delta/polder life is water-saturated in both directions: highest water cleansing of any
      // type, and — before any modern treatment exists — the highest raw waterDischarge too
      // (see docs/plan/epidemic-cholera-and-water-security.md for what that risks downstream).
      cleansingRaw.water = 0.55;
      cleansingRaw.plant = 0.3;
      wasteRaw.waterDischarge = 0.35;
      wasteRaw.openDisposal = 0.2;
      wasteRaw.nightSoilCollection = 0.15;
      wasteRaw.managedComposting = 0.15;
      wasteRaw.cesspit = 0.1;
      wasteRaw.animalScavenging = 0.05;
      break;
    case "Industrial":
      // Dense factory-town population with little rural land nearby: organized night-soil
      // collection stands in for the piped sewer this culture wants but, absent the still-
      // unimplemented ModernWaterTreatmentSystem (§6 of the doc above), does not yet have.
      cleansingRaw.water = 0.45;
      cleansingRaw.cloth = 0.25;
      cleansingRaw.paper = 0.15;
      cleansingRaw.plant = 0.1;
      wasteRaw.nightSoilCollection = 0.3;
      wasteRaw.waterDischarge = 0.25;
      wasteRaw.cesspit = 0.2;
      wasteRaw.openDisposal = 0.15;
      wasteRaw.managedComposting = 0.06;
      wasteRaw.animalScavenging = 0.04;
      break;
    case "Colonial":
      // A single scalar profile cannot represent the historical split between a well-served
      // colonial quarter and a neglected native one (§5.4's own caveat) — this is the administered-
      // average across both, leaning on imported organization (night-soil rounds, composting) more
      // than an organic Generic culture would.
      cleansingRaw.water = 0.4;
      cleansingRaw.cloth = 0.2;
      cleansingRaw.paper = 0.1;
      cleansingRaw.plant = 0.25;
      wasteRaw.nightSoilCollection = 0.25;
      wasteRaw.managedComposting = 0.2;
      wasteRaw.cesspit = 0.2;
      wasteRaw.openDisposal = 0.2;
      wasteRaw.waterDischarge = 0.1;
      wasteRaw.animalScavenging = 0.05;
      break;
    default:
      break;
  }

  return {
    cleansing: normalizeWeights(cleansingRaw, CLEANSING_MATERIALS),
    organicWaste: normalizeWeights(wasteRaw, ORGANIC_WASTE_ROUTES)
  };
}
