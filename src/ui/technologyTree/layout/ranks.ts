import type { TechGraph } from "./types";

/**
 * Slot along the time axis (x in the 3D view) of every node: eras stay in their own block of
 * slots, and inside an era a node sits one slot after its deepest same-era prerequisite. Every
 * edge therefore spans at least one slot forward in time, and era blocks never interleave.
 *
 * Throws on a prerequisite cycle or on a prerequisite from a later era (both are data errors).
 */
export function assignTechnologyRanks(input: TechGraph): Map<string, number> {
  const eraById = new Map(input.nodes.map(node => [node.id, node.era]));
  const predecessors = new Map<string, string[]>(input.nodes.map(node => [node.id, []]));
  for (const edge of input.edges) {
    const sourceEra = eraById.get(edge.source);
    const targetEra = eraById.get(edge.target);
    if (sourceEra === undefined || targetEra === undefined) continue;
    if (sourceEra > targetEra) {
      throw new Error(`Prerequisite ${edge.source} (era ${sourceEra}) is later than ${edge.target} (era ${targetEra})`);
    }
    predecessors.get(edge.target)?.push(edge.source);
  }

  const eras = [...new Set(input.nodes.map(node => node.era))].sort((a, b) => a - b);
  const rank = new Map<string, number>();
  const visiting = new Set<string>();
  let base = 0;

  const resolve = (id: string, eraBase: number): number => {
    const known = rank.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) throw new Error(`Prerequisite cycle through ${id}`);
    visiting.add(id);
    let value = eraBase;
    for (const pred of predecessors.get(id) ?? []) {
      value = Math.max(value, resolve(pred, eraBase) + 1);
    }
    visiting.delete(id);
    rank.set(id, value);
    return value;
  };

  for (const era of eras) {
    let maxRank = base - 1;
    for (const node of input.nodes) {
      if (node.era !== era) continue;
      maxRank = Math.max(maxRank, resolve(node.id, base));
    }
    base = maxRank + 1;
  }
  return rank;
}
