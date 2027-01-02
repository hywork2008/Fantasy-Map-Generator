import type { Character, CharacterRole, CharacterRoleClass } from "@/extensions/characters/characterTypes";
import {
  characterPublicEpithetId,
  INFLECTED_IDS,
  landedSovereignTitle,
  sovereignEpithetStem,
  UNDER_REGENCY_SUFFIX
} from "@/extensions/characters/epithetCatalog";
import i18n from "@/i18n";

/** Stable filter options for the Characters Overview title/role dropdown. */
export const CHARACTER_ROLE_CLASS_FILTERS: readonly CharacterRoleClass[] = [
  "ruler",
  "province_lord",
  "central_officer",
  "commander",
  "religious",
  "merchant",
  "ordinary"
] as const;

/** Guild-specific entries in Characters Overview's Title / Role filter. */
export const GUILD_ROLE_FILTERS = ["guildMember", "guildMaster", "guildApprentice"] as const;
export type GuildRoleFilter = (typeof GUILD_ROLE_FILTERS)[number];
export type CharacterOverviewRoleFilter = CharacterRoleClass | GuildRoleFilter;

/** Keeps the standard social-role classes and the current guild-role views in one dropdown. */
export const CHARACTER_OVERVIEW_ROLE_FILTERS: readonly CharacterOverviewRoleFilter[] = [
  ...CHARACTER_ROLE_CLASS_FILTERS,
  ...GUILD_ROLE_FILTERS
];

const TITLE_KEY_BY_ENGLISH: Readonly<Record<string, string>> = {
  King: "king",
  Queen: "queen",
  Emperor: "emperor",
  Empress: "empress",
  Khan: "khan",
  Khatun: "khatun",
  Bey: "bey",
  Begum: "begum",
  Tsar: "tsar",
  Tsarina: "tsarina",
  Caliph: "caliph",
  Emir: "emir",
  Emira: "emira",
  Shogun: "shogun",
  Despot: "despot",
  Despotissa: "despotissa",
  Satrap: "satrap",
  "Grand Duke": "grandDuke",
  "Grand Duchess": "grandDuchess",
  Duke: "duke",
  Duchess: "duchess",
  Prince: "prince",
  Princess: "princess",
  Margrave: "margrave",
  Margravine: "margravine",
  "Lord Protector": "lordProtector",
  "Lady Protector": "ladyProtector",
  President: "president",
  Chairman: "chairman",
  Chairwoman: "chairwoman",
  "High Priest": "highPriest",
  "High Priestess": "highPriestess",
  Warlord: "warlord",
  Count: "count",
  Countess: "countess",
  Earl: "earl",
  Sheriff: "sheriff",
  Mormaer: "mormaer",
  Thane: "thane",
  Landgrave: "landgrave",
  Landgravine: "landgravine",
  Baron: "baron",
  Baroness: "baroness",
  Captain: "captain",
  Seneschal: "seneschal",
  Vicar: "vicar",
  Dean: "dean",
  Governor: "governor",
  Prefect: "prefect",
  Magistrate: "magistrate",
  Councilor: "councilor",
  Chief: "chief",
  Elder: "elder",
  Chieftain: "chieftain",
  Lord: "lord",
  Lady: "lady",
  Warden: "warden",
  "Clan Chief": "clanChief",
  Steward: "steward",
  Chancellor: "chancellor",
  Marshal: "marshal",
  Spymaster: "spymaster",
  "Court Chaplain": "courtChaplain",
  "Prime Minister": "primeMinister",
  "Minister of Foreign Affairs": "ministerOfForeignAffairs",
  "Minister of War": "ministerOfWar",
  "Minister of Finance": "ministerOfFinance",
  "Director of Intelligence": "directorOfIntelligence",
  Commander: "commander",
  General: "general",
  Knight: "knight",
  Admiral: "admiral",
  Regent: "regent",
  Patrician: "patrician",
  // Roster role names written by the roster providers (characters/roster, nobility/holdings).
  Khagan: "khagan",
  Mayor: "mayor",
  Castellan: "castellan",
  Cleric: "cleric",
  Merchant: "merchant",
  "Company Head": "companyHead",
  Secretary: "secretary",
  Bodyguard: "bodyguard",
  "Religious Head": "religiousHead",
  Bishop: "bishop",
  "Parish Rector": "parishRector",
  "Parish Priest": "parishPriest",
  Sysselman: "sysselman",
  Ispan: "ispan",
  Podesta: "podesta",
  Consul: "consul",
  Burgrave: "burgrave",
  "Order Master": "orderMaster",
  Abbot: "abbot",
  Abbess: "abbess",
  "Knight Banneret": "knightBanneret",
  Magnate: "magnate",
  Rector: "rector",
  Soldier: "soldier",
  Sailor: "sailor",
  "Household Knight": "householdKnight"
};

const ROLE_KEY_BY_KIND: Readonly<Record<string, string>> = {
  marketManager: "marketManager",
  marketRivalMerchant: "marketRivalMerchant",
  burgMarketMerchant: "marketMerchant",
  guildMaster: "guildMaster",
  guildApprentice: "guildApprentice",
  courtPainter: "courtPainter",
  merchantOrganizationHead: "merchantCompanyHead",
  merchantOrganizationSecretary: "merchantCompanySecretary",
  merchantOrganizationBodyguard: "merchantCompanyBodyguard",
  merchantOrganizationExecutive: "merchantCompanyExecutive",
  merchantOrganizationAgent: "merchantCompanyAgent",
  workshopResearcher: "workshopResearcher",
  mineLaborer: "mineLaborer",
  trialMachinist: "trialMachinist",
  escortGuard: "escortGuard"
};

const ROLE_KEY_BY_LABEL: Readonly<Record<string, string>> = {
  "Market Manager": "marketManager",
  "Market Rival Merchant": "marketRivalMerchant",
  "Market Merchant": "marketMerchant",
  "Guild Master": "guildMaster",
  "Guild Apprentice": "guildApprentice",
  "Merchant Company Head": "merchantCompanyHead",
  "Merchant Company Secretary": "merchantCompanySecretary",
  "Merchant Company Bodyguard": "merchantCompanyBodyguard",
  "Merchant Company Executive": "merchantCompanyExecutive",
  "Merchant Company Agent": "merchantCompanyAgent"
};

export { UNDER_REGENCY_SUFFIX };

/** Resolves the English title saved in world data without changing that persisted data. */
export function getCharacterTitleLabel(title: string): string {
  const isUnderRegency = title.endsWith(UNDER_REGENCY_SUFFIX);
  const baseTitle = isUnderRegency ? title.slice(0, -UNDER_REGENCY_SUFFIX.length) : title;
  const titleKey = TITLE_KEY_BY_ENGLISH[baseTitle];
  const label = titleKey ? i18n.t(`characters.titleNames.${titleKey}`) : baseTitle;

  return isUnderRegency ? i18n.t("characters.titleUnderRegency", { title: label }) : label;
}

/** Resolves stable role kinds first, preserving custom extension labels as a fallback. */
export function getCharacterRoleLabel(role: Pick<CharacterRole, "kind" | "label">): string {
  const roleKey = ROLE_KEY_BY_KIND[role.kind] ?? ROLE_KEY_BY_LABEL[role.label];
  if (roleKey) return i18n.t(`characters.roleNames.${roleKey}`);
  const titleKey = TITLE_KEY_BY_ENGLISH[role.label];
  if (titleKey) return i18n.t(`characters.titleNames.${titleKey}`);
  return role.label;
}

/** Resolves the English role name saved in a world roster; custom names stay as written. */
export function getRosterRoleLabel(name: string): string {
  const roleKey = ROLE_KEY_BY_LABEL[name];
  return roleKey ? i18n.t(`characters.roleNames.${roleKey}`) : getCharacterTitleLabel(name);
}

/**
 * Localized label for a semantic role class used by overview filters.
 * Groups display titles that differ only by culture (King / Emperor / Khan → Ruler).
 */
export function getCharacterRoleClassLabel(roleClass: CharacterRoleClass): string {
  return i18n.t(`characters.roleClassNames.${roleClass}`);
}

/** Localized label for every current Characters Overview Title / Role filter option. */
export function getCharacterOverviewRoleFilterLabel(filter: CharacterOverviewRoleFilter): string {
  if (filter === "guildMember" || filter === "guildMaster" || filter === "guildApprentice") {
    return i18n.t(`characters.roleFilterNames.${filter}`);
  }
  return getCharacterRoleClassLabel(filter);
}

/** ` (二つ名)` suffix, or empty when the character has no public epithet. */
export function getCharacterEpithetSuffix(
  character: Pick<Character, "titles" | "roles" | "courtEpithetId" | "militaryRecord" | "epithets">
): string {
  const id = characterPublicEpithetId(character);
  return id ? ` (${formatEpithetLabel(id, character)})` : "";
}

export function formatEpithetLabel(id: string, character: Pick<Character, "titles"> = { titles: [] }): string {
  const lang = i18n.language ?? "en";
  if (INFLECTED_IDS.has(id) && lang.startsWith("ja")) {
    const title = landedSovereignTitle(character);
    const stem = title ? sovereignEpithetStem(title) : "lord";
    return i18n.t(`characters.epithetStems.${id}.${stem}`);
  }
  return i18n.t(`characters.epithetNames.${id}`);
}
