import type { WorldContext } from "@/context/worldContext";
import { isDesertBiome, isForestBiome, isNomadicBiome, isWetlandBiome } from "@/data/biomeCatalog";
import { generationRequestStore } from "@/state/generationRequestStore";
import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";
import type { CultureType } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import { P, rn } from "@/utils";

// historicalPeriod is ordered oldest → newest; used to era-gate "Industrial"/"Colonial" below
// (docs/plan/modern-urban-water-treatment-and-governance.md — modernization-born cultures
// should never appear on an earlyMedieval map). Unset periods count as earlyMedieval.
function isPeriodAtLeast(period: string | undefined, threshold: HistoricalPeriod): boolean {
  return historicalPeriodIndex(period ?? "earlyMedieval") >= historicalPeriodIndex(threshold);
}

/** Sets the culture type from the cell of the culture center. The order of the checks is the order of the draws. */
export function defineCultureType(world: WorldContext, pack: PackedGraph, i: number): CultureType {
  const { biomesData } = world;
  const { cells } = pack;
  const biomeCode = cells.biomeCode[i];
  // The map's values (docs/plan/options-sections.md §12): generation writes the request first.
  const options = world.options;
  const period = options.historicalPeriod;
  // Debug/override generation option (optionsState.ts's `forceIndustrialCultures` doc comment,
  // docs/plan/modern-urban-water-treatment-and-governance.md §19): unconditionally short-
  // circuits every other branch below, including the hard terrain gates (Nomadic/Highland/
  // Lake) — this is a deliberate blunt override for guaranteeing Industrial-culture nations
  // exist on a map (and with them, the water/sewer infrastructure their modernizationAffinity
  // seeds), not a probability nudge like Industrial's own branch further down.
  if (options.forceIndustrialCultures) return "Industrial";
  // Grassland/savanna historically defined Nomadic centers; desert cells split off to
  // "Desert" below instead — both used to share the biome's "nomadic" tag, which forced
  // every desert cell into steppe-pastoralist behavior even one that sits on a river or
  // harbor (see the Desert branch, checked after Naval/River get first claim on those cells).
  if (
    cells.h[i] < 70 &&
    isNomadicBiome(biomesData, biomeCode) &&
    !isDesertBiome(biomesData, biomeCode) &&
    !isForestBiome(biomesData, biomeCode)
  )
    return "Nomadic";
  if (cells.h[i] > 50) return "Highland"; // no penalty for hills and mountains, high for other elevations
  const f = pack.features[cells.f[cells.haven[i]]]; // opposite feature
  if (f.type === "lake" && f.cells > 5) return "Lake"; // low water cross penalty and high for growth not along coastline

  // Colonial: a seaborne or overland settler culture claiming frontier land, only once the
  // era and settlement pattern actually model colonization (docs/plan/modern-urban-water-
  // treatment-and-governance.md §5.4's "transplanted modernization" archetype). Checked before Naval so
  // a colonial landing site doesn't just get folded into the generic seafaring-trade culture.
  if (options.initialSettlementPattern === "frontier" && isPeriodAtLeast(period, "ageOfExploration")) {
    const isCoastalHaven = Boolean(cells.harbor[i]) && f.type !== "lake";
    const canLandHere = options.frontierStartMode === "seaborne" ? isCoastalHaven : true;
    if (canLandHere && P(0.35)) return "Colonial";
  }

  // Industrial: an era-gated factory/mill-town culture that competes with Naval/River/Generic
  // for the same lowland cells once the world is late enough (docs/plan/modern-urban-water-
  // treatment-and-governance.md's highest modernizationAffinity archetype) — real industrial
  // revolutions grew out of river and port towns, they didn't avoid them. Excluded from
  // desert/wetland so it never steals a Desert/Marsh cell below.
  if (
    isPeriodAtLeast(period, "steamEra") &&
    !isDesertBiome(biomesData, biomeCode) &&
    !isWetlandBiome(biomesData, biomeCode) &&
    P(0.25)
  )
    return "Industrial";

  if (
    (cells.harbor[i] && f.type !== "lake" && P(0.1)) ||
    (cells.harbor[i] === 1 && P(0.6)) ||
    (pack.features[cells.f[i]].group === "isle" && P(0.4))
  )
    return "Naval"; // low water cross penalty and high for non-along-coastline growth
  if (cells.r[i] && cells.fl[i] > 100) return "River"; // no River cross penalty, penalty for non-River growth
  // Desert: arid oasis/caravan settlement — whatever desert-biome cells Naval/River above
  // didn't already claim as a coastal or riverine desert city (e.g. a Nile- or Red-Sea-style
  // settlement, which should read as River/Naval, not caravan-trade Desert).
  if (isDesertBiome(biomesData, biomeCode)) return "Desert";
  // Marsh: coastal/river-mouth delta and polder farmers, distinct from the inland swamp
  // foragers the Hunting branch below still covers.
  if (isWetlandBiome(biomesData, biomeCode) && cells.t[i] <= 2) return "Marsh";
  // Hunting: savanna, rainforests, taiga, tundra, wetland — non-arable frontier biomes
  if (
    cells.t[i] > 2 &&
    (isForestBiome(biomesData, biomeCode) ||
      isWetlandBiome(biomesData, biomeCode) ||
      biomesData.keys[biomeCode] === "savanna" ||
      biomesData.keys[biomeCode] === "tundra")
  )
    return "Hunting";
  return "Generic";
}

/** How strongly a culture spreads: its type's base with a random share from the size variety. */
export function defineCultureExpansionism(type: string): number {
  let base = 1; // Generic
  if (type === "Lake") base = 0.8;
  else if (type === "Naval") base = 1.5;
  else if (type === "River") base = 0.9;
  else if (type === "Nomadic") base = 1.5;
  else if (type === "Hunting") base = 0.7;
  else if (type === "Highland") base = 1.2;
  else if (type === "Desert")
    base = 1.1; // caravan trade networks extend reach beyond a settled culture's usual pace
  else if (type === "Marsh")
    base = 0.75; // dense but geographically hemmed in by flood/drainage limits
  else if (type === "Industrial")
    base = 1.3; // industrial-era economic growth drives fast annexation
  else if (type === "Colonial") base = 1.4; // aggressive claiming of "unclaimed" frontier land
  return rn(((Math.random() * generationRequestStore.getState().sizeVariety) / 2 + 1) * base, 1);
}
