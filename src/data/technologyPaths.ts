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
}
export type TechnologyTimeline = readonly (readonly [year: number, stage: TechnologyStage])[];

/**
 * Japan's guns and powder (§3.1, §4.2; the stages are model values). The gun came in 1543 and was made there the next
 * year; the first wounds surely by guns are of 1563, gunners fought in bodies of their own from the 1570s, and in 1600
 * guns gave 80% of the missile wounds (Conlan 2010). Cannon stayed few and bought until the 1840s.
 */
const JAPAN: TechnologyPath = {
  timelines: {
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
      [1557, "known"],
      [1570, "demonstrated"],
      [1600, "adopted"],
      [1700, "diffused"]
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
  }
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
