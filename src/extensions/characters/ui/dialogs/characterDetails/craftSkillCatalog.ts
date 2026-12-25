export const CRAFT_SKILL_DOMAINS = [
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

export const CRAFT_DOMAIN_ICONS: Readonly<Record<string, string>> = {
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

export const CRAFT_SKILL_CATEGORIES = [
  "all",
  "metallurgy",
  "masonry",
  "woodworking",
  "textiles",
  "ceramicsPrecision",
  "scholarlyChemical"
] as const;

export type CraftSkillCategory = (typeof CRAFT_SKILL_CATEGORIES)[number];

export const CRAFT_DOMAIN_TO_CATEGORY: Readonly<Record<string, Exclude<CraftSkillCategory, "all">>> = {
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

export function getCraftSkillTierKey(proficiency: number): string {
  if (proficiency < 20) return "apprentice";
  if (proficiency < 50) return "journeyman";
  if (proficiency < 80) return "craftsman";
  if (proficiency < 95) return "master";
  return "grandmaster";
}
