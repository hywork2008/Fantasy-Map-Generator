import type { TechnologyDomain, TechnologyStage } from "../../generators/technologyTypes";

/** One color per technology domain, readable on the tree's dark background. */
export const TECHNOLOGY_DOMAIN_COLORS: Readonly<Record<TechnologyDomain, string>> = {
  agriculture: "#9ccc65",
  construction: "#bcaaa4",
  medicine: "#f48fb1",
  chemistry: "#ce93d8",
  petroleum: "#ffb74d",
  aerospace: "#80deea",
  electricity: "#fff176",
  machinery: "#90a4ae",
  metallurgy: "#ff8a65",
  military: "#e57373",
  navigation: "#64b5f6",
  scholarship: "#a5d6a7"
};

const LOCKED_COLOR = "#7a8494";

/** How much of the domain color a stage shows; the rest is the locked gray. */
const STAGE_TINT: Readonly<Record<TechnologyStage, number>> = {
  locked: 0,
  known: 0.3,
  demonstrated: 0.6,
  adopted: 1,
  diffused: 1
};

/** Node color for a State's stage: gray when locked, deepening to the domain color once adopted. */
export function stageTint(domainHex: string, stage: TechnologyStage): string {
  const share = STAGE_TINT[stage];
  const from = Number.parseInt(LOCKED_COLOR.slice(1), 16);
  const to = Number.parseInt(domainHex.slice(1), 16);
  const channel = (shift: number) => Math.round(((from >> shift) & 255) * (1 - share) + ((to >> shift) & 255) * share);
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, "0")}`;
}
