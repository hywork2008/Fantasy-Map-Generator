import {
  createCaravanCorral,
  createCompoundTent,
  createLandingStage,
  createSupportHut,
  createTradingHut
} from "@/buildings/facilities/compoundFacilities";
import { createGarrisonBuilding } from "@/buildings/facilities/siteFacilities";
import type { RegionalHouseQuality } from "@/buildings/houses/regionalHouses";
import type { ModelRegion } from "@/buildings/modelFacets";
import { variantId } from "@/buildings/modelVariants";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import type { MedievalModel } from "./modelKit";

const AUTHOR = "Claude Opus 5.5" as const;

/**
 * The buildings CE lays round its compounds (docs/plan/ce-meshless-burg-group-generation.md §5.2, G5): their ids are
 * the model ids CE saves (`compound-facility.*`, `compound-hut.*`), each on its plot of `width` × `depth`.
 */
const COMPOUND_MODELS: {
  id: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  uses: string[];
  regions: ModelRegion[];
  note: string;
  /** The model's bounds where its eaves or log ends reach past its plot (`width` × `depth` × `height` otherwise). */
  bounds?: readonly [number, number, number];
  create: (quality: RegionalHouseQuality) => CityStructureMeshes;
}[] = [
  {
    id: "compound-facility.barracks",
    name: "Camp barracks",
    width: 18,
    depth: 8,
    height: 8,
    uses: ["military", "lodging"],
    regions: ["european"],
    note: "A fort's camp barrack beyond its castle: the castle kit's garrison range, 18 × 8 m on two storeys of masonry under tiles, quartering 24 men (burg-group plan §5.2.1 (b) step 4).",
    bounds: [19, 9, 8.4],
    create: quality => createGarrisonBuilding({ kind: "barracks", width: 18, depth: 8, height: 6 }, quality)
  },
  {
    id: "compound-facility.tent",
    name: "Soldiers' tent",
    width: 6,
    depth: 4,
    height: 3,
    uses: ["military", "lodging"],
    regions: ["any"],
    note: "A ridge tent of canvas on two poles for eight men of a fort's camp, its walls pegged out and its guy ropes to the plot's corners (burg-group plan §5.2.1 (b) step 4).",
    create: quality => createCompoundTent(6, 4, "cloth", quality)
  },
  {
    id: "compound-facility.trader-tent",
    name: "Traders' tent",
    width: 6,
    depth: 4,
    height: 3,
    uses: ["trade", "lodging"],
    regions: ["any"],
    note: "A season's traders' tent outside a trading post's palisade, of hide-coloured canvas, for eight (burg-group plan §5.2.4 (b) 3).",
    create: quality => createCompoundTent(6, 4, "leather", quality)
  },
  {
    id: "compound-hut.cottage",
    name: "Support hut",
    width: 6,
    depth: 5,
    height: 4.5,
    uses: ["dwelling"],
    regions: ["european"],
    note: "A one-room hut of wattle and daub under thatch before a compound's gate: one household of keepers, smiths or tenants (burg-group plan §4.0 (2) 4).",
    bounds: [6.4, 5.4, 4.6],
    create: quality => createSupportHut(6, 5, quality)
  },
  {
    id: "compound-facility.trading-hut",
    name: "Trading hut",
    width: 10,
    depth: 6,
    height: 4.5,
    uses: ["trade", "lodging"],
    regions: ["european"],
    note: "A trading hut of squared logs under boards outside a trading post's palisade, its counter on the road and its furs stacked by it, for sixteen traders and hands (burg-group plan §5.2.4 (b) 3).",
    bounds: [10.6, 6.6, 4.6],
    create: quality => createTradingHut(10, 6, quality)
  },
  {
    id: "compound-facility.corral",
    name: "Caravan corral",
    width: 30,
    depth: 20,
    height: 1.6,
    uses: ["lodging", "livestock"],
    regions: ["middle-eastern"],
    note: "A caravan corral beside a han: a pole fence round trodden ground, a trough and a tethering line, for forty drivers and their beasts (burg-group plan §5.2.3 (b) 3).",
    create: quality => createCaravanCorral(30, 20, quality)
  },
  {
    id: "compound-facility.landing",
    name: "Landing stage",
    width: 12,
    depth: 6,
    height: 1.6,
    uses: ["trade", "transport"],
    regions: ["any"],
    note: "A trading post's landing stage of planks on piles at the shore, its bollards on the water side (burg-group plan §5.2.4 (b)).",
    create: quality => createLandingStage(12, 6, quality)
  }
];

export const models: MedievalModel[] = COMPOUND_MODELS.map(m => {
  const family = `medieval.${m.id}`;
  return {
    id: m.id,
    task: 63,
    author: AUTHOR,
    name: m.name,
    facets: {
      kind: "structure",
      periods: ["earlyMedieval", "highMedieval", "lateMedieval", "ageOfExploration"],
      regions: m.regions,
      uses: m.uses
    },
    size: m.bounds ?? [m.width, m.depth, m.height],
    placementEnvelope: [m.width, m.depth],
    note: m.note,
    create: () => m.create("low"),
    variants: (["low", "high"] as const).map(level => ({
      id: variantId(family, level, AUTHOR),
      family,
      author: AUTHOR,
      level,
      label: level === "low" ? "Low" : "High",
      create: () => m.create(level)
    }))
  };
});
