/** Yards of the mining works (docs/plan/ce-meshless-mining-town.md §7), apart from their meshes so that a generator may
 * read them. The gate stands at the middle of the front (+Z). */
export const MINING_WORKS = {
  "shaft-whim": { width: 26, depth: 20 },
  "ore-dressing": { width: 24, depth: 18 },
  "smelting-house": { width: 25, depth: 20 },
  "charcoal-barn": { width: 16, depth: 12 }
} as const;
export type MiningWorksKind = keyof typeof MINING_WORKS;

export const miningWorksModelId = (kind: MiningWorksKind) => `mining-works.${kind}`;
/** The gate a lane meets. */
export const miningWorksEntrance = (kind: MiningWorksKind) => ({
  id: "main",
  position: [0, 0, MINING_WORKS[kind].depth / 2] as const,
  clearWidth: 3
});
