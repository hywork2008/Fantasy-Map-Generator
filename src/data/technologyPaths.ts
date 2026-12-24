import type { TechnologyStage } from "@/generators/technologyTypes";
import type { EconomyRegionProfile } from "@/types/economyRegion";

/**
 * When the technologies of the shared graph (technologyDefinitions.ts) came to a region (docs/plan/technology-path-japan.md
 * §4.1). The historical period's start stages are Europe's, so Europe has no path of its own; a technology a path does
 * not list starts as the period has it.
 */
export interface TechnologyPath {
  /** The years from which a technology stands at a stage, oldest first; before the first one it is locked. */
  readonly timelines: Readonly<Record<string, TechnologyTimeline>>;
  /**
   * Technologies that came from abroad, by the year: from then on a State gets the timeline's stages while the
   * simulation runs, whatever it lacks of its own (technologyArrival.ts). The others it has to work out itself.
   */
  readonly fromAbroad: Readonly<Record<string, number>>;
  /** From this year on the region starts as the period has it: its timelines end before. */
  readonly until: number;
  /**
   * Share of the archers a State levies that gives way to its gunners as mass firearms spread (military-generator.ts).
   * Absent = archers serve on beside the first guns, as on every other map.
   */
  readonly archersReplacedByGuns?: number;
}
export type TechnologyTimeline = readonly (readonly [year: number, stage: TechnologyStage])[];

/**
 * Japan's guns and powder (§3.1, §4.2). The gun came in 1543 and was made there the next year; the first wounds surely
 * by guns are of 1563, gunners fought in bodies of their own from the 1570s, and in 1600 guns gave 80% of the missile
 * wounds (Conlan 2010). Cannon stayed few and bought until the 1840s.
 */
const JAPAN_GUNS = {
  blackPowder: [
    [1274, "known"],
    [1543, "demonstrated"],
    [1560, "adopted"],
    [1600, "diffused"]
  ],
  cornedPowder: [
    [1543, "known"],
    [1555, "demonstrated"],
    [1575, "adopted"],
    [1600, "diffused"]
  ],
  massFirearms: [
    [1543, "known"],
    [1555, "demonstrated"],
    [1575, "adopted"],
    [1600, "diffused"]
  ],
  saltpeterProduction: [
    [1543, "known"],
    [1557, "demonstrated"],
    [1570, "adopted"],
    [1650, "diffused"]
  ],
  cannonFoundry: [
    [1576, "known"],
    [1842, "demonstrated"],
    [1852, "adopted"],
    [1865, "diffused"]
  ],
  artilleryTactics: [
    [1600, "known"],
    [1842, "demonstrated"],
    [1860, "adopted"]
  ],
  gunpowderFortification: [
    [1576, "known"],
    [1600, "demonstrated"],
    [1857, "adopted"]
  ],
  navalGunnery: [
    [1578, "known"],
    [1855, "demonstrated"],
    [1870, "adopted"]
  ]
} as const satisfies Record<string, TechnologyTimeline>;

/**
 * Crafts, letters and trade (§4.3): silver cupellation at Iwami in 1533, the first spirits seen in 1546, movable type
 * and then the block-printed trade of Kyoto in the 1620s-30s, the calendar of 1685, the Osaka exchange houses of 1662-70
 * and Dojima's rice futures of 1730, and water mills in trade use from the middle of the Edo period. Clover came as a
 * fodder crop to Hokkaido after 1868.
 */
const JAPAN_CRAFTS_AND_LETTERS = {
  fourCourseRotation: [
    [1875, "known"],
    [1900, "demonstrated"]
  ],
  improvedMining: [
    [1400, "known"],
    [1533, "demonstrated"],
    [1600, "adopted"],
    [1650, "diffused"]
  ],
  highTempFurnace: [
    [1400, "adopted"],
    [1700, "diffused"]
  ],
  mechanicalWorkshops: [
    [1400, "known"],
    [1720, "demonstrated"],
    [1800, "adopted"],
    [1880, "diffused"]
  ],
  urbanCoveredDrainage: [
    [1450, "known"],
    [1583, "demonstrated"],
    [1650, "adopted"]
  ],
  recordReplication: [
    [1200, "known"],
    [1600, "demonstrated"],
    [1630, "adopted"],
    [1670, "diffused"]
  ],
  distillation: [
    [1546, "known"],
    [1600, "adopted"],
    [1700, "diffused"]
  ],
  mathAstronomyGeography: [
    [1400, "known"],
    [1618, "demonstrated"],
    [1685, "adopted"],
    [1800, "diffused"]
  ],
  commercialFinance: [
    [1300, "known"],
    [1662, "demonstrated"],
    [1730, "adopted"],
    [1800, "diffused"]
  ],
  mineSurveyAndDrainage: [
    [1650, "known"],
    [1696, "demonstrated"],
    [1870, "adopted"]
  ],
  coalFuelSupply: [
    [1700, "known"],
    [1721, "demonstrated"],
    [1870, "adopted"],
    [1890, "diffused"]
  ],
  factoryOrganization: [
    [1800, "known"],
    [1830, "demonstrated"],
    [1872, "adopted"]
  ],
  selectiveLivestockBreeding: [
    [1875, "known"],
    [1900, "demonstrated"]
  ]
} as const satisfies Record<string, TechnologyTimeline>;

/**
 * The sea (§4.3): ships went to Ming China, then to South-east Asia under the red seals of 1604, until going abroad was
 * forbidden in 1635; large ships and ocean voyages came back after 1853.
 */
const JAPAN_SEA = {
  oceanNavigation: [
    [1400, "known"],
    [1604, "demonstrated"],
    [1635, "known"],
    [1855, "demonstrated"],
    [1870, "adopted"],
    [1896, "diffused"]
  ],
  oceanGoingHulls: [
    [1400, "known"],
    [1604, "demonstrated"],
    [1635, "known"],
    [1853, "demonstrated"],
    [1870, "adopted"],
    [1890, "diffused"]
  ],
  standardCharts: [
    [1604, "known"],
    [1821, "demonstrated"],
    [1871, "adopted"]
  ],
  fleetLogistics: [
    [1604, "known"],
    [1672, "demonstrated"],
    [1870, "adopted"]
  ],
  overseasTradingPosts: [
    [1604, "known"],
    [1635, "locked"],
    [1876, "known"],
    [1895, "demonstrated"]
  ]
} as const satisfies Record<string, TechnologyTimeline>;

/**
 * Medicine and science (§4.3): compounded drugs of the Chinese school long before, the Koishikawa infirmary of 1722,
 * the anatomy of 1774 and the Nagasaki hospital of 1861. Chemistry and laboratory glass came with Dutch learning.
 */
const JAPAN_MEDICINE_AND_SCIENCE = {
  apothecaryCompounding: [
    [1400, "adopted"],
    [1700, "diffused"]
  ],
  surgicalAnatomy: [
    [1774, "known"],
    [1804, "demonstrated"],
    [1870, "adopted"]
  ],
  hospitalMedicine: [
    [1722, "known"],
    [1861, "demonstrated"],
    [1880, "adopted"]
  ],
  miasmaTheory: [[1400, "known"]],
  mercurialTherapy: [
    [1550, "known"],
    [1700, "adopted"]
  ],
  laboratoryGlassware: [
    [1670, "known"],
    [1835, "demonstrated"],
    [1860, "adopted"],
    [1885, "diffused"]
  ],
  experimentalNaturalPhilosophy: [
    [1776, "known"],
    [1837, "demonstrated"],
    [1877, "adopted"]
  ],
  precisionBoringAndMeasurement: [
    [1856, "known"],
    [1865, "demonstrated"],
    [1889, "adopted"]
  ],
  precisionInstrumentMaking: [
    [1851, "known"],
    [1875, "demonstrated"],
    [1892, "adopted"]
  ],
  analyticalChemistry: [
    [1837, "known"],
    [1869, "demonstrated"],
    [1880, "adopted"]
  ],
  earlyPublicHealth: [
    [1858, "known"],
    [1879, "demonstrated"],
    [1897, "adopted"]
  ],
  numericalClinicalMethod: [
    [1875, "known"],
    [1884, "demonstrated"]
  ],
  germTheory: [
    [1885, "known"],
    [1892, "demonstrated"],
    [1897, "adopted"]
  ]
} as const satisfies Record<string, TechnologyTimeline>;

/**
 * Steam and machines (§4.3): engines built from Dutch books in 1855, the Tomioka mill and the first railway in 1872,
 * coke-smelted iron at Kamaishi in 1894 and the Yawata works of 1901. Rifles were made at the arsenals from about 1880.
 */
const JAPAN_STEAM = {
  atmosphericSteamPumping: [
    [1855, "known"],
    [1869, "demonstrated"],
    [1881, "adopted"]
  ],
  condensateEfficiency: [
    [1855, "known"],
    [1869, "demonstrated"],
    [1885, "adopted"]
  ],
  rotarySteamPower: [
    [1855, "known"],
    [1872, "demonstrated"],
    [1883, "adopted"]
  ],
  mechanizedTextiles: [
    [1867, "known"],
    [1872, "demonstrated"],
    [1883, "adopted"]
  ],
  coalCarbonization: [
    [1880, "known"],
    [1894, "demonstrated"],
    [1901, "adopted"]
  ],
  standardMachineWorks: [
    [1861, "known"],
    [1870, "demonstrated"],
    [1880, "adopted"]
  ],
  highEfficiencySteamEngine: [
    [1861, "known"],
    [1883, "demonstrated"],
    [1895, "adopted"]
  ],
  steamTransport: [
    [1855, "known"],
    [1872, "demonstrated"],
    [1893, "adopted"]
  ],
  railEngineering: [
    [1872, "known"],
    [1880, "demonstrated"],
    [1901, "adopted"]
  ],
  railwayOperations: [
    [1872, "demonstrated"],
    [1889, "adopted"]
  ],
  municipalSteamPumping: [
    [1887, "demonstrated"],
    [1899, "adopted"]
  ],
  marineSteamEngineering: [
    [1855, "known"],
    [1865, "demonstrated"],
    [1887, "adopted"]
  ],
  coastalSteamNavigation: [
    [1865, "known"],
    [1870, "demonstrated"],
    [1885, "adopted"]
  ],
  oceanSteamNavigation: [
    [1875, "demonstrated"],
    [1896, "adopted"]
  ],
  thermodynamics: [
    [1875, "known"],
    [1886, "demonstrated"]
  ]
} as const satisfies Record<string, TechnologyTimeline>;

/** The stages are model values; docs/plan/technology-path-japan.md §4 says which years have a source. */
const JAPAN: TechnologyPath = {
  timelines: {
    ...JAPAN_GUNS,
    ...JAPAN_CRAFTS_AND_LETTERS,
    ...JAPAN_SEA,
    ...JAPAN_MEDICINE_AND_SCIENCE,
    ...JAPAN_STEAM
  },
  // Cupellation from Korea; guns, powder and navigation with the Portuguese; Dutch books; and from 1853 the West.
  fromAbroad: {
    improvedMining: 1533,
    blackPowder: 1543,
    cornedPowder: 1543,
    massFirearms: 1543,
    saltpeterProduction: 1543,
    distillation: 1546,
    cannonFoundry: 1576,
    oceanNavigation: 1604,
    laboratoryGlassware: 1670,
    surgicalAnatomy: 1774,
    experimentalNaturalPhilosophy: 1776,
    analyticalChemistry: 1837,
    artilleryTactics: 1842,
    precisionInstrumentMaking: 1851,
    oceanGoingHulls: 1853,
    navalGunnery: 1855,
    precisionBoringAndMeasurement: 1856,
    gunpowderFortification: 1857,
    earlyPublicHealth: 1858,
    hospitalMedicine: 1861,
    standardCharts: 1871,
    fourCourseRotation: 1875,
    selectiveLivestockBreeding: 1875,
    numericalClinicalMethod: 1875,
    germTheory: 1885,
    ...Object.fromEntries(Object.entries(JAPAN_STEAM).map(([id, timeline]) => [id, timeline[0][0]]))
  },
  until: 1910,
  // With it guns are some 80% of the bows and guns in 1600, as in that year's wounds (§3.1).
  archersReplacedByGuns: 0.8
};

/** By the map's economy region, not by a state's culture: every state of a Japanese map follows Japan's (§6, 1). */
export const TECHNOLOGY_PATHS: Readonly<Partial<Record<EconomyRegionProfile, TechnologyPath>>> = {
  japanSengoku: JAPAN
};

/** The stage a timeline has in a year. A later entry may be lower: what a map starts with, not what a state forgets. */
export function getTimelineStage(timeline: TechnologyTimeline, year: number): TechnologyStage {
  let stage: TechnologyStage = "locked";
  for (const [from, next] of timeline) if (from <= year) stage = next;
  return stage;
}
