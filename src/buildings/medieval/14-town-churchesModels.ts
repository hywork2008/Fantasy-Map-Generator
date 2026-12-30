import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import largeHigh from "@/buildings/blender/models/town-church-large.high.json";
import largeLow from "@/buildings/blender/models/town-church-large.low.json";
import parishHigh from "@/buildings/blender/models/town-church-parish.high.json";
import parishLow from "@/buildings/blender/models/town-church-parish.low.json";
import {
  COLLEGIATE_CHURCH,
  createTownChurch,
  LARGE_TOWN_PARISH_CHURCH,
  MARKET_TOWN_PARISH_CHURCH
} from "@/buildings/churches/townChurch";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import type { MedievalModel } from "./modelKit";
import { registerHighVariants } from "./qualityVariants";

/**
 * Churches sized for the population tiers of the town's civic centre
 * (`civicSizeForPopulation`, docs/plan/bv-town-church-tiers.md). The civic centre places them by tier.
 */
export const models: MedievalModel[] = [
  {
    author: "Claude Sonnet 5.5",
    id: "town-church-parish",
    name: "Market-town parish church",
    task: 14,
    size: [22, 10.6, 14],
    note: "Principal church of a market town (T2): four-bay nave, lower chancel, west tower with a pyramidal roof, south porch and stepped buttresses. Tower, chancel and porch overlap the nave rather than fit into cut openings. Plan frame: west front at -X, south porch at +Z.",
    create: () => createTownChurch(MARKET_TOWN_PARISH_CHURCH, "low")
  },
  {
    author: "Claude Sonnet 5.5",
    id: "town-church-large",
    name: "Large town parish church",
    task: 14,
    size: [36, 20, 28],
    note: "Principal church of a town (T3): six-bay aisled nave with a clerestory, lean-to aisles, lower chancel, west tower with a timber spire and corner pinnacles, south porch and buttresses. Plan frame: west front at -X, south porch at +Z.",
    create: () => createTownChurch(LARGE_TOWN_PARISH_CHURCH, "low")
  },
  {
    author: "Claude Sonnet 5.5",
    id: "town-church-collegiate",
    name: "Collegiate church",
    task: 14,
    size: [52, 28.1, 36],
    note: "Great church of a city (T4): seven-bay aisled nave with a clerestory, transepts, a crossing tower, a chancel closed by a five-sided apse, and a lower west tower. Plan frame: west front at -X, south porch at +Z. Chantry chapels are not modelled.",
    create: () => createTownChurch(COLLEGIATE_CHURCH, "low")
  }
];

registerHighVariants(models, {
  "town-church-parish": () => createTownChurch(MARKET_TOWN_PARISH_CHURCH, "high"),
  "town-church-large": () => createTownChurch(LARGE_TOWN_PARISH_CHURCH, "high"),
  "town-church-collegiate": () => createTownChurch(COLLEGIATE_CHURCH, "high")
});

// The Blender-built church (assets-src/models/townchurch.py, docs/plan/mv-blender-models.md §33): a 15th-century
// rebuilding with a five-bay clerestoried nave, battlemented aisles, a west tower with a leaded spire and a two-storeyed
// south porch, on the same footprint and with the same doors.
const large = models.find(entry => entry.id === "town-church-large")!;
large.variants = [
  ...(large.variants ?? []),
  ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
    id: variantId("medieval.town-church-large", quality, "Claude Opus 5.6", "blender"),
    family: "medieval.town-church-large",
    author: "Claude Opus 5.6",
    edition: "blender",
    level: quality,
    label: quality === "low" ? "Blender Low" : "Blender High",
    credits: [{ author: "Claude Opus 5.6", date: "2026-12-29", note: "Built in Blender 5.3.1 from a bpy script" }],
    create: () => blenderModelMeshes((quality === "low" ? largeLow : largeHigh) as unknown as BlenderModelData)
  }))
];

// The Blender-built market-town church (assets-src/models/townparish.py, docs/plan/mv-blender-models.md §40): a four-bay
// nave with two-light windows and buttresses, a lower chancel with a three-light east window, a west tower with a
// louvred belfry under a pyramidal tiled cap after the Sussex churches, and a gabled south porch; same plan and doors.
const parish = models.find(entry => entry.id === "town-church-parish")!;
parish.variants = [
  ...(parish.variants ?? []),
  ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
    id: variantId("medieval.town-church-parish", quality, "Claude Opus 5.5", "blender"),
    family: "medieval.town-church-parish",
    author: "Claude Opus 5.5",
    edition: "blender",
    level: quality,
    label: quality === "low" ? "Blender Low" : "Blender High",
    credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
    create: () => blenderModelMeshes((quality === "low" ? parishLow : parishHigh) as unknown as BlenderModelData)
  }))
];
