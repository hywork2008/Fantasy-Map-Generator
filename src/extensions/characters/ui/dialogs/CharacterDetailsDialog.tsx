import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { dnd5ePreset, getDnd5eAbilityModifier } from "@/extensions/characters/abilityPresets";
import { attractiveness, resolveAttractivenessObserver } from "@/extensions/characters/appearance";
import {
  ARCANE_CALAMITY_MIN,
  arcaneBand,
  arcaneRangeMeters,
  lifetimeCalamityBudget,
  resolveRaceSupernatural
} from "@/extensions/characters/arcane";
import {
  backstoryDetailRows,
  formatCharacterTaste,
  formatTitleEndReason
} from "@/extensions/characters/backstoryDetails";
import { getFavorBand, getSolidarityBand, inferRoleClass } from "@/extensions/characters/backstoryProfile";
import { formatCharacterAge } from "@/extensions/characters/characterAge";
import { getCharacterHealth, HEALTH_FULL } from "@/extensions/characters/characterHealth";
import {
  getApi,
  getCharacters,
  getCurrentYear,
  getMapCulturesSet,
  getSelectedAbilityPreset,
  getViewApi,
  getWorldContext
} from "@/extensions/characters/charactersContext";
import type {
  Character,
  CharacterRole,
  EquippedItem,
  LoadoutSlotId,
  TitleHolding
} from "@/extensions/characters/characterTypes";
import { resolveCharacterRaceName } from "@/extensions/characters/controllers/characters-overview";
import { setPlayerCharacter } from "@/extensions/characters/controllers/playerCharacter";
import { effectiveDemonSecretSkill, effectiveOvertDemonSkill } from "@/extensions/characters/demonExperience";
import { isGoodEligibleForSlot, LOADOUT_SLOT_GOOD_NAMES, LOADOUT_SLOT_IDS } from "@/extensions/characters/loadoutEquip";
import { serviceStartYearForDisplay } from "@/extensions/characters/militaryWarRecord";
import { getAbilityValue } from "@/extensions/characters/personFactory";
import {
  militaryStanding,
  officeSphereVisibility,
  type ReputationLabel,
  reputationAmong
} from "@/extensions/characters/prestige";
import { specializationCsvRows } from "@/extensions/characters/specializationExport";
import { readEconomyPractice } from "@/extensions/characters/specializationRuntime";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { RadarChart } from "@/extensions/characters/ui/components/charts/RadarChart";
import { PersonalityFlavorTabs } from "@/extensions/characters/ui/components/PersonalityFlavorTabs";
import { SpecializationPanel } from "@/extensions/characters/ui/components/SpecializationPanel";
import {
  getCharacterEpithetSuffix,
  getCharacterRoleLabel,
  getCharacterTitleLabel
} from "@/extensions/characters/utils/characterLabels";
import { formatFlavorHook } from "@/extensions/characters/utils/flavorHookLabels";
import { getRaceById, isFantasyCulturesSet } from "@/extensions/hostRaces";
import { closeDialog, Dialog, openDialog, useDialogState } from "@/extensions/hostUi";
import { formatPrice } from "@/extensions/hostUtils";
import { warDetailsDialogStore } from "@/store/warDetailsDialogState";

function reputationLabelI18nKey(label: ReputationLabel): string {
  switch (label) {
    case "home":
      return "characters.reputationLabelHome";
    case "hero":
      return "characters.reputationLabelHero";
    case "infamous":
      return "characters.reputationLabelInfamous";
    case "unknown":
      return "characters.reputationLabelUnknown";
    case "noted":
      return "characters.reputationLabelNoted";
  }
}

/** Primary office label for overview/relation tables (first title, else first role). */
function getOfficeLabel(character: Character): string {
  const holding = character.titles[0];
  if (holding) return getCharacterTitleLabel(holding.title);
  const role = character.roles?.[0];
  return role ? getCharacterRoleLabel(role) : "";
}

/** State used for “same country” checks: nationality when known, else affiliation. */
function getCountryStateId(character: Character): number {
  return character.nationalityStateId ?? character.state;
}

// Economy's `markets` no longer augments PackedGraph's type (see
// src/extensions/economy/types.ts); read it structurally instead of importing Economy.
type EconomyMarketSnapshot = Readonly<{ i: number; centerBurgId: number; name?: string }>;
type EconomyGoodSnapshot = Readonly<{ i: number; name: string; icon: string; unit: string }>;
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
type CraftSkillSnapshot = Readonly<{
  characterId: number;
  domain: string;
  proficiency: number;
  aptitude: string;
  techniques: readonly string[];
  lastPracticedYear?: number;
  reconstructionLeads?: readonly CraftTechniqueLeadSnapshot[];
}>;
const CRAFT_SKILL_DOMAINS = [
  "blacksmithing",
  "smelting",
  "foundry",
  "goldsmithing",
  "fortification",
  "masonry",
  "hydraulics",
  "mining",
  "carpentry",
  "shipwrighting",
  "fletching",
  "weaving",
  "tailoring",
  "leatherworking",
  "ceramics",
  "glassmaking",
  "instrumentMaking",
  "printing",
  "pyrotechnics",
  "apothecary",
  "brewing",
  "animalBreeding"
] as const;

export type CraftSkillDomain = (typeof CRAFT_SKILL_DOMAINS)[number];

const CRAFT_DOMAIN_ICONS: Readonly<Record<string, string>> = {
  blacksmithing: "⚒️",
  smelting: "🔥",
  foundry: "🫗",
  goldsmithing: "💍",
  fortification: "🏰",
  masonry: "🧱",
  hydraulics: "🌊",
  mining: "⛏️",
  carpentry: "🪚",
  shipwrighting: "⛵",
  fletching: "🏹",
  weaving: "🧵",
  tailoring: "🪡",
  leatherworking: "👞",
  ceramics: "🏺",
  glassmaking: "🧪",
  instrumentMaking: "🧭",
  printing: "📜",
  pyrotechnics: "💣",
  apothecary: "🌿",
  brewing: "🍺",
  animalBreeding: "🐎"
};

const CRAFT_SKILL_CATEGORIES = [
  "all",
  "metallurgy",
  "masonry",
  "woodworking",
  "textiles",
  "ceramicsPrecision",
  "scholarlyChemical"
] as const;
type CraftSkillCategory = (typeof CRAFT_SKILL_CATEGORIES)[number];

const CRAFT_DOMAIN_TO_CATEGORY: Readonly<Record<string, Exclude<CraftSkillCategory, "all">>> = {
  blacksmithing: "metallurgy",
  smelting: "metallurgy",
  foundry: "metallurgy",
  goldsmithing: "metallurgy",
  fortification: "masonry",
  masonry: "masonry",
  hydraulics: "masonry",
  mining: "masonry",
  carpentry: "woodworking",
  shipwrighting: "woodworking",
  fletching: "woodworking",
  weaving: "textiles",
  tailoring: "textiles",
  leatherworking: "textiles",
  ceramics: "ceramicsPrecision",
  glassmaking: "ceramicsPrecision",
  instrumentMaking: "ceramicsPrecision",
  printing: "scholarlyChemical",
  pyrotechnics: "scholarlyChemical",
  apothecary: "scholarlyChemical",
  brewing: "scholarlyChemical",
  animalBreeding: "scholarlyChemical"
};

function getCraftSkillTierKey(proficiency: number): string {
  if (proficiency < 20) return "apprentice";
  if (proficiency < 50) return "journeyman";
  if (proficiency < 80) return "craftsman";
  if (proficiency < 95) return "master";
  return "grandmaster";
}
type CharacterDetailsTab =
  | "profile"
  | "skills"
  | "dnd5e"
  | "craftSkills"
  | "personality"
  | "loadout"
  | "inventory"
  | "backstory"
  | "relationships"
  | "stateAffinities";

const QUALITY_OPTIONS = [1, 2, 3, 4, 5] as const;

function slotLabelKey(slot: LoadoutSlotId): string {
  switch (slot) {
    case "body":
      return "loadoutSlotBody";
    case "weapon":
      return "loadoutSlotWeapon";
    case "accessory":
      return "loadoutSlotAccessory";
    case "mount":
      return "loadoutSlotMount";
  }
}

function sourceLabelKey(source: EquippedItem["source"]): string {
  switch (source) {
    case "seeded":
      return "loadoutSourceSeeded";
    case "equipped":
      return "loadoutSourceEquipped";
    case "editor":
      return "loadoutSourceEditor";
    case "gift":
      return "loadoutSourceGift";
    case "spoils":
      return "loadoutSourceSpoils";
  }
}

function findSlotForGoodName(goodName: string): LoadoutSlotId | null {
  for (const slot of LOADOUT_SLOT_IDS) {
    if (LOADOUT_SLOT_GOOD_NAMES[slot].includes(goodName)) return slot;
  }
  return null;
}

function getEconomyMarkets(pack: unknown): readonly EconomyMarketSnapshot[] {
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
function getEconomyCraftSkills(characterId: number): CraftSkillSnapshot[] {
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

function getEconomyInventoryRows(character: Character): CharacterInventoryRow[] {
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

export const CharacterDetailsDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("characterDetails"));
  const selectedCharacterId = useCharactersUiState(state => state.selectedCharacterId);
  const detailsHistory = useCharactersUiState(state => state.detailsHistory);
  const detailsHistoryIndex = useCharactersUiState(state => state.detailsHistoryIndex);
  const pushCharacterDetails = useCharactersUiState(state => state.pushCharacterDetails);
  const goBackCharacterDetails = useCharactersUiState(state => state.goBackCharacterDetails);
  const goForwardCharacterDetails = useCharactersUiState(state => state.goForwardCharacterDetails);
  const clearCharacterDetailsHistory = useCharactersUiState(state => state.clearCharacterDetailsHistory);
  const consumePendingDetailsTab = useCharactersUiState(state => state.consumePendingDetailsTab);
  useCharactersUiState(state => state.refreshToken);
  const playerCharacterId = usePlayerCharacterState(state => state.playerCharacterId);
  const culturesSet = getMapCulturesSet();
  const [activeTab, setActiveTab] = useState<CharacterDetailsTab>("skills");
  const [, setInventoryRevision] = useState(0);
  const [, setLoadoutRevision] = useState(0);
  const [equipError, setEquipError] = useState<string | null>(null);
  const [craftCategory, setCraftCategory] = useState<CraftSkillCategory>("all");

  // Honor one-shot tab requests (e.g. PC panel Prepare → Loadout).
  useEffect(() => {
    if (!isOpen) return;
    const requested = consumePendingDetailsTab();
    if (requested) setActiveTab(requested);
  }, [isOpen, consumePendingDetailsTab]);

  useEffect(() => {
    const onInventoryChanged = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : undefined;
      if (!detail || typeof detail !== "object") return;
      if ((detail as { characterId?: unknown }).characterId === selectedCharacterId) {
        setInventoryRevision(revision => revision + 1);
      }
    };
    const onLoadoutChanged = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : undefined;
      if (!detail || typeof detail !== "object") return;
      if ((detail as { characterId?: unknown }).characterId === selectedCharacterId) {
        setLoadoutRevision(revision => revision + 1);
        setInventoryRevision(revision => revision + 1);
      }
    };
    document.addEventListener("fmg:character-inventory-changed", onInventoryChanged);
    document.addEventListener("fmg:character-loadout-changed", onLoadoutChanged);
    return () => {
      document.removeEventListener("fmg:character-inventory-changed", onInventoryChanged);
      document.removeEventListener("fmg:character-loadout-changed", onLoadoutChanged);
    };
  }, [selectedCharacterId]);

  // Clear browsing history whenever the dialog is closed (X, close-all, or programmatic).
  useEffect(() => {
    if (!isOpen) clearCharacterDetailsHistory();
  }, [isOpen, clearCharacterDetailsHistory]);

  const worldContext = getWorldContext();
  const characters = getCharacters();
  const states = worldContext.pack.states;
  const provinces = worldContext.pack.provinces;
  const cultures = worldContext.pack.cultures;
  const races = worldContext.pack.races ?? [];
  const burgs = worldContext.pack.burgs;
  const dynasties = worldContext.pack.dynasties ?? [];
  const markets = getEconomyMarkets(worldContext.pack);

  const character = characters.find(c => c.i === selectedCharacterId);
  const inventoryRows = character ? getEconomyInventoryRows(character) : [];
  const craftSkills = character ? getEconomyCraftSkills(character.i) : [];
  const goodsCatalog = useMemo(() => {
    const economy = getApi().simulationContext?.extensions?.economy;
    const slice = economy && typeof economy === "object" ? (economy as Record<string, unknown>) : null;
    const goods = Array.isArray(slice?.goods) ? slice.goods.filter(isEconomyGood) : [];
    if (goods.length) return goods;
    const packGoods = (worldContext.pack as { goods?: unknown }).goods;
    return Array.isArray(packGoods) ? packGoods.filter(isEconomyGood) : [];
  }, [worldContext.pack]);
  const goodById = useMemo(() => new Map(goodsCatalog.map(good => [good.i, good])), [goodsCatalog]);
  const hasStateAffinitiesTab = character ? inferRoleClass(character) === "ruler" : false;
  const hasDnd5eTab = getSelectedAbilityPreset().id === dnd5ePreset.id;

  const dispatchLoadoutCommand = (name: string, payload: Record<string, unknown>): boolean => {
    setEquipError(null);
    try {
      getApi().dispatchExtensionCommand({
        extensionId: "characters",
        name,
        payload
      });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setEquipError(message);
      return false;
    }
  };

  const handleEquip = (slot: LoadoutSlotId, goodId: number, options?: { quality?: number; goodName?: string }) => {
    if (!character || character.dead) return;
    dispatchLoadoutCommand("equipFromInventory", {
      characterId: character.i,
      slot,
      goodId,
      ...(options?.quality !== undefined ? { quality: options.quality } : {}),
      ...(options?.goodName ? { goodName: options.goodName } : {})
    });
  };

  const handleUnequip = (slot: LoadoutSlotId) => {
    if (!character || character.dead) return;
    dispatchLoadoutCommand("unequipSlot", { characterId: character.i, slot });
  };

  const handleSetQuality = (slot: LoadoutSlotId, quality: number) => {
    if (!character || character.dead) return;
    dispatchLoadoutCommand("setSlotQuality", { characterId: character.i, slot, quality });
  };

  useEffect(() => {
    if (hasDnd5eTab && activeTab !== "dnd5e") {
      setActiveTab("dnd5e");
    } else if ((!hasDnd5eTab && activeTab === "dnd5e") || (activeTab === "stateAffinities" && !hasStateAffinitiesTab)) {
      setActiveTab("skills");
    }
  }, [activeTab, hasDnd5eTab, hasStateAffinitiesTab]);

  if (!isOpen || !character) {
    return null;
  }

  const canGoBack = detailsHistoryIndex > 0;
  const canGoForward = detailsHistoryIndex >= 0 && detailsHistoryIndex < detailsHistory.length - 1;

  const isCurrentPlayer = playerCharacterId === character.i;
  const canSetAsPlayer = !character.dead && !isCurrentPlayer;

  // Player-viewpoint beauty: observer = focus PC, subject = this sheet (hidden for self / no PC).
  const playerCharacter =
    playerCharacterId !== null && playerCharacterId !== character.i
      ? characters.find(c => c.i === playerCharacterId)
      : undefined;
  const playerObserver = playerCharacter ? resolveAttractivenessObserver(playerCharacter, races) : undefined;
  const viewFromPlayer = playerObserver ? attractiveness(playerObserver, character) : null;
  const appearanceToYouKindKey =
    viewFromPlayer === null
      ? null
      : viewFromPlayer.kind === "same_race"
        ? "appearanceToYouKindSameRace"
        : viewFromPlayer.kind === "cross_race_aesthetic"
          ? "appearanceToYouKindAesthetic"
          : viewFromPlayer.kind === "cross_race_partial"
            ? "appearanceToYouKindPartial"
            : "appearanceToYouKindAlien";

  const militaryVis = officeSphereVisibility(character, "military");
  const armyStanding = militaryStanding(character);
  const foreignReputation =
    playerCharacter && playerCharacter.state !== character.state
      ? reputationAmong(character, playerCharacter.state)
      : null;

  const handleClose = () => {
    closeDialog("characterDetails");
    // History is cleared by the isOpen effect above.
  };

  const handleSetAsPlayerCharacter = () => {
    if (!canSetAsPlayer) return;
    setPlayerCharacter(character.i);
  };

  const handleOpenLinkedCharacter = (id: number) => {
    if (id === character.i) return;
    pushCharacterDetails(id);
  };

  // "state" titles (rulers, central offices, field/fleet officers) point at pack.states;
  // "province" titles (frontier lords) point at pack.provinces — same entityId space, different table.
  const getTitleEntityName = (titleHolding: TitleHolding) => {
    if (titleHolding.entityType === "holding") return titleHolding.seatName || t("characters.unknown");
    if (titleHolding.entityType === "province") {
      return provinces?.[titleHolding.entityId]?.name ?? t("characters.unknown");
    }
    return states[titleHolding.entityId]?.name ?? t("characters.unknown");
  };

  const getRoleEntityName = (role: CharacterRole) => {
    if (role.entityType === "burg") {
      const burg = burgs[role.entityId];
      if (!burg) return t("characters.burg", { id: role.entityId });

      // Guild master/apprentice roles carry a craft-domain guild rather than a market stall —
      // show which domain guild they belong to instead of the burg's market.
      if ((role.kind === "guildMaster" || role.kind === "guildApprentice") && role.domain) {
        const domainLabel = role.domain.charAt(0).toUpperCase() + role.domain.slice(1);
        return t("characters.guildAtBurg", {
          burg: burg.name ?? t("characters.burg", { id: role.entityId }),
          domain: domainLabel
        });
      }

      const market = markets.find(m => m.i === burg.market);
      const marketCenter = market ? burgs[market.centerBurgId] : undefined;
      const marketName =
        market?.name ||
        marketCenter?.name ||
        (market ? t("characters.market", { id: market.i }) : t("characters.noMarket"));
      return t("characters.marketAtBurg", {
        burg: burg.name ?? t("characters.burg", { id: role.entityId }),
        market: marketName
      });
    }

    if (role.entityType !== "market") return t("characters.entity", { type: role.entityType, id: role.entityId });

    const market = markets.find(m => m.i === role.entityId);
    if (!market) return t("characters.market", { id: role.entityId });

    const center = burgs[market.centerBurgId];
    const marketName = market.name || center?.name || t("characters.market", { id: market.i });
    return center ? `${marketName} (${center.name})` : marketName;
  };

  const cultureName = cultures[character.culture]?.name ?? t("characters.unknown");
  // Prefer shared resolver: Wildlands/Unknown (race 0) displays as Human, not catalog "Unknown".
  const raceName = resolveCharacterRaceName(character, races, cultures);
  const showSupernatural = isFantasyCulturesSet(culturesSet);
  const demonIdentity = character.demonInfiltration?.demonIdentity;
  const supernaturalRace = getRaceById(
    races,
    demonIdentity?.race ?? character.race ?? cultures[character.culture]?.race
  );
  const supernatural = resolveRaceSupernatural(supernaturalRace);
  const arcaneScore = demonIdentity?.arcane ?? character.arcane ?? 0;
  const bandId = arcaneBand(arcaneScore);
  const looks = character.looks;
  const demonTrueForm = character.demonInfiltration?.trueForm;
  const demonTrueLooks = demonTrueForm?.looks;
  const demonSubject = demonTrueForm
    ? {
        race: demonIdentity?.race ?? races?.find(r => r.key === "demon")?.i ?? 4,
        culture: demonIdentity?.culture ?? character.culture,
        looks: demonTrueLooks,
        appearance: demonTrueForm.appearance
      }
    : null;
  const demonViewFromPlayer = playerObserver && demonSubject ? attractiveness(playerObserver, demonSubject) : null;
  const demonAppearanceToYouKindKey =
    demonViewFromPlayer === null
      ? null
      : demonViewFromPlayer.kind === "same_race"
        ? "appearanceToYouKindSameRace"
        : demonViewFromPlayer.kind === "cross_race_aesthetic"
          ? "appearanceToYouKindAesthetic"
          : demonViewFromPlayer.kind === "cross_race_partial"
            ? "appearanceToYouKindPartial"
            : "appearanceToYouKindAlien";
  const demonIdentityReplacements = character.demonInfiltration?.identityReplacements ?? [];
  const formatDemonIdentityReplacement = (replacement: (typeof demonIdentityReplacements)[number]) =>
    t("characters.demonIdentityReplacement", {
      year: replacement.year,
      previousCover: replacement.previousCoverName,
      victimName: replacement.victimName,
      victimId: replacement.victimId
    });
  const formatWarService = (service: NonNullable<Character["militaryRecord"]>["services"][number]) => {
    const serviceStartYear = serviceStartYearForDisplay(character, service, getCurrentYear());
    const conduct = t(`characters.warConduct.${service.conduct}`);
    return serviceStartYear === service.year
      ? t("characters.warRecordService", { year: serviceStartYear, campaign: service.campaignName, conduct })
      : t("characters.warRecordServiceWithCampaignStart", {
          serviceYear: serviceStartYear,
          campaignYear: service.year,
          campaign: service.campaignName,
          conduct
        });
  };

  const findWarDetailsForService = (service: NonNullable<Character["militaryRecord"]>["services"][number]) => {
    const ctx = getWorldContext();
    if (!ctx?.pack) return undefined;
    const { pack } = ctx;

    if (service.warId) {
      for (const s of pack.states || []) {
        for (const c of s.campaigns || []) {
          if (c.details?.id === service.warId) return c.details;
        }
      }
    }

    for (const s of pack.states || []) {
      for (const c of s.campaigns || []) {
        if (c.details && c.name === service.campaignName && Math.abs(c.start - service.year) <= 2) {
          return c.details;
        }
      }
    }

    return undefined;
  };
  const demonTrueHorns =
    demonTrueForm?.raceAppearance?.kind === "demon"
      ? t("characters.demonHorns", { animal: demonTrueForm.raceAppearance.hornAnimal })
      : t("characters.notAvailable");
  const raceAppearanceText =
    character.raceAppearance?.kind === "demon"
      ? t("characters.demonHorns", { animal: character.raceAppearance.hornAnimal })
      : character.raceAppearance?.kind === "beastfolk"
        ? t("characters.beastfolkAppearance", {
            animal: character.raceAppearance.animal,
            furryScale: character.raceAppearance.furryScale
          })
        : undefined;

  const getAffinityText = (score: number) => {
    if (score >= 50) return t("characters.friendly");
    if (score >= 20) return t("characters.positive");
    if (score <= -50) return t("characters.hostile");
    if (score <= -20) return t("characters.negative");
    return t("characters.neutral");
  };

  const formatBurgPlace = (burgId: number | undefined) => {
    if (burgId === undefined) return t("characters.notAvailable");
    const burg = burgs[burgId];
    if (!burg) return t("characters.burg", { id: burgId });
    const stateName =
      burg.state !== undefined
        ? (states[burg.state]?.name ?? t("characters.unknownState"))
        : t("characters.unknownState");
    return `${burg.name} (${stateName})`;
  };

  let locationStr = t("characters.unknown");
  if (character.location !== undefined) {
    const burg = burgs[character.location];
    if (burg) {
      const stateId = burg.state;
      const stateName =
        stateId !== undefined ? (states[stateId]?.name ?? t("characters.unknownState")) : t("characters.unknownState");
      locationStr = `${burg.name} (${stateName})`;
    }
  }

  const backstory = character.backstory;
  const profileRows = backstory
    ? backstoryDetailRows(backstory, t, (type, id) => {
        if (type === "character") return characters.find(c => c.i === id)?.name ?? t("characters.unknown");
        if (type === "state") return states[id]?.name ?? t("characters.unknown");
        return formatBurgPlace(id);
      })
    : [];
  const dynasty =
    backstory?.origin.lineageId !== undefined ? dynasties.find(d => d.i === backstory.origin.lineageId) : undefined;
  const mapRelationEntries = (map: Record<number, number> | undefined) =>
    Object.entries(map ?? {})
      .map(([idStr, score]) => {
        const other = characters.find(c => c.i === Number(idStr));
        return other ? { other, score } : null;
      })
      .filter((entry): entry is { other: (typeof characters)[number]; score: number } => entry !== null)
      .sort((a, b) => b.score - a.score);
  const solidarityEntries = mapRelationEntries(character.solidarity);
  const favorEntries = mapRelationEntries(character.favor);

  const statusText = character.dead
    ? character.deathYear
      ? t("characters.deceasedWithYear", { age: formatCharacterAge(character), year: character.deathYear })
      : t("characters.deceased", { age: formatCharacterAge(character) })
    : t("characters.alive");

  const healthValue = getCharacterHealth(character);
  const sickStatusText = character.affliction
    ? t("characters.sickStatus", {
        disease: t(`characters.afflictionKind.${character.affliction.kind}`),
        severity: t(`characters.afflictionSeverity.${character.affliction.severity}`)
      })
    : null;

  const characterProfileContent = (
    <table className="fmg-table fmg-property-table character-details__table">
      <tbody>
        {demonIdentityReplacements.length ? (
          <tr>
            <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.demonIdentityHistory")}</th>
            <td>
              <ol style={{ margin: 0, paddingLeft: "1.2em" }}>
                {demonIdentityReplacements.map(replacement => (
                  <li key={`${replacement.year}-${replacement.victimId}-${replacement.previousCoverName}`}>
                    {formatDemonIdentityReplacement(replacement)}
                  </li>
                ))}
              </ol>
            </td>
          </tr>
        ) : null}
        <tr>
          <th style={{ width: "120px", padding: "4px 0" }}>{t("characters.status")}</th>
          <td>
            {character.dead ? (
              <span style={{ color: "#ff6b6b", fontWeight: "bold" }}>{statusText}</span>
            ) : (
              <span style={{ color: "#51cf66", fontWeight: "bold" }}>{statusText}</span>
            )}
          </td>
        </tr>
        {!character.dead ? (
          <tr>
            <th style={{ padding: "4px 0" }} data-tip={t("characters.healthTip")}>
              {t("characters.health")}
            </th>
            <td>
              {healthValue}/{HEALTH_FULL}
              {sickStatusText ? (
                <span style={{ color: "#ffa94d", fontSize: "0.85em", marginLeft: 6 }}>({sickStatusText})</span>
              ) : null}
            </td>
          </tr>
        ) : null}
        <tr>
          <th style={{ padding: "4px 0" }} data-tip={t("characters.appearanceTip")}>
            {t("characters.appearance")}
          </th>
          <td>
            {character.appearance ?? t("characters.notAvailable")}
            <span style={{ fontSize: "0.85em", marginLeft: 6 }}>({t("characters.appearanceSameRaceHint")})</span>
          </td>
        </tr>
        {viewFromPlayer && appearanceToYouKindKey ? (
          <tr>
            <th style={{ padding: "4px 0" }} data-tip={t("characters.appearanceToYouTip")}>
              {t("characters.appearanceToYou")}
            </th>
            <td>
              {viewFromPlayer.score}
              <span style={{ fontSize: "0.85em", marginLeft: 6 }}>({t(`characters.${appearanceToYouKindKey}`)})</span>
              <div style={{ fontSize: "0.85em", marginTop: 2, lineHeight: 1.35 }}>{viewFromPlayer.reaction}</div>
            </td>
          </tr>
        ) : null}
        {looks ? (
          <tr>
            <th style={{ padding: "4px 0", verticalAlign: "top" }} data-tip={t("characters.looksTip")}>
              {t("characters.looks")}
            </th>
            <td style={{ fontSize: "0.9em", lineHeight: 1.45 }}>
              {t("characters.looksStature")}: {looks.stature}
              <br />
              {t("characters.looksBuild")}: {looks.build}
              <br />
              {t("characters.looksSymmetry")}: {looks.symmetry}
              <br />
              {t("characters.looksRefinement")}: {looks.refinement}
              <br />
              {t("characters.looksVitality")}: {looks.vitality}
              <br />
              {t("characters.looksOrnament")}: {looks.ornament}
            </td>
          </tr>
        ) : null}
        {demonTrueForm ? (
          <>
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.demonTrueAppearance")}</th>
              <td>{demonTrueForm.appearance}</td>
            </tr>
            {demonViewFromPlayer && demonAppearanceToYouKindKey ? (
              <tr>
                <th style={{ padding: "4px 0" }} data-tip={t("characters.appearanceToYouTip")}>
                  {t("characters.appearanceToYou")}
                </th>
                <td>
                  {demonViewFromPlayer.score}
                  <span style={{ fontSize: "0.85em", marginLeft: 6 }}>
                    ({t(`characters.${demonAppearanceToYouKindKey}`)})
                  </span>
                  <div style={{ fontSize: "0.85em", marginTop: 2, lineHeight: 1.35 }}>
                    {demonViewFromPlayer.reaction}
                  </div>
                </td>
              </tr>
            ) : null}
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.demonTrueHorns")}</th>
              <td>{demonTrueHorns}</td>
            </tr>
            {demonTrueLooks ? (
              <tr>
                <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.demonTrueLooks")}</th>
                <td style={{ fontSize: "0.9em", lineHeight: 1.45 }}>
                  {t("characters.looksStature")}: {demonTrueLooks.stature}
                  <br />
                  {t("characters.looksBuild")}: {demonTrueLooks.build}
                  <br />
                  {t("characters.looksSymmetry")}: {demonTrueLooks.symmetry}
                  <br />
                  {t("characters.looksRefinement")}: {demonTrueLooks.refinement}
                  <br />
                  {t("characters.looksVitality")}: {demonTrueLooks.vitality}
                  <br />
                  {t("characters.looksOrnament")}: {demonTrueLooks.ornament}
                </td>
              </tr>
            ) : null}
          </>
        ) : null}
        <tr>
          <th style={{ padding: "4px 0" }} data-tip={t("characters.prestigeTip")}>
            {t("characters.prestige")}
          </th>
          <td>{character.prestige ?? t("characters.notAvailable")}</td>
        </tr>
        {militaryVis >= 0.4 ? (
          <tr>
            <th style={{ padding: "4px 0" }} data-tip={t("characters.militaryStandingTip")}>
              {t("characters.militaryStanding")}
            </th>
            <td>{armyStanding}</td>
          </tr>
        ) : null}
        {foreignReputation && foreignReputation.label !== "home" ? (
          <tr>
            <th style={{ padding: "4px 0" }} data-tip={t("characters.reputationAmongYouTip")}>
              {t("characters.reputationAmongYou")}
            </th>
            <td>
              {t(reputationLabelI18nKey(foreignReputation.label))}
              <span style={{ fontSize: "0.85em", marginLeft: 6 }}>
                {t("characters.reputationHonor", { honor: foreignReputation.honor })}
                {foreignReputation.dread > 0
                  ? ` · ${t("characters.reputationDread", { dread: foreignReputation.dread })}`
                  : ""}
              </span>
            </td>
          </tr>
        ) : null}
        {character.militaryRecord?.services.length ? (
          <tr>
            <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.warRecord")}</th>
            <td>
              {t("characters.warRecordWars", { count: character.militaryRecord.wars })}
              <ul style={{ margin: "4px 0 0", paddingLeft: "1.2em" }}>
                {character.militaryRecord.services.map(service => {
                  const warDetails = findWarDetailsForService(service);
                  return (
                    <li
                      key={`${service.year}-${service.campaignName}-${service.opponentStateId}`}
                      style={{ marginBottom: "4px", display: "flex", alignItems: "center", gap: "6px" }}
                    >
                      <span>{formatWarService(service)}</span>
                      {warDetails && (
                        <button
                          type="button"
                          onClick={() => warDetailsDialogStore.getState().open(warDetails)}
                          title={t("characters.viewWarDetails")}
                          style={{
                            background: "var(--color-bg-secondary, rgba(0, 0, 0, 0.15))",
                            border: "1px solid var(--color-border, rgba(255, 255, 255, 0.2))",
                            borderRadius: "4px",
                            cursor: "pointer",
                            fontSize: "0.85em",
                            padding: "1px 6px",
                            color: "var(--color-text, inherit)",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "3px"
                          }}
                        >
                          ⚔️{" "}
                          <span style={{ fontSize: "0.85em" }}>
                            {t("common.details") || t("extensions.characterDetailsDialog.details")}
                          </span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </td>
          </tr>
        ) : null}
        {character.family ? (
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.family")}</th>
            <td>
              {t("characters.familySummary", {
                maritalStatus: character.family.spouses > 0 ? t("characters.married") : t("characters.unmarried"),
                spouses: character.family.spouses,
                children: character.family.children,
                grandchildren: character.family.grandchildren,
                greatGrandchildren:
                  character.family.greatGrandchildren > 0
                    ? t("characters.greatGrandchildren", { count: character.family.greatGrandchildren })
                    : ""
              })}
            </td>
          </tr>
        ) : null}
        {character.titles.length > 0 ? (
          <tr>
            <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.titles")}</th>
            <td>
              <ul style={{ margin: 0, listStyleType: "none", padding: 0 }}>
                {character.titles.map(titleHolding => (
                  <li key={`${titleHolding.entityType}-${titleHolding.entityId}-${titleHolding.title}`}>
                    {t("characters.titleOf", {
                      title: getCharacterTitleLabel(titleHolding.title),
                      entity: getTitleEntityName(titleHolding)
                    })}{" "}
                    {titleHolding.landed ? t("characters.landed") : ""}{" "}
                    {titleHolding.startYear ? t("characters.since", { year: titleHolding.startYear }) : ""}
                  </li>
                ))}
              </ul>
            </td>
          </tr>
        ) : null}
        {character.roles?.length ? (
          <tr>
            <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.roles")}</th>
            <td>
              <ul style={{ margin: 0, listStyleType: "none", padding: 0 }}>
                {character.roles.map(role => (
                  <li key={`${role.source}-${role.kind}-${role.entityType}-${role.entityId}`}>
                    {getCharacterRoleLabel(role)}: {getRoleEntityName(role)}
                  </li>
                ))}
              </ul>
            </td>
          </tr>
        ) : null}
        {character.pastTitles.length > 0 ? (
          <tr>
            <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.pastTitles")}</th>
            <td>
              <ul style={{ margin: 0, listStyleType: "none", padding: 0 }}>
                {character.pastTitles.map((titleHolding, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: Past titles can be identical
                  <li key={`past-${index}`}>
                    {t("characters.titleOf", {
                      title: getCharacterTitleLabel(titleHolding.title),
                      entity: getTitleEntityName(titleHolding)
                    })}{" "}
                    ({titleHolding.startYear ?? "?"} - {titleHolding.endYear ?? "?"})
                    {titleHolding.reason ? (
                      <span style={{ fontStyle: "italic" }}>
                        {" "}
                        - {formatTitleEndReason(titleHolding.reason, t, titleHolding.reasonKey)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );

  const downloadCSV = () => {
    if (!character) return;

    const rows: string[] = [];

    // Basic Info
    rows.push(t("characters.personalInformation"));
    rows.push(`${t("characters.name")}, ${character.name}${getCharacterEpithetSuffix(character)}`);
    rows.push(`${t("characters.age")}, ${formatCharacterAge(character)}`);
    rows.push(`${t("characters.gender")}, ${t(`characters.${character.gender}`)}`);
    rows.push(`${t("characters.status")}, ${statusText}`);
    if (!character.dead) {
      rows.push(
        `${t("characters.health")}, ${healthValue}/${HEALTH_FULL}${sickStatusText ? ` (${sickStatusText})` : ""}`
      );
    }
    rows.push(`${t("characters.culture")}, ${cultureName}`);
    rows.push(`${t("characters.race")}, ${raceName}`);
    if (raceAppearanceText) rows.push(`${t("characters.raceAppearance")}, ${raceAppearanceText}`);
    if (showSupernatural) {
      rows.push(
        `${t("characters.arcane")}, ${arcaneScore} (${t(`characters.arcaneBand.${bandId}`)}; ${t("characters.arcaneRange", { meters: arcaneRangeMeters(arcaneScore) })})`
      );
      if (arcaneScore >= ARCANE_CALAMITY_MIN) {
        rows.push(
          `${t("characters.arcaneWorkings", {
            spent: character.arcaneWorkingsSpent ?? 0,
            budget: lifetimeCalamityBudget(supernaturalRace?.lifespan)
          })}`
        );
      }
      rows.push(`${t("characters.durability")}, ${supernatural.durability.toFixed(2)}`);
    }
    rows.push(`${t("characters.location")}, ${locationStr}`);
    rows.push(
      `${t("characters.appearance")}, ${character.appearance ?? t("characters.notAvailable")} (${t("characters.appearanceSameRaceHint")})`
    );
    if (viewFromPlayer && appearanceToYouKindKey) {
      rows.push(
        `${t("characters.appearanceToYou")}, ${viewFromPlayer.score} (${t(`characters.${appearanceToYouKindKey}`)}); ${viewFromPlayer.reaction}`
      );
    }
    if (looks) {
      rows.push(
        `${t("characters.looks")}, stature ${looks.stature}, build ${looks.build}, symmetry ${looks.symmetry}, refinement ${looks.refinement}, vitality ${looks.vitality}, ornament ${looks.ornament}`
      );
    }
    if (demonTrueForm) {
      rows.push(`${t("characters.demonTrueAppearance")}, ${demonTrueForm.appearance}`);
      if (demonViewFromPlayer && demonAppearanceToYouKindKey) {
        rows.push(
          `${t("characters.appearanceToYou")}, ${demonViewFromPlayer.score} (${t(`characters.${demonAppearanceToYouKindKey}`)}); ${demonViewFromPlayer.reaction}`
        );
      }
      rows.push(`${t("characters.demonTrueHorns")}, ${demonTrueHorns}`);
      if (demonTrueLooks) {
        rows.push(
          `${t("characters.demonTrueLooks")}, stature ${demonTrueLooks.stature}, build ${demonTrueLooks.build}, symmetry ${demonTrueLooks.symmetry}, refinement ${demonTrueLooks.refinement}, vitality ${demonTrueLooks.vitality}, ornament ${demonTrueLooks.ornament}`
        );
      }
    }
    if (demonIdentityReplacements.length) {
      rows.push(t("characters.demonIdentityHistory"));
      for (const replacement of demonIdentityReplacements) rows.push(formatDemonIdentityReplacement(replacement));
    }
    rows.push(`${t("characters.prestige")}, ${character.prestige ?? t("characters.notAvailable")}`);
    if (militaryVis >= 0.4) {
      rows.push(`${t("characters.militaryStanding")}, ${armyStanding}`);
    }
    if (foreignReputation && foreignReputation.label !== "home") {
      rows.push(
        `${t("characters.reputationAmongYou")}, ${t(reputationLabelI18nKey(foreignReputation.label))} (${t("characters.reputationHonor", { honor: foreignReputation.honor })}${foreignReputation.dread > 0 ? `; ${t("characters.reputationDread", { dread: foreignReputation.dread })}` : ""})`
      );
    }
    if (character.militaryRecord?.services.length) {
      rows.push(
        `${t("characters.warRecord")}, ${t("characters.warRecordWars", { count: character.militaryRecord.wars })}`
      );
      for (const service of character.militaryRecord.services) {
        rows.push(formatWarService(service));
      }
    }
    rows.push(`${t("characters.wealth")}, ${character.wealth ?? 0}`);

    // Family
    if (!hasDnd5eTab && character.family) {
      rows.push(t("characters.family"));
      rows.push(`${t("characters.spouses")}, ${character.family.spouses}`);
      rows.push(`${t("characters.children")}, ${character.family.children}`);
      rows.push(`${t("characters.grandchildren")}, ${character.family.grandchildren}`);
      if (character.family.greatGrandchildren > 0) {
        rows.push(`${t("characters.greatGrandchildrenLabel")}, ${character.family.greatGrandchildren}`);
      }
    }

    // Ability system
    if (hasDnd5eTab) {
      rows.push(t("characters.dnd5e"));
      for (const stat of dnd5ePreset.stats) {
        const score = getAbilityValue(character, stat.key) ?? stat.default;
        const modifier = getDnd5eAbilityModifier(score);
        rows.push(`${stat.label} (${stat.key}), ${score}, ${modifier >= 0 ? `+${modifier}` : modifier}`);
      }
    } else {
      rows.push(t("characters.skills"));
      rows.push(`${t("characters.artistry")}, ${character.skills.artistry}`);
      rows.push(`${t("characters.diplomacy")}, ${character.skills.diplomacy}`);
      rows.push(`${t("characters.engineering")}, ${character.skills.engineering}`);
      rows.push(`${t("characters.geography")}, ${character.skills.geography}`);
      rows.push(`${t("characters.intrigue")}, ${character.skills.intrigue}`);
      rows.push(`${t("characters.learning")}, ${character.skills.learning}`);
      rows.push(`${t("characters.martial")}, ${character.skills.martial}`);
      rows.push(`${t("characters.prowess")}, ${character.skills.prowess}`);
      rows.push(`${t("characters.stewardship")}, ${character.skills.stewardship}`);
      rows.push(t("characters.personality"));
      rows.push(`${t("characters.boldness")}, ${character.personality.boldness}`);
      rows.push(`${t("characters.compassion")}, ${character.personality.compassion}`);
      rows.push(`${t("characters.confidence")}, ${character.personality.confidence ?? t("characters.notAvailable")}`);
      rows.push(`${t("characters.energy")}, ${character.personality.energy}`);
      rows.push(`${t("characters.greed")}, ${character.personality.greed}`);
      rows.push(`${t("characters.guile")}, ${character.personality.guile}`);
      rows.push(`${t("characters.honor")}, ${character.personality.honor}`);
      rows.push(`${t("characters.piety")}, ${character.personality.piety}`);
      rows.push(`${t("characters.rationality")}, ${character.personality.rationality}`);
      rows.push(`${t("characters.sociability")}, ${character.personality.sociability}`);
      rows.push(`${t("characters.vengefulness")}, ${character.personality.vengefulness}`);
      rows.push(`${t("characters.zeal")}, ${character.personality.zeal}`);
    }

    // Titles
    if (character.titles && character.titles.length > 0) {
      rows.push(t("characters.titles"));
      character.titles.forEach(titleHolding => {
        const entityName = getTitleEntityName(titleHolding);
        rows.push(
          `${t("characters.titleOf", { title: getCharacterTitleLabel(titleHolding.title), entity: entityName })}, ${titleHolding.landed ? t("characters.landed") : ""} ${titleHolding.startYear ? t("characters.since", { year: titleHolding.startYear }) : ""}`
        );
      });
    }

    if (character.roles && character.roles.length > 0) {
      rows.push(t("characters.roles"));
      character.roles.forEach(role => {
        rows.push(`${getCharacterRoleLabel(role)}, ${getRoleEntityName(role)}`);
      });
    }

    if (character.pastTitles && character.pastTitles.length > 0) {
      rows.push(t("characters.pastTitles"));
      character.pastTitles.forEach(titleHolding => {
        const entityName = getTitleEntityName(titleHolding);
        let titleStr = `${t("characters.titleOf", { title: getCharacterTitleLabel(titleHolding.title), entity: entityName })}, ${titleHolding.startYear ?? "?"} - ${titleHolding.endYear ?? "?"}`;
        if (titleHolding.reason)
          titleStr += ` (${formatTitleEndReason(titleHolding.reason, t, titleHolding.reasonKey)})`;
        rows.push(titleStr);
      });
    }

    // Dynastic Ties
    if (character.marriages && character.marriages.length > 0) {
      rows.push(t("characters.dynasticTies"));
      character.marriages.forEach(stateId => {
        const stateName = states[stateId]?.name ?? t("characters.unknown");
        rows.push(t("characters.marriedInto", { state: stateName }));
      });
    }

    // Affinities
    if (character.affinities && Object.keys(character.affinities).length > 0) {
      rows.push(t("characters.stateAffinities"));
      Object.entries(character.affinities).forEach(([stateIdStr, score]) => {
        const stateId = Number(stateIdStr);
        const state = states[stateId];
        if (state && !state.removed) {
          const text = getAffinityText(score);
          rows.push(`${state.name}, ${t("characters.affinity", { score, affinity: text })}`);
        }
      });
    }

    if (backstory) {
      rows.push(t("characters.origin"));
      rows.push(
        `${t("characters.socialStratum")}, ${t(`characters.socialStratumNames.${backstory.origin.socialStratum}`)}`
      );
      rows.push(
        `${t("characters.estateStatus")}, ${t(`characters.estateStatusNames.${backstory.origin.estateStatus}`)}`
      );
      rows.push(`${t("characters.birthPlace")}, ${formatBurgPlace(backstory.origin.birthBurgId)}`);
      rows.push(`${t("characters.homePlace")}, ${formatBurgPlace(backstory.origin.homeBurgId)}`);
      rows.push(`${t("characters.raisedIn")}, ${t(`characters.raisedInNames.${backstory.origin.raisedIn}`)}`);
      if (backstory.origin.lineageName) {
        rows.push(`${t("characters.lineage")}, ${backstory.origin.lineageName}`);
      }
      if (dynasty?.motto) {
        rows.push(`${t("characters.houseMotto")}, ${dynasty.motto}`);
      }

      rows.push(t("characters.commitment"));
      rows.push(
        `${t("characters.commitmentPrimary")}, ${t(`characters.commitmentKindNames.${backstory.commitment.primary.kind}`)}`
      );
      if (backstory.commitment.secondary) {
        rows.push(
          `${t("characters.commitmentSecondary")}, ${t(`characters.commitmentKindNames.${backstory.commitment.secondary.kind}`)}`
        );
      }
      rows.push(`${t("characters.commitmentIntensity")}, ${backstory.commitment.intensity}`);
      rows.push(
        `${t("characters.conflictPolicy")}, ${t(`characters.conflictPolicyNames.${backstory.commitment.conflictPolicy}`)}`
      );

      rows.push(t("characters.tastes"));
      const likes = backstory.tastes
        .filter(taste => taste.polarity === "like")
        .slice()
        .sort((a, b) => b.intensity - a.intensity);
      const dislikes = backstory.tastes
        .filter(taste => taste.polarity === "dislike")
        .slice()
        .sort((a, b) => b.intensity - a.intensity);
      const formatTaste = (taste: (typeof backstory.tastes)[number]) => formatCharacterTaste(taste, t);
      for (const row of profileRows) rows.push(`${row.label}, ${row.value}`);
      if (likes.length) {
        rows.push(`${t("characters.likes")}, ${likes.map(formatTaste).join("; ")}`);
      }
      if (dislikes.length) {
        rows.push(`${t("characters.dislikes")}, ${dislikes.map(formatTaste).join("; ")}`);
      }

      if (backstory.hooks?.length) {
        rows.push(t("characters.flavorHooks"));
        for (const hook of backstory.hooks) rows.push(formatFlavorHook(hook, t, character));
      }

      if (backstory.bonds?.length) {
        rows.push(t("characters.bonds"));
        for (const bond of backstory.bonds) {
          const target =
            bond.targetType === "character"
              ? (characters.find(c => c.i === bond.targetId)?.name ?? String(bond.targetId))
              : `${bond.targetType}:${String(bond.targetId)}`;
          const kindLabel = t(`characters.bondKindNames.${bond.kind}`, { defaultValue: bond.kind });
          rows.push(`${kindLabel} -> ${target} (${String(bond.strength)})`);
        }
      }
    }

    if (solidarityEntries.length > 0) {
      rows.push(t("characters.characterSolidarity"));
      rows.push(
        [
          t("characters.name"),
          t("characters.score"),
          t("characters.relation"),
          t("characters.titleOrRole"),
          t("characters.age"),
          t("characters.gender"),
          t("characters.socialStratum"),
          t("characters.sameCountry")
        ].join(", ")
      );
      for (const { other, score } of solidarityEntries) {
        const band = getSolidarityBand(score);
        const sameCountry = getCountryStateId(character) === getCountryStateId(other);
        const stratum = other.backstory?.origin.socialStratum;
        rows.push(
          [
            other.name,
            String(score),
            t(`characters.solidarityBand.${band}`),
            getOfficeLabel(other) || t("characters.notAvailable"),
            formatCharacterAge(other),
            t(`characters.${other.gender}`),
            stratum ? t(`characters.socialStratumNames.${stratum}`) : t("characters.notAvailable"),
            sameCountry ? t("characters.yes") : t("characters.no")
          ].join(", ")
        );
      }
    }

    if (favorEntries.length > 0) {
      rows.push(t("characters.characterFavor"));
      rows.push(
        [
          t("characters.name"),
          t("characters.score"),
          t("characters.relation"),
          t("characters.titleOrRole"),
          t("characters.age"),
          t("characters.gender"),
          t("characters.socialStratum"),
          t("characters.sameCountry")
        ].join(", ")
      );
      for (const { other, score } of favorEntries) {
        const band = getFavorBand(score);
        const sameCountry = getCountryStateId(character) === getCountryStateId(other);
        const stratum = other.backstory?.origin.socialStratum;
        rows.push(
          [
            other.name,
            String(score),
            t(`characters.favorBand.${band}`),
            getOfficeLabel(other) || t("characters.notAvailable"),
            formatCharacterAge(other),
            t(`characters.${other.gender}`),
            stratum ? t(`characters.socialStratumNames.${stratum}`) : t("characters.notAvailable"),
            sameCountry ? t("characters.yes") : t("characters.no")
          ].join(", ")
        );
      }
    }

    if (!hasDnd5eTab)
      rows.push(...specializationCsvRows(character, getWorldContext().pack.languageWorld, readEconomyPractice));
    const csvContent = rows.join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${character.name.replace(/\s+/g, "_")}_details.csv`;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const dialogButtons: Array<{ label: string; onClick: () => void; disabled?: boolean }> = [
    {
      label: t("characters.historyBack"),
      onClick: () => goBackCharacterDetails(),
      disabled: !canGoBack
    },
    {
      label: t("characters.historyForward"),
      onClick: () => goForwardCharacterDetails(),
      disabled: !canGoForward
    }
  ];
  if (canSetAsPlayer) {
    dialogButtons.push({
      label: t("characters.setAsPlayer"),
      onClick: handleSetAsPlayerCharacter
    });
  }
  dialogButtons.push({ label: t("characters.downloadCsv"), onClick: downloadCSV });

  return (
    <Dialog
      isOpen={isOpen}
      title={t("characters.dialogTitle", {
        name: `${character.name}${getCharacterEpithetSuffix(character)}`
      })}
      onClose={handleClose}
      buttons={dialogButtons}
    >
      <div id="characterDetailsContainer" style={{ padding: "10px" }}>
        {character.rosterSlotId && (
          <button
            type="button"
            onClick={() => {
              useCharactersUiState.getState().setRosterFocus(character.rosterSlotId!);
              openDialog("charactersOverview");
            }}
          >
            {t("roster.openRoster")}
          </button>
        )}
        <h3>{t("characters.personalInformation")}</h3>
        <table className="fmg-table fmg-property-table character-details__table">
          <tbody>
            <tr>
              <th style={{ width: "120px", padding: "4px 0" }}>{t("characters.name")}</th>
              <td>
                {character.name}
                {getCharacterEpithetSuffix(character)}
              </td>
            </tr>
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.age")}</th>
              <td>{formatCharacterAge(character)}</td>
            </tr>
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.gender")}</th>
              <td>{t(`characters.${character.gender}`)}</td>
            </tr>
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.culture")}</th>
              <td>{cultureName}</td>
            </tr>
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.race")}</th>
              <td>{raceName}</td>
            </tr>
            {raceAppearanceText ? (
              <tr>
                <th style={{ padding: "4px 0" }}>{t("characters.raceAppearance")}</th>
                <td>{raceAppearanceText}</td>
              </tr>
            ) : null}
            {showSupernatural ? (
              <>
                <tr>
                  <th style={{ padding: "4px 0" }} data-tip={t("characters.arcaneTip")}>
                    {t("characters.arcane")}
                  </th>
                  <td>
                    {arcaneScore}
                    <span style={{ fontSize: "0.85em", marginLeft: 6 }}>
                      ({t(`characters.arcaneBand.${bandId}`)}
                      {arcaneScore > 0
                        ? ` · ${t("characters.arcaneRange", { meters: arcaneRangeMeters(arcaneScore) })}`
                        : ""}
                      )
                    </span>
                    {character.arcaneReadyYear !== undefined ? (
                      <div style={{ fontSize: "0.85em", marginTop: 2 }}>
                        {t("characters.arcaneReadyYear", { year: Math.ceil(character.arcaneReadyYear) })}
                      </div>
                    ) : null}
                    {arcaneScore >= ARCANE_CALAMITY_MIN ? (
                      <div style={{ fontSize: "0.85em", marginTop: 2 }}>
                        {t("characters.arcaneWorkings", {
                          spent: character.arcaneWorkingsSpent ?? 0,
                          budget: lifetimeCalamityBudget(supernaturalRace?.lifespan)
                        })}
                      </div>
                    ) : null}
                  </td>
                </tr>
                <tr>
                  <th style={{ padding: "4px 0" }} data-tip={t("characters.durabilityTip")}>
                    {t("characters.durability")}
                  </th>
                  <td>{supernatural.durability.toFixed(2)}</td>
                </tr>
              </>
            ) : null}
            <tr>
              <th style={{ padding: "4px 0" }} data-tip={t("characters.wealthTip")}>
                {t("characters.wealth")}
              </th>
              <td>{formatPrice(character.wealth ?? 0)}</td>
            </tr>
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.location")}</th>
              <td style={{ display: "flex", alignItems: "center" }}>
                {character.location !== undefined && burgs[character.location] && (
                  <span
                    data-tip={t("characters.zoomToLocation")}
                    className="icon-dot-circled pointer"
                    style={{ marginRight: "6px" }}
                    onClick={() => {
                      const b = burgs[character.location!];
                      getViewApi().zoomTo(b.x, b.y, 20, 2000);
                    }}
                  />
                )}
                {locationStr}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="tab" style={{ display: "flex", flexShrink: 0, marginTop: "10px" }}>
          {hasDnd5eTab ? (
            <button
              type="button"
              className={`options ${activeTab === "dnd5e" ? "active" : ""}`}
              onClick={() => setActiveTab("dnd5e")}
            >
              {t("characters.dnd5e")}
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`options ${activeTab === "profile" ? "active" : ""}`}
                onClick={() => setActiveTab("profile")}
              >
                {t("characters.profile")}
              </button>
              <button
                type="button"
                className={`options ${activeTab === "skills" ? "active" : ""}`}
                onClick={() => setActiveTab("skills")}
              >
                {t("characters.skills")}
              </button>
              <button
                type="button"
                className={`options ${activeTab === "craftSkills" ? "active" : ""}`}
                onClick={() => setActiveTab("craftSkills")}
              >
                {t("characters.craftSkills")}
              </button>
              <button
                type="button"
                className={`options ${activeTab === "personality" ? "active" : ""}`}
                onClick={() => setActiveTab("personality")}
              >
                {t("characters.personality")}
              </button>
              <button
                type="button"
                className={`options ${activeTab === "loadout" ? "active" : ""}`}
                onClick={() => setActiveTab("loadout")}
              >
                {t("characters.loadout")}
              </button>
              <button
                type="button"
                className={`options ${activeTab === "inventory" ? "active" : ""}`}
                onClick={() => setActiveTab("inventory")}
              >
                {t("characters.inventory")}
              </button>
              <button
                type="button"
                className={`options ${activeTab === "backstory" ? "active" : ""}`}
                onClick={() => setActiveTab("backstory")}
              >
                {t("characters.backstory")}
              </button>
              <button
                type="button"
                className={`options ${activeTab === "relationships" ? "active" : ""}`}
                onClick={() => setActiveTab("relationships")}
              >
                {t("characters.relationships")}
              </button>
              {hasStateAffinitiesTab ? (
                <button
                  type="button"
                  className={`options ${activeTab === "stateAffinities" ? "active" : ""}`}
                  onClick={() => setActiveTab("stateAffinities")}
                >
                  {t("characters.stateAffinities")}
                </button>
              ) : null}
            </>
          )}
        </div>

        {!hasDnd5eTab && activeTab === "profile" ? <div>{characterProfileContent}</div> : null}

        {activeTab === "skills" && (
          <div>
            {character.skills ? (
              <RadarChart
                data={[
                  {
                    axis: t("characters.artistry"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "artistry")
                      : character.skills.artistry
                  },
                  {
                    axis: t("characters.diplomacy"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "diplomacy")
                      : character.skills.diplomacy
                  },
                  {
                    axis: t("characters.engineering"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "engineering")
                      : character.skills.engineering
                  },
                  {
                    axis: t("characters.geography"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "geography")
                      : character.skills.geography
                  },
                  {
                    axis: t("characters.intrigue"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "intrigue")
                      : character.skills.intrigue
                  },
                  {
                    axis: t("characters.learning"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "learning")
                      : character.skills.learning
                  },
                  {
                    axis: t("characters.martial"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "martial")
                      : character.skills.martial
                  },
                  {
                    axis: t("characters.prowess"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "prowess")
                      : character.skills.prowess
                  },
                  {
                    axis: t("characters.stewardship"),
                    value: character.demonDominion
                      ? effectiveOvertDemonSkill(character, "stewardship")
                      : character.skills.stewardship
                  }
                ]}
                overlayData={
                  demonIdentity
                    ? [
                        { axis: t("characters.artistry"), value: effectiveDemonSecretSkill(character, "artistry") },
                        { axis: t("characters.diplomacy"), value: effectiveDemonSecretSkill(character, "diplomacy") },
                        {
                          axis: t("characters.engineering"),
                          value: effectiveDemonSecretSkill(character, "engineering")
                        },
                        { axis: t("characters.geography"), value: effectiveDemonSecretSkill(character, "geography") },
                        { axis: t("characters.intrigue"), value: effectiveDemonSecretSkill(character, "intrigue") },
                        { axis: t("characters.learning"), value: effectiveDemonSecretSkill(character, "learning") },
                        { axis: t("characters.martial"), value: effectiveDemonSecretSkill(character, "martial") },
                        { axis: t("characters.prowess"), value: effectiveDemonSecretSkill(character, "prowess") },
                        {
                          axis: t("characters.stewardship"),
                          value: effectiveDemonSecretSkill(character, "stewardship")
                        }
                      ]
                    : undefined
                }
              />
            ) : (
              <p>{t("characters.noSkills")}</p>
            )}
            <SpecializationPanel key={character.i} character={character} />
          </div>
        )}

        {hasDnd5eTab && activeTab === "dnd5e" ? (
          <div>
            <h4>{t("characters.dnd5e")}</h4>
            <table className="fmg-table character-details__table">
              <thead>
                <tr>
                  <th>{t("characters.ability")}</th>
                  <th>{t("characters.abilityScore")}</th>
                  <th>{t("characters.abilityModifier")}</th>
                </tr>
              </thead>
              <tbody>
                {dnd5ePreset.stats.map(stat => {
                  const score = getAbilityValue(character, stat.key) ?? stat.default;
                  const modifier = getDnd5eAbilityModifier(score);
                  return (
                    <tr key={stat.key}>
                      <th scope="row">
                        {stat.label} ({stat.key})
                      </th>
                      <td>{score}</td>
                      <td>{modifier >= 0 ? `+${modifier}` : modifier}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {activeTab === "craftSkills" &&
          (() => {
            const filteredCraftSkills = craftSkills.filter(skill => {
              if (craftCategory === "all") return true;
              return CRAFT_DOMAIN_TO_CATEGORY[skill.domain] === craftCategory;
            });

            return (
              <div>
                <p style={{ fontSize: "0.9em", marginTop: 0 }}>{t("characters.craftSkillsHint")}</p>

                {craftSkills.length ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "0.85rem" }}>
                    {CRAFT_SKILL_CATEGORIES.map(category => {
                      const count =
                        category === "all"
                          ? craftSkills.length
                          : craftSkills.filter(s => CRAFT_DOMAIN_TO_CATEGORY[s.domain] === category).length;
                      if (category !== "all" && count === 0) return null;
                      const isActive = craftCategory === category;
                      return (
                        <button
                          key={category}
                          type="button"
                          className={`options ${isActive ? "active" : ""}`}
                          style={{
                            padding: "0.2rem 0.6rem",
                            fontSize: "0.82em",
                            borderRadius: "4px",
                            cursor: "pointer"
                          }}
                          onClick={() => setCraftCategory(category)}
                        >
                          {t(`characters.craftSkillCategoryNames.${category}`, { defaultValue: category })}
                          <span style={{ marginLeft: "0.35rem", opacity: 0.75, fontSize: "0.85em" }}>({count})</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {filteredCraftSkills.length ? (
                  <table className="fmg-table character-details__table">
                    <thead>
                      <tr>
                        <th style={{ minWidth: "130px" }}>{t("characters.craftSkillDiscipline")}</th>
                        <th style={{ minWidth: "160px" }}>{t("characters.craftSkillProficiency")}</th>
                        <th>{t("characters.craftSkillAptitude")}</th>
                        <th>{t("characters.craftSkillTechniques")}</th>
                        <th>{t("characters.craftSkillLastPracticed")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCraftSkills.map(skill => {
                        const icon = CRAFT_DOMAIN_ICONS[skill.domain] ?? "🛠️";
                        const tierKey = getCraftSkillTierKey(skill.proficiency);
                        const techniques = skill.techniques.map(technique =>
                          t(`characters.craftTechniqueNames.${technique}`, { defaultValue: technique })
                        );
                        const leads = (skill.reconstructionLeads ?? []).map(lead => {
                          const technique = t(`characters.craftTechniqueNames.${lead.technique}`, {
                            defaultValue: lead.technique
                          });
                          return t("characters.craftSkillReconstructionLead", {
                            technique,
                            progress: Math.round(lead.progress * 100)
                          });
                        });
                        const allTechniques = [...techniques, ...leads];

                        return (
                          <tr key={`${skill.characterId}-${skill.domain}`}>
                            <td>
                              <span style={{ marginRight: "0.4rem" }}>{icon}</span>
                              <strong>
                                {t(`characters.craftSkillDomainNames.${skill.domain}`, { defaultValue: skill.domain })}
                              </strong>
                            </td>
                            <td>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                                <span style={{ fontWeight: "bold", minWidth: "2.1em", textAlign: "right" }}>
                                  {Math.round(skill.proficiency)}
                                </span>
                                <div
                                  style={{
                                    flex: 1,
                                    height: "6px",
                                    backgroundColor: "rgba(128, 128, 128, 0.25)",
                                    borderRadius: "3px",
                                    overflow: "hidden",
                                    minWidth: "35px"
                                  }}
                                >
                                  <div
                                    style={{
                                      width: `${Math.min(100, Math.max(0, skill.proficiency))}%`,
                                      height: "100%",
                                      backgroundColor:
                                        skill.proficiency >= 80
                                          ? "var(--gold-color, #e6b800)"
                                          : skill.proficiency >= 50
                                            ? "var(--accent-color, #4a90e2)"
                                            : "var(--text-muted, #888)"
                                    }}
                                  />
                                </div>
                                <span
                                  style={{
                                    fontSize: "0.78em",
                                    color: "var(--text-muted, #777)",
                                    whiteSpace: "nowrap"
                                  }}
                                >
                                  {t(`characters.craftSkillTierNames.${tierKey}`, { defaultValue: tierKey })}
                                </span>
                              </div>
                            </td>
                            <td>
                              <span className={`aptitude-badge aptitude-badge--${skill.aptitude}`}>
                                {t(`characters.craftSkillAptitudeNames.${skill.aptitude}`, {
                                  defaultValue: skill.aptitude
                                })}
                              </span>
                            </td>
                            <td>
                              {allTechniques.length > 0 ? (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem" }}>
                                  {allTechniques.map(item => (
                                    <span
                                      key={`${skill.characterId}-${skill.domain}-${item}`}
                                      style={{
                                        display: "inline-block",
                                        padding: "0.1rem 0.35rem",
                                        borderRadius: "3px",
                                        fontSize: "0.85em",
                                        backgroundColor:
                                          item.includes("復元") || item.includes("reconstruction")
                                            ? "rgba(220, 160, 20, 0.15)"
                                            : "rgba(74, 144, 226, 0.12)",
                                        border: "1px solid rgba(128, 128, 128, 0.2)"
                                      }}
                                    >
                                      {item}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span style={{ color: "var(--text-muted, #888)", fontSize: "0.85em" }}>
                                  {t("characters.craftSkillNone")}
                                </span>
                              )}
                            </td>
                            <td>
                              {skill.lastPracticedYear === undefined
                                ? t("characters.notAvailable")
                                : t("characters.craftSkillLastPracticedValue", { year: skill.lastPracticedYear })}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <p>{t("characters.noCraftSkills")}</p>
                )}
              </div>
            );
          })()}

        {activeTab === "personality" && (
          <div>
            {character.personality ? (
              <>
                <RadarChart
                  data={[
                    { axis: t("characters.boldness"), value: character.personality.boldness },
                    { axis: t("characters.compassion"), value: character.personality.compassion },
                    { axis: t("characters.confidence"), value: character.personality.confidence ?? 0 },
                    { axis: t("characters.energy"), value: character.personality.energy },
                    { axis: t("characters.greed"), value: character.personality.greed },
                    { axis: t("characters.guile"), value: character.personality.guile },
                    { axis: t("characters.honor"), value: character.personality.honor },
                    { axis: t("characters.piety"), value: character.personality.piety },
                    { axis: t("characters.rationality"), value: character.personality.rationality },
                    { axis: t("characters.sociability"), value: character.personality.sociability },
                    { axis: t("characters.vengefulness"), value: character.personality.vengefulness },
                    { axis: t("characters.zeal"), value: character.personality.zeal }
                  ]}
                  overlayData={
                    demonIdentity
                      ? [
                          { axis: t("characters.boldness"), value: demonIdentity.personality.boldness },
                          { axis: t("characters.compassion"), value: demonIdentity.personality.compassion },
                          { axis: t("characters.confidence"), value: demonIdentity.personality.confidence ?? 0 },
                          { axis: t("characters.energy"), value: demonIdentity.personality.energy },
                          { axis: t("characters.greed"), value: demonIdentity.personality.greed },
                          { axis: t("characters.guile"), value: demonIdentity.personality.guile },
                          { axis: t("characters.honor"), value: demonIdentity.personality.honor },
                          { axis: t("characters.piety"), value: demonIdentity.personality.piety },
                          { axis: t("characters.rationality"), value: demonIdentity.personality.rationality },
                          { axis: t("characters.sociability"), value: demonIdentity.personality.sociability },
                          { axis: t("characters.vengefulness"), value: demonIdentity.personality.vengefulness },
                          { axis: t("characters.zeal"), value: demonIdentity.personality.zeal }
                        ]
                      : undefined
                  }
                />
                <PersonalityFlavorTabs
                  key={character.i}
                  character={character}
                  norms={cultures.find(culture => culture.i === character.culture)?.romanceNorms}
                />
              </>
            ) : (
              <p>{t("characters.noPersonality")}</p>
            )}
          </div>
        )}

        {activeTab === "loadout" && (
          <div>
            <p style={{ fontSize: "0.9em", marginTop: 0 }}>{t("characters.loadoutHint")}</p>
            {equipError ? (
              <p style={{ color: "#ff6b6b", fontSize: "0.9em" }} role="alert">
                {equipError}
              </p>
            ) : null}
            <table className="fmg-table character-details__table">
              <thead>
                <tr>
                  <th>{t("characters.loadoutSlot")}</th>
                  <th>{t("characters.good")}</th>
                  <th data-tip={t("characters.loadoutQualityTip")}>{t("characters.loadoutQuality")}</th>
                  <th>{t("characters.loadoutSource")}</th>
                  <th>{t("characters.loadoutActions")}</th>
                </tr>
              </thead>
              <tbody>
                {LOADOUT_SLOT_IDS.map(slot => {
                  const item = character.loadout?.[slot];
                  const good = item ? goodById.get(item.goodId) : undefined;
                  const goodName = good
                    ? t(`economy.goods.names.${good.name}`, { defaultValue: good.name })
                    : item
                      ? t("characters.goodId", { id: item.goodId })
                      : t("characters.loadoutEmpty");
                  const eligibleRows = inventoryRows.filter(row => isGoodEligibleForSlot(slot, row.goodName));
                  return (
                    <tr key={slot}>
                      <td>{t(`characters.${slotLabelKey(slot)}`)}</td>
                      <td>
                        {item && good ? (
                          <>
                            <svg aria-hidden="true" width="1.3em" height="1.3em" className="goodIcon">
                              <use href={`#${good.icon}`} x="10%" y="10%" width="80%" height="80%" />
                            </svg>{" "}
                            {goodName}
                            {item.styleKey ? (
                              <span style={{ fontSize: "0.85em", marginLeft: 6 }}>
                                ({t(`characters.styleKeys.${item.styleKey}`, { defaultValue: item.styleKey })})
                              </span>
                            ) : null}
                          </>
                        ) : (
                          goodName
                        )}
                      </td>
                      <td>
                        {item ? (
                          <select
                            aria-label={t("characters.loadoutQuality")}
                            value={item.quality}
                            disabled={!!character.dead}
                            onChange={event => handleSetQuality(slot, Number(event.target.value))}
                          >
                            {QUALITY_OPTIONS.map(q => (
                              <option key={q} value={q}>
                                {t("characters.loadoutQualityValue", { quality: q })}
                              </option>
                            ))}
                          </select>
                        ) : (
                          t("characters.notAvailable")
                        )}
                      </td>
                      <td>{item ? t(`characters.${sourceLabelKey(item.source)}`) : t("characters.notAvailable")}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {item ? (
                          <button
                            type="button"
                            className="button"
                            disabled={!!character.dead}
                            onClick={() => handleUnequip(slot)}
                            data-tip={
                              item.source === "equipped"
                                ? t("characters.unequipReturnTip")
                                : t("characters.unequipDiscardTip")
                            }
                          >
                            {t("characters.unequip")}
                          </button>
                        ) : null}{" "}
                        {eligibleRows.length > 0 && !character.dead ? (
                          <select
                            aria-label={t("characters.equipFromInventory")}
                            defaultValue=""
                            onChange={event => {
                              const goodId = Number(event.target.value);
                              const row = eligibleRows.find(r => r.goodId === goodId);
                              event.target.value = "";
                              if (Number.isFinite(goodId) && goodId > 0) {
                                handleEquip(slot, goodId, { goodName: row?.goodName });
                              }
                            }}
                          >
                            <option value="" disabled>
                              {t("characters.equipFromInventory")}
                            </option>
                            {eligibleRows.map(row => (
                              <option key={row.goodId} value={row.goodId}>
                                {t(`economy.goods.names.${row.goodName}`, { defaultValue: row.goodName })} ×{row.units}
                              </option>
                            ))}
                          </select>
                        ) : !item ? (
                          <span style={{ fontSize: "0.85em" }}>{t("characters.noEligibleInventory")}</span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === "inventory" && (
          <div>
            {equipError && activeTab === "inventory" ? (
              <p style={{ color: "#ff6b6b", fontSize: "0.9em" }} role="alert">
                {equipError}
              </p>
            ) : null}
            {inventoryRows.length ? (
              <table className="fmg-table character-details__table">
                <thead>
                  <tr>
                    <th>{t("characters.good")}</th>
                    <th>{t("characters.quantity")}</th>
                    <th data-tip={t("characters.purchasePriceTip")}>{t("characters.purchasePrice")}</th>
                    <th>{t("characters.inventoryValue")}</th>
                    <th>{t("characters.loadoutActions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {inventoryRows.map(row => {
                    const goodName = t(`economy.goods.names.${row.goodName}`, { defaultValue: row.goodName });
                    const equipSlot = findSlotForGoodName(row.goodName);
                    return (
                      <tr key={row.goodId}>
                        <td title={row.unit}>
                          <svg aria-hidden="true" width="1.3em" height="1.3em" className="goodIcon">
                            <use href={`#${row.goodIcon}`} x="10%" y="10%" width="80%" height="80%" />
                          </svg>{" "}
                          {goodName}
                        </td>
                        <td>{row.units}</td>
                        <td>
                          {row.averageUnitCost === null
                            ? t("characters.notAvailable")
                            : formatPrice(row.averageUnitCost)}
                        </td>
                        <td>
                          {row.averageUnitCost === null
                            ? t("characters.notAvailable")
                            : formatPrice(row.units * row.averageUnitCost)}
                        </td>
                        <td>
                          {equipSlot && !character.dead ? (
                            <button
                              type="button"
                              className="button"
                              onClick={() => handleEquip(equipSlot, row.goodId, { goodName: row.goodName })}
                              data-tip={t("characters.equipTip", {
                                slot: t(`characters.${slotLabelKey(equipSlot)}`)
                              })}
                            >
                              {t("characters.equip")}
                            </button>
                          ) : (
                            t("characters.notAvailable")
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p>{t("characters.noInventory")}</p>
            )}
          </div>
        )}

        {character.marriages && character.marriages.length > 0 && (
          <>
            <h3>{t("characters.dynasticTies")}</h3>
            <ul>
              {character.marriages.map(stateId => (
                <li key={`m-${stateId}`}>
                  {t("characters.marriedInto", { state: states[stateId]?.name ?? t("characters.unknown") })}
                </li>
              ))}
            </ul>
          </>
        )}

        {hasStateAffinitiesTab && activeTab === "stateAffinities" && (
          <>
            <h3>{t("characters.stateAffinities")}</h3>
            {character.affinities && Object.keys(character.affinities).length > 0 ? (
              <ul>
                {Object.entries(character.affinities).map(([stateIdStr, score]) => {
                  const stateId = Number(stateIdStr);
                  const state = states[stateId];
                  if (!state || state.removed) return null;

                  const text = getAffinityText(score);
                  return (
                    <li key={`aff-${stateId}`}>
                      <strong>{state.name}:</strong> {t("characters.affinity", { score, affinity: text })}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>{t("characters.noAffinities")}</p>
            )}
          </>
        )}

        {activeTab === "backstory" && backstory && (
          <>
            <h3>{t("characters.backstory")}</h3>
            <table className="fmg-table fmg-property-table character-details__table">
              <tbody>
                <tr>
                  <th style={{ width: "120px", padding: "4px 0" }}>{t("characters.socialStratum")}</th>
                  <td>{t(`characters.socialStratumNames.${backstory.origin.socialStratum}`)}</td>
                </tr>
                <tr>
                  <th style={{ padding: "4px 0" }}>{t("characters.estateStatus")}</th>
                  <td>{t(`characters.estateStatusNames.${backstory.origin.estateStatus}`)}</td>
                </tr>
                <tr>
                  <th style={{ padding: "4px 0" }}>{t("characters.birthPlace")}</th>
                  <td>{formatBurgPlace(backstory.origin.birthBurgId)}</td>
                </tr>
                <tr>
                  <th style={{ padding: "4px 0" }}>{t("characters.homePlace")}</th>
                  <td>{formatBurgPlace(backstory.origin.homeBurgId)}</td>
                </tr>
                <tr>
                  <th style={{ padding: "4px 0" }}>{t("characters.raisedIn")}</th>
                  <td>{t(`characters.raisedInNames.${backstory.origin.raisedIn}`)}</td>
                </tr>
                {(backstory.origin.lineageName || dynasty) && (
                  <tr>
                    <th style={{ padding: "4px 0" }}>{t("characters.lineage")}</th>
                    <td>
                      {backstory.origin.lineageName ?? dynasty?.name}
                      {dynasty?.motto ? <span style={{ fontStyle: "italic" }}> — {dynasty.motto}</span> : null}
                    </td>
                  </tr>
                )}
                {backstory.hooks && backstory.hooks.length > 0 && (
                  <tr>
                    <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.flavorHooks")}</th>
                    <td>
                      <ul style={{ margin: 0, paddingLeft: "1.1em" }}>
                        {backstory.hooks.map((hook, index) => {
                          const text = formatFlavorHook(hook, t, character);
                          return <li key={typeof hook === "string" ? hook : `${hook.id}-${index}`}>{text}</li>;
                        })}
                      </ul>
                    </td>
                  </tr>
                )}
                {backstory.bonds && backstory.bonds.length > 0 && (
                  <tr>
                    <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.bonds")}</th>
                    <td>
                      <ul style={{ margin: 0, listStyleType: "none", padding: 0 }}>
                        {backstory.bonds.map(bond => {
                          const targetChar =
                            bond.targetType === "character" ? characters.find(c => c.i === bond.targetId) : undefined;
                          const kindLabel = t(`characters.bondKindNames.${bond.kind}`, {
                            defaultValue: bond.kind
                          });
                          return (
                            <li key={`${bond.kind}-${bond.targetType}-${bond.targetId}`}>
                              {kindLabel}
                              {": "}
                              {targetChar ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenLinkedCharacter(targetChar.i)}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    padding: 0,
                                    color: "inherit",
                                    font: "inherit",
                                    fontWeight: "bold",
                                    textDecoration: "underline",
                                    cursor: "pointer"
                                  }}
                                >
                                  {targetChar.name}
                                </button>
                              ) : (
                                `${bond.targetType} ${bond.targetId}`
                              )}
                              {" ("}
                              {bond.strength}
                              {")"}
                            </li>
                          );
                        })}
                      </ul>
                    </td>
                  </tr>
                )}
                <tr>
                  <th style={{ padding: "4px 0" }}>{t("characters.commitmentPrimary")}</th>
                  <td>
                    {t(`characters.commitmentKindNames.${backstory.commitment.primary.kind}`)}
                    {backstory.commitment.secondary
                      ? ` / ${t(`characters.commitmentKindNames.${backstory.commitment.secondary.kind}`)}`
                      : ""}
                  </td>
                </tr>
                <tr>
                  <th style={{ padding: "4px 0" }}>{t("characters.commitmentIntensity")}</th>
                  <td>{backstory.commitment.intensity}</td>
                </tr>
                <tr>
                  <th style={{ padding: "4px 0" }}>{t("characters.conflictPolicy")}</th>
                  <td>{t(`characters.conflictPolicyNames.${backstory.commitment.conflictPolicy}`)}</td>
                </tr>
                {profileRows.map(row => (
                  <tr key={row.key}>
                    <th style={{ padding: "4px 0", verticalAlign: "top" }}>{row.label}</th>
                    <td>{row.value}</td>
                  </tr>
                ))}
                <tr>
                  <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.likes")}</th>
                  <td>
                    {backstory.tastes
                      .filter(taste => taste.polarity === "like")
                      .slice()
                      .sort((a, b) => b.intensity - a.intensity)
                      .map(taste => {
                        return formatCharacterTaste(taste, t);
                      })
                      .join(", ") || t("characters.notAvailable")}
                  </td>
                </tr>
                <tr>
                  <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.dislikes")}</th>
                  <td>
                    {backstory.tastes
                      .filter(taste => taste.polarity === "dislike")
                      .slice()
                      .sort((a, b) => b.intensity - a.intensity)
                      .map(taste => {
                        return formatCharacterTaste(taste, t);
                      })
                      .join(", ") || t("characters.notAvailable")}
                  </td>
                </tr>
              </tbody>
            </table>
          </>
        )}

        {activeTab === "relationships" && (
          <>
            <h3>{t("characters.characterSolidarity")}</h3>
            <p style={{ marginTop: 0, fontSize: "0.9em" }}>{t("characters.solidarityHint")}</p>
            {solidarityEntries.length > 0 ? (
              <div style={{ overflow: "auto", maxHeight: "280px", marginBottom: "10px" }}>
                <table className="fmg-table character-details__table character-details__relation-table">
                  <thead>
                    <tr>
                      <th>{t("characters.name")}</th>
                      <th style={{ textAlign: "right" }}>{t("characters.score")}</th>
                      <th>{t("characters.relation")}</th>
                      <th>{t("characters.titleOrRole")}</th>
                      <th style={{ textAlign: "right" }}>{t("characters.age")}</th>
                      <th>{t("characters.gender")}</th>
                      <th>{t("characters.socialStratum")}</th>
                      <th>{t("characters.sameCountry")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {solidarityEntries.map(({ other, score }) => {
                      const band = getSolidarityBand(score);
                      const office = getOfficeLabel(other);
                      const sameCountry = getCountryStateId(character) === getCountryStateId(other);
                      const stratum = other.backstory?.origin.socialStratum;
                      return (
                        <tr key={`sol-${other.i}`}>
                          <td>
                            <button
                              type="button"
                              className="pointer"
                              data-tip={t("characters.openCharacterDetails")}
                              onClick={() => handleOpenLinkedCharacter(other.i)}
                              style={{
                                background: "none",
                                border: "none",
                                padding: 0,
                                margin: 0,
                                color: "inherit",
                                font: "inherit",
                                fontWeight: "bold",
                                textDecoration: "underline",
                                cursor: "pointer"
                              }}
                            >
                              {other.name}
                            </button>
                          </td>
                          <td style={{ textAlign: "right" }}>{score}</td>
                          <td>{t(`characters.solidarityBand.${band}`)}</td>
                          <td>{office || t("characters.notAvailable")}</td>
                          <td style={{ textAlign: "right" }}>{formatCharacterAge(other)}</td>
                          <td>{t(`characters.${other.gender}`)}</td>
                          <td>
                            {stratum ? t(`characters.socialStratumNames.${stratum}`) : t("characters.notAvailable")}
                          </td>
                          <td>{sameCountry ? t("characters.yes") : t("characters.no")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>{t("characters.noSolidarity")}</p>
            )}

            <h3>{t("characters.characterFavor")}</h3>
            <p style={{ marginTop: 0, fontSize: "0.9em" }}>{t("characters.favorHint")}</p>
            {favorEntries.length > 0 ? (
              <div style={{ overflow: "auto", maxHeight: "280px", marginBottom: "10px" }}>
                <table className="fmg-table character-details__table character-details__relation-table">
                  <thead>
                    <tr>
                      <th>{t("characters.name")}</th>
                      <th style={{ textAlign: "right" }}>{t("characters.score")}</th>
                      <th>{t("characters.relation")}</th>
                      <th>{t("characters.titleOrRole")}</th>
                      <th style={{ textAlign: "right" }}>{t("characters.age")}</th>
                      <th>{t("characters.gender")}</th>
                      <th>{t("characters.socialStratum")}</th>
                      <th>{t("characters.sameCountry")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {favorEntries.map(({ other, score }) => {
                      const band = getFavorBand(score);
                      const office = getOfficeLabel(other);
                      const sameCountry = getCountryStateId(character) === getCountryStateId(other);
                      const stratum = other.backstory?.origin.socialStratum;
                      return (
                        <tr key={`favor-${other.i}`}>
                          <td>
                            <button
                              type="button"
                              className="pointer"
                              data-tip={t("characters.openCharacterDetails")}
                              onClick={() => handleOpenLinkedCharacter(other.i)}
                              style={{
                                background: "none",
                                border: "none",
                                padding: 0,
                                margin: 0,
                                color: "inherit",
                                font: "inherit",
                                fontWeight: "bold",
                                textDecoration: "underline",
                                cursor: "pointer"
                              }}
                            >
                              {other.name}
                            </button>
                          </td>
                          <td style={{ textAlign: "right" }}>{score}</td>
                          <td>{t(`characters.favorBand.${band}`)}</td>
                          <td>{office || t("characters.notAvailable")}</td>
                          <td style={{ textAlign: "right" }}>{formatCharacterAge(other)}</td>
                          <td>{t(`characters.${other.gender}`)}</td>
                          <td>
                            {stratum ? t(`characters.socialStratumNames.${stratum}`) : t("characters.notAvailable")}
                          </td>
                          <td>{sameCountry ? t("characters.yes") : t("characters.no")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>{t("characters.noFavor")}</p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
};
