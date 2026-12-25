import type { WorldContext } from "@/context/worldContext";
import { getRaceById } from "@/data/races";
import type { Burg } from "@/types/models";
import { getSettlementBaseSize } from "../settlementSuitability";

/**
 * How many domestic hubs a capital's paved roads reach. Rome paved some 80,000 km of roads that
 * tied provincial towns to the capital, far denser than the medieval norm; late antiquity still
 * had most of them (docs/plan/classical-antiquity-historical-period.md §5.2).
 */
export function domesticRoadHubPolicy(period: string | undefined): { maxHubs: number; perSqrt: number } {
  if (period === "classicalAntiquity") return { maxHubs: 8, perSqrt: 2 };
  if (period === "lateAntiquity") return { maxHubs: 5, perSqrt: 1.5 };
  return { maxHubs: 3, perSqrt: 1 };
}

/**
 * State-funded roads join a capital to a deliberately small set of domestic
 * hubs. Ports rank first, then the most populous burgs; this avoids treating
 * every settlement trail as a maintained highway.
 */
export function getDomesticRoadHubs(world: WorldContext, burgs: Burg[]): Burg[] {
  const capital = burgs.find(burg => burg.capital);
  if (!capital) return burgs;

  const baseSize = (burg: Burg): number => {
    if (burg.population !== undefined) return burg.population;
    const { pack, grid } = world;
    const culture = pack.cultures?.[burg.culture ?? pack.cells.culture?.[burg.cell] ?? 0];
    const race = getRaceById(pack.races, culture?.race);
    if (race?.key && race.key !== "human") return Math.max(0, pack.cells.s[burg.cell] ?? 0) / 5;
    return getSettlementBaseSize(pack.cells, burg.cell, grid.cells.temp, grid.cells.prec, pack.features) / 5;
  };
  const candidates = burgs
    .filter(burg => burg !== capital)
    .sort(
      (a, b) =>
        Number(Boolean(b.port)) - Number(Boolean(a.port)) || baseSize(b) - baseSize(a) || (a.i ?? 0) - (b.i ?? 0)
    );
  const { maxHubs, perSqrt } = domesticRoadHubPolicy(world.options?.historicalPeriod);
  const hubCount = Math.min(maxHubs, Math.max(1, Math.floor(perSqrt * Math.sqrt(candidates.length))));
  return [capital, ...candidates.slice(0, hubCount)];
}
