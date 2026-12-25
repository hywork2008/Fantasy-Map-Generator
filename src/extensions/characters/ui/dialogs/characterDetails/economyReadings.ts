import { getApi } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { CRAFT_SKILL_DOMAINS } from "./craftSkillCatalog";

// Economy's `markets` no longer augments PackedGraph's type (see
// src/extensions/economy/types.ts); read it structurally instead of importing Economy.
type EconomyMarketSnapshot = Readonly<{ i: number; centerBurgId: number; name?: string }>;

export type EconomyGoodSnapshot = Readonly<{ i: number; name: string; icon: string; unit: string }>;

type EconomyInventoryCostBasisSnapshot = Readonly<{
  characterId: number;
  goodId: number;
  units: number;
  averageUnitCost: number;
}>;

type CharacterInventoryRow = Readonly<{
  goodId: number;
  goodName: string;
  goodIcon: string;
  unit: string;
  units: number;
  averageUnitCost: number | null;
}>;

type CraftTechniqueLeadSnapshot = Readonly<{
  technique: string;
  progress: number;
}>;

export type CraftSkillSnapshot = Readonly<{
  characterId: number;
  domain: string;
  proficiency: number;
  aptitude: string;
  techniques: readonly string[];
  lastPracticedYear?: number;
  reconstructionLeads?: readonly CraftTechniqueLeadSnapshot[];
}>;

export function getEconomyMarkets(pack: unknown): readonly EconomyMarketSnapshot[] {
  const markets = (pack as Record<string, unknown>).markets;
  return Array.isArray(markets) ? (markets as EconomyMarketSnapshot[]) : [];
}

function isEconomyGood(value: unknown): value is EconomyGoodSnapshot {
  if (!value || typeof value !== "object") return false;
  const good = value as Record<string, unknown>;
  return (
    typeof good.i === "number" &&
    typeof good.name === "string" &&
    typeof good.icon === "string" &&
    typeof good.unit === "string"
  );
}

function isInventoryCostBasis(value: unknown): value is EconomyInventoryCostBasisSnapshot {
  if (!value || typeof value !== "object") return false;
  const basis = value as Record<string, unknown>;
  return (
    typeof basis.characterId === "number" &&
    typeof basis.goodId === "number" &&
    typeof basis.units === "number" &&
    typeof basis.averageUnitCost === "number"
  );
}

function isCraftTechniqueLead(value: unknown): value is CraftTechniqueLeadSnapshot {
  if (!value || typeof value !== "object") return false;
  const lead = value as Record<string, unknown>;
  return typeof lead.technique === "string" && typeof lead.progress === "number";
}

function isCraftSkill(value: unknown): value is CraftSkillSnapshot {
  if (!value || typeof value !== "object") return false;
  const skill = value as Record<string, unknown>;
  return (
    typeof skill.characterId === "number" &&
    typeof skill.domain === "string" &&
    typeof skill.proficiency === "number" &&
    typeof skill.aptitude === "string" &&
    Array.isArray(skill.techniques) &&
    skill.techniques.every(technique => typeof technique === "string") &&
    (skill.lastPracticedYear === undefined || typeof skill.lastPracticedYear === "number") &&
    (skill.reconstructionLeads === undefined ||
      (Array.isArray(skill.reconstructionLeads) && skill.reconstructionLeads.every(isCraftTechniqueLead)))
  );
}

/** Reads Economy-owned practical skills without coupling Characters to the Economy module graph. */
export function getEconomyCraftSkills(characterId: number): CraftSkillSnapshot[] {
  const economy = getApi().simulationContext?.extensions?.economy;
  if (!economy || typeof economy !== "object") return [];
  const skills = (economy as Record<string, unknown>).individualSkills;
  if (!Array.isArray(skills)) return [];
  return skills
    .filter(isCraftSkill)
    .filter(
      skill => skill.characterId === characterId && (CRAFT_SKILL_DOMAINS as readonly string[]).includes(skill.domain)
    );
}

export function getEconomyInventoryRows(character: Character): CharacterInventoryRow[] {
  const economy = getApi().simulationContext?.extensions?.economy;
  if (!economy || typeof economy !== "object" || !character.inventory) return [];
  const slice = economy as Record<string, unknown>;
  const goods = Array.isArray(slice.goods) ? slice.goods.filter(isEconomyGood) : [];
  const costs = Array.isArray(slice.characterInventoryCostBases)
    ? slice.characterInventoryCostBases.filter(isInventoryCostBasis)
    : [];
  const goodById = new Map(goods.map(good => [good.i, good]));
  const costByGoodId = new Map(costs.filter(cost => cost.characterId === character.i).map(cost => [cost.goodId, cost]));

  return Object.entries(character.inventory)
    .map(([goodIdString, units]) => {
      const goodId = Number(goodIdString);
      const good = goodById.get(goodId);
      const cost = costByGoodId.get(goodId);
      return {
        goodId,
        goodName: good?.name ?? `Good ${goodId}`,
        goodIcon: good?.icon ?? "good-unknown",
        unit: good?.unit ?? "",
        units,
        averageUnitCost: cost && cost.units + 1e-7 >= units ? cost.averageUnitCost : null
      };
    })
    .filter(row => row.units > 0)
    .sort((left, right) => left.goodName.localeCompare(right.goodName));
}

/** Goods by id: Economy's catalog, or the one of an older save. */
export function readGoodsById(pack: unknown): Map<number, EconomyGoodSnapshot> {
  return new Map(readGoodsCatalog(pack).map(good => [good.i, good]));
}

function readGoodsCatalog(pack: unknown): EconomyGoodSnapshot[] {
  const economy = getApi().simulationContext?.extensions?.economy;
  const slice = economy && typeof economy === "object" ? (economy as Record<string, unknown>) : null;
  const goods = Array.isArray(slice?.goods) ? slice.goods.filter(isEconomyGood) : [];
  if (goods.length) return goods;
  const packGoods = (pack as { goods?: unknown }).goods;
  return Array.isArray(packGoods) ? packGoods.filter(isEconomyGood) : [];
}
