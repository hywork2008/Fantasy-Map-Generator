import { applyCharacterBackstory, seedRelationsWithPeers } from "@/extensions/characters/backstoryProfile";
import { isOnDemandRosterEnabled, nextCharacterId } from "@/extensions/characters/charactersContext";
import type { Character, CharacterRole, CharacterSkills } from "@/extensions/characters/characterTypes";
import { finalizeCharacterSocietyForPeer } from "@/extensions/characters/finalizeCharacterSociety";
import { createPerson } from "@/extensions/characters/personFactory";
import {
  getBurgMarketLedgers,
  getMarkets,
  getMerchantOrganizations,
  getWorldContext,
  setMerchantOrganizations
} from "@/extensions/economy/economyContext";
import { simulationContext } from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import { rand, rn } from "@/extensions/hostUtils";
import { pow } from "@/simulation/deterministicMath";
import { getMarketSettings } from "@/simulation/marketSettings";
import { rollBalancedEconomyGender } from "./economyCharacterGender";
import type { Good } from "./goodsGeneratorTypes";
import { isLongDistanceTradeEnabled } from "./longDistanceTradeSettings";
import { isHighValueTradeGood } from "./luxuryTiers";
import type { Market } from "./marketTypes";
import { housesPresentIn } from "./merchantIntelligence";
import type { MerchantOrganization, MerchantOrganizationScale } from "./merchantOrganizationsTypes";
import { isMetalGood } from "./metalGoods";
import { resolveBurgCulture } from "./resolveBurgCulture";
import type { MarketReachRefusal } from "./tradeStageObserver";

export type { MerchantOrganization, MerchantOrganizationScale } from "./merchantOrganizationsTypes";

const LOCAL_TRADE_RANGE_KM = 120;
const REGIONAL_TRADE_RANGE_KM = 260;
const MAJOR_HOME_GROUND_RADIUS_KM = 400;
const URBAN_POPULATION_THRESHOLD = 30;
const SMALL_RURAL_POPULATION_THRESHOLD = 10;
/** Goods carried as `cargo.wool` (see isMarketTradePermitted). */
export const VILLAGE_LIMIT_FREE_WOOL_GOODS: ReadonlySet<string> = new Set(["Wool", "Wool Cloth", "Wool Blankets"]);

/** The wool flags of a good's cargo (`wool`, `cloth`), for every caller of isMarketTradePermitted. */
export function getWoolTradeCargo(goodName: string): Pick<TradeCargo, "wool" | "cloth"> {
  return { wool: VILLAGE_LIMIT_FREE_WOOL_GOODS.has(goodName), cloth: goodName === "Wool Cloth" };
}
/** What a good is as cargo, as far as it changes a house's reach: the same for every caller of isMarketTradePermitted. */
export function getTradeCargo(
  good: Pick<Good, "i" | "name" | "tags" | "recipes" | "demandCoverage" | "value">
): TradeCargo {
  return { metal: isMetalGood(good), ...getWoolTradeCargo(good.name), highValue: isHighValueTradeGood(good) };
}
/** Temporary hard-coded switch until the generation options expose this setting. */
export const MERCHANT_ORGANIZATION_STAFF_ENABLED = false;

/**
 * Day cap of a great house for high-value cargo with `fmg-long-distance-trade` on: Datini's letters
 * took 30–45 days from Palma to Florence; a round trip with time waiting for cargo is about twice
 * that (docs/plan/long-distance-merchant-reach-capital.md §4.2).
 */
export const HIGH_VALUE_MAX_TRADE_DAYS = 90;

/** What is carried, as far as it changes a house's reach. */
export interface TradeCargo {
  /**
   * Ore, ingots and the wares made of metal alone (isMetalGood): not held to the village limit
   * (farm-labour-calibration.md §17; wares: docs/plan/iron-supply.md §25), and a great house carries them up to
   * `metalMaxTradeDays`: Swedish and Basque iron went 1,000–2,500 km by sea to England and Flanders in the 14th
   * century (iron-supply.md §24). Metal rusts but does not rot.
   */
  metal?: boolean;
  /** Raw wool, wool cloth and blankets: not held to the village limit (wardrobe-fibre-mix.md §10, wool-cloth-village-trade.md). */
  wool?: boolean;
  /** Staple grain: not held to the village limit unless `grainVillageLimit` is "held" (grain-price-integration.md §10). */
  grain?: boolean;
  /** Luxuries and other high-value goods: a longer day cap (§4.2). */
  highValue?: boolean;
  /**
   * Ordinary wool cloth: a great house carries it up to `woolClothMaxTradeDays`. Cheap northern
   * cloth went 1,000–3,000 km to Florence, Castile and the Levant c.1300 (docs/plan/wool-cloth-village-trade.md §7).
   */
  cloth?: boolean;
}

export const MERCHANT_ORGANIZATION_ROLE_SOURCE = "economy";
export const MERCHANT_ORGANIZATION_HEAD_ROLE_KIND = "merchantOrganizationHead";
export const MERCHANT_ORGANIZATION_SECRETARY_ROLE_KIND = "merchantOrganizationSecretary";
export const MERCHANT_ORGANIZATION_BODYGUARD_ROLE_KIND = "merchantOrganizationBodyguard";
export const MERCHANT_ORGANIZATION_EXECUTIVE_ROLE_KIND = "merchantOrganizationExecutive";
const MERCHANT_ORGANIZATION_AGENT_ROLE_KIND = "merchantOrganizationAgent";

const MERCHANT_ORGANIZATION_ROLE_KINDS = new Set([
  MERCHANT_ORGANIZATION_HEAD_ROLE_KIND,
  MERCHANT_ORGANIZATION_SECRETARY_ROLE_KIND,
  MERCHANT_ORGANIZATION_BODYGUARD_ROLE_KIND,
  MERCHANT_ORGANIZATION_EXECUTIVE_ROLE_KIND,
  MERCHANT_ORGANIZATION_AGENT_ROLE_KIND
]);

interface MarketOrganizationProfile {
  burg: Burg;
  market: Market;
  memberCharacterIds: number[];
}

interface MerchantOrganizationLedger {
  burgId: number;
  marketId: number;
  merchants: {
    characterId: number;
    revenue: number;
    share: number;
    organizationId?: number;
  }[];
}

export function syncMerchantOrganizations(
  ledgers: MerchantOrganizationLedger[] = getBurgMarketLedgers(),
  markets: Market[] = getMarkets()
): void {
  const { pack } = getWorldContext();
  const profiles: MarketOrganizationProfile[] = [];
  for (const market of markets) {
    const burg = pack.burgs[market.centerBurgId] as Burg | undefined;
    const manager = getCharacter(market.managerCharacterId);
    if (!burg || (!manager && !isOnDemandRosterEnabled())) continue;

    const memberCharacterIds = uniqueCharacterIds([
      manager?.i,
      ...(market.rivalCharacterIds ?? []).filter(characterId => Boolean(getCharacter(characterId)))
    ]);
    profiles.push({ burg, market, memberCharacterIds });
  }

  const prior = isOnDemandRosterEnabled() ? getMerchantOrganizations() : [];
  let nextId = prior.reduce((max, o) => Math.max(max, o.i), 0) + 1;
  const organizations: MerchantOrganization[] = [];
  for (const profile of profiles) {
    const previous = prior.find(o => o.homeMarketId === profile.market.i);
    const organization: MerchantOrganization = {
      ...previous,
      i: isOnDemandRosterEnabled() ? (previous?.i ?? nextId++) : organizations.length + 1,
      name: getOrganizationName(profile.market.managerCharacterId ?? 0, profile.burg, "major"),
      scale: "major",
      homeBurgId: profile.burg.i ?? profile.market.centerBurgId,
      homeMarketId: profile.market.i,
      homeStateId: profile.burg.state ?? 0,
      chairpersonCharacterId: previous?.chairpersonCharacterId || profile.market.managerCharacterId || 0,
      memberCharacterIds: uniqueCharacterIds([...profile.memberCharacterIds, ...(previous?.memberCharacterIds ?? [])]),
      tradeRangeKm: getTradeRangeKm("major"),
      urbanPreference: getUrbanPreference("major"),
      ruralFocus: getRuralFocus("major")
    };

    organizations.push(organization);
    for (const ledger of ledgers) {
      if (ledger.marketId !== organization.homeMarketId) continue;
      for (const merchant of ledger.merchants) merchant.organizationId = organization.i;
    }
  }

  assignParentOrganizations(organizations);
  syncMerchantOrganizationCharacters(organizations);
  setMerchantOrganizations(organizations);
}

export function clearMerchantOrganizations(): void {
  setMerchantOrganizations([]);
  clearMerchantOrganizationRoles();
}

/**
 * Merchant organizations limit trade by travelling time, not a map-wide kilometre cap. The
 * remaining kilometre ranges describe each organization's home-ground reach only.
 */
/**
 * `cargo.metal`: ore, ingots and metal wares. A great house did not trade with a remote village, except where the
 * village had a mine: the Fugger at Schwaz, the Hanse at Falun's copper; metal wares follow (iron-supply.md §25).
 * Metal still keeps the house's reach and home ground, but not the village limit
 * (docs/plan/farm-labour-calibration.md §17).
 * `cargo.wool`: raw wool. Italian and Flemish houses bought the clip of monasteries and sheep
 * country directly, however small the place (docs/plan/wardrobe-fibre-mix.md §10). Wool cloth and
 * blankets likewise: cloth was bought where it was woven and sold at fairs and by chapmen down to
 * the villages (docs/plan/wool-cloth-village-trade.md).
 */
export function isMarketTradePermitted(
  source: Market,
  target: Market,
  durationDays: number,
  cargo: TradeCargo = {}
): boolean {
  // A market winding down to be dissolved takes no new trade (market-founding-viability.md §3.2).
  if (source.dissolving || target.dissolving) return false;
  const organizations = getMerchantOrganizations();
  if (!organizations.length) return true;

  const reach = getReachRules(source, target);
  return organizations.some(
    organization => organizationTradeRefusal(organization, source, target, durationDays, cargo, reach) === null
  );
}

export function getOrganizationMaxTradeDays(scale: MerchantOrganizationScale): number {
  const settings = getMarketSettings();
  if (scale === "local") return settings.localHouseMaxTradeDays;
  if (scale === "regional") return settings.regionalHouseMaxTradeDays;
  return settings.majorHouseMaxTradeDays;
}

/** The longest journey a house of `scale` undertakes for this cargo. */
export function getOrganizationMaxTradeDaysFor(
  scale: MerchantOrganizationScale,
  cargo: TradeCargo,
  longDistanceTrade = isLongDistanceTradeEnabled()
): number {
  if (longDistanceTrade && scale === "major" && cargo.highValue) return HIGH_VALUE_MAX_TRADE_DAYS;
  const days = getOrganizationMaxTradeDays(scale);
  if (scale === "major" && cargo.cloth) return Math.max(days, getMarketSettings().woolClothMaxTradeDays);
  if (scale === "major" && cargo.metal) return Math.max(days, getMarketSettings().metalMaxTradeDays);
  return days;
}

interface ReachRules {
  longDistanceTrade: boolean;
  /** Homes of the houses with agents at both ends (only read with `longDistanceTrade` on). */
  housesAtBothEnds: () => ReadonlySet<number>;
}

function getReachRules(source: Market, target: Market): ReachRules {
  let houses: Set<number> | null = null;
  return {
    longDistanceTrade: isLongDistanceTradeEnabled(),
    housesAtBothEnds: () => (houses ??= new Set(housesPresentIn(source.i, target.i)))
  };
}

/** Gates in the order they are checked; a later gate means the house came closer to trading. */
const REFUSAL_ORDER: readonly MarketReachRefusal[] = [
  "tooFar",
  "outsideHomeGround",
  "noCenter",
  "smallVillage",
  "localScale"
];

function organizationTradeRefusal(
  organization: MerchantOrganization,
  source: Market,
  target: Market,
  durationDays: number,
  cargo: TradeCargo,
  reach: ReachRules
): MarketReachRefusal | null {
  if (durationDays > getOrganizationMaxTradeDaysFor(organization.scale, cargo, reach.longDistanceTrade))
    return "tooFar";
  if (!isInHomeGround(organization, source, target, reach)) return "outsideHomeGround";

  const sourceBurg = getMarketCenter(source);
  const targetBurg = getMarketCenter(target);
  if (!sourceBurg || !targetBurg) return "noCenter";

  const sourcePopulation = sourceBurg.population ?? 0;
  const targetPopulation = targetBurg.population ?? 0;
  const hasHomeEndpoint = source.i === organization.homeMarketId || target.i === organization.homeMarketId;

  if (organization.scale === "local") {
    const bothUrban = sourcePopulation >= URBAN_POPULATION_THRESHOLD && targetPopulation >= URBAN_POPULATION_THRESHOLD;
    return !bothUrban || hasHomeEndpoint ? null : "localScale";
  }

  if (organization.scale === "major") {
    if (cargo.metal || cargo.wool) return null;
    if (cargo.grain && getMarketSettings().grainVillageLimit === "exempt") return null;
    const hasTinyRuralEndpoint =
      sourcePopulation < SMALL_RURAL_POPULATION_THRESHOLD || targetPopulation < SMALL_RURAL_POPULATION_THRESHOLD;
    if (!hasTinyRuralEndpoint || durationDays <= getOrganizationMaxTradeDays("local")) return null;
    // The village limit kept great houses from sending caravans to remote villages, not from
    // dealing in high-value goods through an agent of their own there (§4.1).
    if (reach.longDistanceTrade && cargo.highValue && reach.housesAtBothEnds().has(organization.homeMarketId))
      return null;
    return "smallVillage";
  }

  return null;
}

/**
 * Why `isMarketTradePermitted` refuses a pair: the gate of the house that came closest
 * (diagnostics, docs/plan/long-distance-merchant-reach-capital.md R0). Null when it is permitted.
 */
export function explainMarketTradeRefusal(
  source: Market,
  target: Market,
  durationDays: number,
  cargo: TradeCargo = {}
): MarketReachRefusal | null {
  let closest = -1;
  const reach = getReachRules(source, target);
  for (const organization of getMerchantOrganizations()) {
    const refusal = organizationTradeRefusal(organization, source, target, durationDays, cargo, reach);
    if (refusal === null) return null;
    closest = Math.max(closest, REFUSAL_ORDER.indexOf(refusal));
  }
  return closest < 0 ? null : REFUSAL_ORDER[closest];
}

/**
 * With `fmg-long-distance-trade` on, a house with agents at both ends trades there however far
 * from home: Datini's branches at Barcelona and Valencia traded with each other (§4.1).
 */
function isInHomeGround(
  organization: MerchantOrganization,
  source: Market,
  target: Market,
  reach: ReachRules
): boolean {
  if (source.i === organization.homeMarketId || target.i === organization.homeMarketId) return true;
  if (reach.longDistanceTrade && reach.housesAtBothEnds().has(organization.homeMarketId)) return true;

  const sourceBurg = getMarketCenter(source);
  const targetBurg = getMarketCenter(target);
  if (!sourceBurg || !targetBurg) return false;

  if (
    organization.homeStateId &&
    (sourceBurg.state === organization.homeStateId || targetBurg.state === organization.homeStateId)
  ) {
    return true;
  }

  const homeBurg = getWorldContext().pack.burgs[organization.homeBurgId] as Burg | undefined;
  if (!homeBurg) return false;

  return (
    toKm(getStraightLineApproximation(homeBurg, sourceBurg)) <= organization.tradeRangeKm ||
    toKm(getStraightLineApproximation(homeBurg, targetBurg)) <= organization.tradeRangeKm
  );
}

function assignParentOrganizations(organizations: MerchantOrganization[]): void {
  const majorByMarketId = new Map<number, MerchantOrganization>();
  for (const organization of organizations) {
    if (organization.scale === "major") majorByMarketId.set(organization.homeMarketId, organization);
  }

  for (const organization of organizations) {
    if (organization.scale === "major") continue;
    const parent = majorByMarketId.get(organization.homeMarketId);
    if (!parent || parent.i === organization.i) continue;

    organization.parentOrganizationId = parent.i;
    parent.childOrganizationIds ??= [];
    parent.childOrganizationIds.push(organization.i);
  }
}

function syncMerchantOrganizationCharacters(organizations: MerchantOrganization[]): void {
  const { pack } = getWorldContext();
  pack.characters ??= [];

  const activeRoleKeys = new Set<string>();

  for (const organization of organizations) {
    const chairperson = getCharacter(organization.chairpersonCharacterId);
    if (chairperson) {
      ensureOrganizationRole(chairperson, organization, MERCHANT_ORGANIZATION_HEAD_ROLE_KIND, "Merchant Company Head");
      activeRoleKeys.add(getRoleKey(chairperson.i, MERCHANT_ORGANIZATION_HEAD_ROLE_KIND, organization.i));
    }

    if (isOnDemandRosterEnabled()) continue;

    if (!MERCHANT_ORGANIZATION_STAFF_ENABLED) {
      delete organization.secretaryCharacterId;
      delete organization.bodyguardCharacterId;
      delete organization.executiveCharacterIds;
      organization.memberCharacterIds = uniqueCharacterIds([
        ...organization.memberCharacterIds,
        organization.chairpersonCharacterId
      ]);
      continue;
    }

    const secretary = ensureOrganizationStaff(
      organization,
      MERCHANT_ORGANIZATION_SECRETARY_ROLE_KIND,
      "Merchant Company Secretary",
      "stewardship",
      organization.homeBurgId,
      activeRoleKeys
    );
    organization.secretaryCharacterId = secretary.i;

    const bodyguard = ensureOrganizationStaff(
      organization,
      MERCHANT_ORGANIZATION_BODYGUARD_ROLE_KIND,
      "Merchant Company Bodyguard",
      "prowess",
      organization.homeBurgId,
      activeRoleKeys
    );
    organization.bodyguardCharacterId = bodyguard.i;

    const servedBurgIds = getWorldContext()
      .pack.burgs.filter((burg): burg is Burg => Boolean(burg?.i && burg.market === organization.homeMarketId))
      .map(burg => burg.i!);
    const branchCount = getBranchStaffCount(servedBurgIds.length);

    organization.executiveCharacterIds = syncBranchStaff(
      organization,
      MERCHANT_ORGANIZATION_EXECUTIVE_ROLE_KIND,
      "Merchant Company Executive",
      "stewardship",
      servedBurgIds,
      branchCount,
      activeRoleKeys
    );

    organization.memberCharacterIds = uniqueCharacterIds([
      ...organization.memberCharacterIds,
      organization.chairpersonCharacterId,
      organization.secretaryCharacterId,
      organization.bodyguardCharacterId,
      ...organization.executiveCharacterIds
    ]);
  }

  pruneInactiveOrganizationRoles(activeRoleKeys);
}

function syncBranchStaff(
  organization: MerchantOrganization,
  roleKind: string,
  label: string,
  primarySkill: keyof CharacterSkills,
  servedBurgIds: number[],
  count: number,
  activeRoleKeys: Set<string>
): number[] {
  const ids: number[] = [];
  const fallbackBurgId = organization.homeBurgId;
  const step = Math.max(1, Math.ceil(Math.max(1, servedBurgIds.length) / count));

  for (let index = 0; index < count; index++) {
    const burgId = servedBurgIds[index * step] ?? fallbackBurgId;
    const character = ensureOrganizationStaff(
      organization,
      roleKind,
      label,
      primarySkill,
      burgId,
      activeRoleKeys,
      index
    );
    ids.push(character.i);
  }

  return ids;
}

function ensureOrganizationStaff(
  organization: MerchantOrganization,
  roleKind: string,
  label: string,
  primarySkill: keyof CharacterSkills,
  burgId: number,
  activeRoleKeys: Set<string>,
  ordinal = 0
): Character {
  const existing = getOrganizationRoleHolders(organization.i, roleKind)[ordinal];
  const character = existing ?? createOrganizationStaff(organization, roleKind, label, primarySkill, burgId);
  const created = !existing;

  character.location = burgId;
  const burg = getBurg(burgId);
  character.birthStateId ??= burg?.state ?? organization.homeStateId;
  character.nationalityStateId = burg?.state ?? organization.homeStateId;
  character.state = burg?.state ?? organization.homeStateId;
  if (roleKind === MERCHANT_ORGANIZATION_BODYGUARD_ROLE_KIND) {
    if (created) applyBodyguardProwess(character);
    else if (character.skills.prowess < 60) setProwess(character, 60);
  }
  ensureOrganizationRole(character, organization, roleKind, label, burgId);
  activeRoleKeys.add(getRoleKey(character.i, roleKind, organization.i));

  return character;
}

function createOrganizationStaff(
  organization: MerchantOrganization,
  roleKind: string,
  label: string,
  primarySkill: keyof CharacterSkills,
  burgId: number
): Character {
  const { pack } = getWorldContext();
  pack.characters ??= [];
  const burg = getBurg(burgId);
  const character = createPerson(nextCharacterId(pack.characters), resolveBurgCulture(burg), {
    primarySkill,
    roleClass: "merchant",
    homeStateId: burg?.state ?? organization.homeStateId,
    genderOverride: rollBalancedEconomyGender(pack.characters)
  });

  character.location = burg?.i ?? organization.homeBurgId;
  character.birthStateId = burg?.state ?? organization.homeStateId;
  character.nationalityStateId = burg?.state ?? organization.homeStateId;
  character.roles = [createOrganizationRole(organization, roleKind, label, burg?.i ?? organization.homeBurgId)];
  applyCharacterBackstory(character, {
    roleClass: "merchant",
    homeBurgId: burg?.i ?? organization.homeBurgId,
    birthBurgId: burg?.i ?? organization.homeBurgId,
    capitalBurgId: pack.states?.[character.state]?.capital
  });
  pack.characters.push(character);
  seedRelationsWithPeers(character, pack.characters);
  finalizeCharacterSocietyForPeer(character, pack.characters, {
    stateNames: {},
    currentYear: simulationContext.currentYear
  });

  return character;
}

function ensureOrganizationRole(
  character: Character,
  organization: MerchantOrganization,
  roleKind: string,
  label: string,
  burgId = organization.homeBurgId
): void {
  character.roles ??= [];
  character.roles = character.roles.filter(
    role => !(isMerchantOrganizationRole(role) && role.kind === roleKind && role.organizationId === organization.i)
  );
  character.roles.unshift(createOrganizationRole(organization, roleKind, label, burgId));
}

function createOrganizationRole(
  organization: MerchantOrganization,
  roleKind: string,
  label: string,
  burgId = organization.homeBurgId
): CharacterRole {
  return {
    source: MERCHANT_ORGANIZATION_ROLE_SOURCE,
    kind: roleKind,
    entityType: "burg",
    entityId: burgId,
    label,
    organizationId: organization.i
  };
}

function isMerchantOrganizationRole(role: CharacterRole): boolean {
  return (
    role.source === MERCHANT_ORGANIZATION_ROLE_SOURCE &&
    MERCHANT_ORGANIZATION_ROLE_KINDS.has(role.kind) &&
    role.organizationId !== undefined
  );
}

function getOrganizationRoleHolders(organizationId: number, roleKind: string): Character[] {
  const characters = getWorldContext().pack.characters ?? [];
  return characters.filter(
    character =>
      !character.dead &&
      character.roles?.some(
        role => isMerchantOrganizationRole(role) && role.organizationId === organizationId && role.kind === roleKind
      )
  );
}

function pruneInactiveOrganizationRoles(activeRoleKeys: Set<string>): void {
  const { pack } = getWorldContext();
  if (!pack.characters?.length) return;

  pack.characters = pack.characters.filter(character => {
    if (!character.roles?.some(isMerchantOrganizationRole)) return true;

    character.roles = character.roles.filter(role => {
      if (!isMerchantOrganizationRole(role)) return true;
      return activeRoleKeys.has(getRoleKey(character.i, role.kind, role.organizationId));
    });
    if (character.roles.length === 0) delete character.roles;

    return character.titles.length > 0 || Boolean(character.roles?.length);
  });
}

function clearMerchantOrganizationRoles(): void {
  const { pack } = getWorldContext();
  if (!pack.characters?.length) return;

  pack.characters = pack.characters.filter(character => {
    if (!character.roles?.some(isMerchantOrganizationRole)) return true;

    character.roles = character.roles.filter(role => !isMerchantOrganizationRole(role));
    if (character.roles.length === 0) delete character.roles;

    return character.titles.length > 0 || Boolean(character.roles?.length);
  });
}

function getRoleKey(characterId: number, roleKind: string, organizationId: number | undefined): string {
  return `${characterId}:${roleKind}:${organizationId ?? 0}`;
}

function getBranchStaffCount(servedBurgCount: number): number {
  return Math.max(1, Math.ceil(Math.max(1, servedBurgCount) / rand(3, 6)));
}

function applyBodyguardProwess(character: Character): void {
  setProwess(character, Math.floor(60 + pow(Math.random(), 2.4) * 41));
}

function setProwess(character: Character, value: number): void {
  character.skills.prowess = value;
  if (character.abilityProfile?.presetId === "ck3e") {
    character.abilityProfile.values.prowess = character.skills.prowess;
  }
}

function uniqueCharacterIds(ids: (number | undefined)[]): number[] {
  return [...new Set(ids.filter((id): id is number => id !== undefined))];
}

function getBurg(burgId: number): Burg | undefined {
  return getWorldContext().pack.burgs[burgId] as Burg | undefined;
}

function getTradeRangeKm(scale: MerchantOrganizationScale): number {
  if (scale === "major") return MAJOR_HOME_GROUND_RADIUS_KM;
  if (scale === "regional") return REGIONAL_TRADE_RANGE_KM;
  return LOCAL_TRADE_RANGE_KM;
}

function getUrbanPreference(scale: MerchantOrganizationScale): number {
  if (scale === "major") return 0.8;
  if (scale === "regional") return 0.5;
  return 0.2;
}

function getRuralFocus(scale: MerchantOrganizationScale): number {
  if (scale === "major") return 0.1;
  if (scale === "regional") return 0.35;
  return 0.7;
}

function getOrganizationName(characterId: number, burg: Burg, scale: MerchantOrganizationScale): string {
  const character = getCharacter(characterId);
  const baseName = character?.name ?? burg.name ?? `Burg ${burg.i}`;
  if (scale === "major") return `${baseName} Company`;
  if (scale === "regional") return `${baseName} House`;
  return `${baseName} Traders`;
}

function getCharacter(characterId: number | undefined): Character | undefined {
  if (characterId === undefined) return undefined;
  return getWorldContext().pack.characters?.find(character => character.i === characterId && !character.dead);
}

function getMarketCenter(market: Market): Burg | undefined {
  return getWorldContext().pack.burgs[market.centerBurgId] as Burg | undefined;
}

function getStraightLineApproximation(source: { x: number; y: number }, target: { x: number; y: number }): number {
  const dx = Math.abs(source.x - target.x);
  const dy = Math.abs(source.y - target.y);
  return dx > dy ? dx + 0.414 * dy : dy + 0.414 * dx;
}

function toKm(distanceMapUnits: number): number {
  return rn(distanceMapUnits * (getWorldContext().distanceScale || 1), 2);
}
