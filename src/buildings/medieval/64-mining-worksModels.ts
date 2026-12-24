import { variantId } from "@/buildings/modelVariants";
import { MINING_WORKS_AUTHOR as AUTHOR, createMiningWorks, MINING_WORKS_MATERIALS } from "./miningWorks";
import { MINING_WORKS, type MiningWorksKind, miningWorksModelId } from "./miningWorksProfile";
import type { MedievalModel } from "./modelKit";

const DEFINITIONS: { kind: MiningWorksKind; name: string; height: number; uses: string[]; note: string }[] = [
  {
    kind: "shaft-whim",
    name: "Mine shaft with horse whim",
    height: 9.6,
    uses: ["mining"],
    note: "A shaft worked by a horse whim: sixteen beams in a cone on a circle fifty feet across, open toward the shaft, its drum winding two buckets; the shed over the shaft, the workmen's house apart from it, waste rock and won ore (Agricola, De re metallica, Books V and VI)."
  },
  {
    kind: "ore-dressing",
    name: "Ore dressing floor",
    height: 5.2,
    uses: ["mining"],
    note: "Where the ore is sorted, broken and washed by hand: an open shed with picking tables, breaking blocks, three sluices under one launder and their settling ponds. It has no water-driven stamps, so it serves a town without a river. An illustrative layout."
  },
  {
    kind: "smelting-house",
    name: "Smelting house",
    height: 10.6,
    uses: ["metalwork", "mining"],
    note: "A stone house for six furnaces along one wall of fifty-two feet (Agricola, De re metallica, Book IX), their fumes leaving by the ridge and two stacks; a roasting stall, slag tips, ore and fluxes in the yard."
  },
  {
    kind: "charcoal-barn",
    name: "Charcoal barn",
    height: 6.9,
    uses: ["mining", "storage"],
    note: "A boarded, thatched barn with cart doors and vents under the eaves, keeping the furnaces' charcoal dry. An illustrative size."
  }
];

/** The works of a mining town (docs/plan/ce-meshless-mining-town.md §7). */
export const models: MedievalModel[] = DEFINITIONS.map(d => {
  const id = miningWorksModelId(d.kind),
    family = `medieval.${id}`,
    { width, depth } = MINING_WORKS[d.kind];
  return {
    id,
    task: 64,
    author: AUTHOR,
    name: d.name,
    facets: {
      kind: "structure",
      periods: ["highMedieval", "lateMedieval", "ageOfExploration", "preIndustrialEra"],
      regions: ["european"],
      uses: d.uses
    },
    materials: MINING_WORKS_MATERIALS[d.kind],
    size: [width, depth, d.height],
    placementEnvelope: [width, depth],
    note: d.note,
    create: () => createMiningWorks(d.kind, "low"),
    variants: (["low", "high"] as const).map(level => ({
      id: variantId(family, level, AUTHOR),
      family,
      author: AUTHOR,
      level,
      label: level === "low" ? "Low" : "High",
      create: () => createMiningWorks(d.kind, level)
    }))
  };
});
