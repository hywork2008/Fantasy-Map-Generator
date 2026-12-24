import { MINING_WORKS, type MiningWorksKind } from "@/buildings/medieval/miningWorksProfile";
import type { BurgSiteEconomy } from "@/city-editor/types/contracts/burgSiteEconomy";

/** What a mining town lives by (docs/plan/ce-meshless-mining-town.md §4): the crews, in real people at full staffing,
 * that its mines and its furnaces take. */
export interface MiningTownProgramme {
  mineCrew: number;
  smelterCrew: number;
}

/** People a mining town holds for each hand of its crews, as FMG founds it (`MINING_TOWN_PEOPLE_PER_MINER`). */
const PEOPLE_PER_HAND = 2;
/** The mines' share of the crews without an economy: 6,400 of the 11,070 hands of FMG's eight measured mining towns
 * (docs/analytics/mining-town-workers-20261222.md §3.1). */
const MINE_CREW_SHARE = 0.58;
/** The adults of a mining town: no more of its own people can work (the same record, §3.1). */
const ADULT_SHARE = 0.67;

/** Hands of one yard over all its shifts, and the part of its crew that works there. Provisional model values: no
 * reliable count per yard was found (plan §2). */
const SHAFT_CREW_SHARE = 0.75;
const HANDS = { shaft: 45, dressing: 30, smelting: 40 } as const;
/** Smelting houses one charcoal barn supplies. */
const SMELTERS_PER_BARN = 2;

/** The works in the order they are asked for. */
export const MINING_WORK_KINDS = ["smelting", "shaft", "dressing", "charcoal"] as const;
export type MiningWorkKind = (typeof MINING_WORK_KINDS)[number];
export const MINING_WORK_MODELS: Record<MiningWorkKind, MiningWorksKind> = {
  shaft: "shaft-whim",
  dressing: "ore-dressing",
  smelting: "smelting-house",
  charcoal: "charcoal-barn"
};
/** The largest yard, which every plot of the works holds. */
export const MINING_YARD = {
  width: Math.max(...Object.values(MINING_WORKS).map(m => m.width)),
  depth: Math.max(...Object.values(MINING_WORKS).map(m => m.depth))
};

/** The programme of a mining town of `population`: FMG's crews where its economy gives them, else the town's own people. */
export function miningTownProgramme(
  population: number,
  economy?: Pick<BurgSiteEconomy, "mining">
): MiningTownProgramme {
  const crew = (sites: readonly { crewPeople: number }[] | undefined) =>
      (sites ?? []).reduce((n, s) => n + Math.max(0, s.crewPeople), 0),
    mine = crew(economy?.mining?.mines),
    smelter = crew(economy?.mining?.smelters),
    total = mine + smelter;
  if (!(total > 0)) {
    const hands = population / PEOPLE_PER_HAND;
    return { mineCrew: hands * MINE_CREW_SHARE, smelterCrew: hands * (1 - MINE_CREW_SHARE) };
  }
  const scale = Math.min(1, (population * ADULT_SHARE) / total);
  return { mineCrew: mine * scale, smelterCrew: smelter * scale };
}

/** How many of each works the crews need, at least one of each. */
export function miningWorkCounts(programme: MiningTownProgramme): Record<MiningWorkKind, number> {
  const count = (hands: number, per: number) => Math.max(1, Math.round(hands / per)),
    smelting = count(programme.smelterCrew, HANDS.smelting);
  return {
    shaft: count(programme.mineCrew * SHAFT_CREW_SHARE, HANDS.shaft),
    dressing: count(programme.mineCrew * (1 - SHAFT_CREW_SHARE), HANDS.dressing),
    smelting,
    charcoal: Math.ceil(smelting / SMELTERS_PER_BARN)
  };
}

/**
 * A trade's practitioners in a mining town against a common town's, by its pool in `occupations.csv` (plan §4.2). Three
 * adults in four work at the mines and furnaces, so the crafts that sell beyond the town are missing, and the trades
 * that feed the miners and keep their tools, ropes and lamps remain. Provisional model values.
 */
const TRADE_FACTORS: Record<string, number> = {
  smithing: 3,
  chandlery: 2,
  ropemaking: 2,
  cooperage: 1.5,
  saddlery: 1.5,
  baking: 1,
  brewing: 1,
  butchery: 1,
  milling: 1,
  shoemaking: 0.8,
  leatherGoods: 0.8,
  tailoring: 0.5,
  joinery: 0.5,
  pottery: 0.5,
  limeAndTile: 0.5,
  tanning: 0.4,
  fishmongery: 0.4,
  metalwares: 0.4,
  weaving: 0.2
};
export const miningTradeFactor = (pool: string) => TRADE_FACTORS[pool] ?? 0;

/** The guild whose hall a mining town keeps: the miners' and smelters' own. */
export const MINING_GUILD_DOMAIN = "metallurgy";
