import type { TechnologyDomain } from "../../generators/technologyTypes";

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
