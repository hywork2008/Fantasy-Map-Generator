import type { TreeSpecies } from "@/buildings/landscape/trees";
import type { LandscapeClimate } from "@/city-editor/types/contracts/landscape";
import type { Point } from "@/city-editor/types/primitives";
import { growthRandom } from "@/utils/urbanMorphology";
import { treeBiomeForClimate } from "./landscapeVegetation";
import { regionalTree } from "./vegetationRegions";

export function treeSpeciesForClimate(
  preferred: TreeSpecies,
  climate: LandscapeClimate & { seed: string },
  point: Point,
  context: "planting" | "woodland" = "planting"
): TreeSpecies | undefined {
  const zone = treeBiomeForClimate(climate),
    temperature = climate.temperatureC,
    seed = climate.seed,
    regional = regionalTree(preferred, climate, zone, point, context);
  if (regional) return regional;
  switch (zone) {
    case "none":
      return undefined;
    case "preferred":
      return preferred;
    case "palm":
      return "date_palm";
    case "xeric":
      return preferred === "garden_parkland" && growthRandom(`${seed}:dry-tree:${point[0]}:${point[1]}`) < 0.3
        ? "date_palm"
        : "tamarisk";
    case "rowan":
      return "rowan";
    case "volcanic":
      return "canary_pine";
    case "mangrove":
      return "red_mangrove";
    case "desert":
      return "saxaul";
    case "rainforest":
      return "kapok";
    case "flooded":
      return temperature !== undefined && temperature >= 20 ? "kapok" : "black_alder";
    case "olive":
      return preferred === "mediterranean_cypress" ? preferred : "olive";
    case "fir":
      return "silver_fir";
    case "cedar":
      return "western_red_cedar";
    case "alder":
      return "black_alder";
    case "savanna":
      return preferred === "garden_parkland" && growthRandom(`${seed}:dry-tree:${point[0]}:${point[1]}`) < 0.3
        ? "date_palm"
        : "umbrella_thorn";
    case "conifer":
      if (temperature === undefined || temperature > 3) return "western_red_cedar";
      break;
    case "temperate":
      if (temperature === undefined || temperature > 3) {
        const key = climate.biome?.key?.toLowerCase();
        if (
          context === "woodland" &&
          preferred === "garden_parkland" &&
          (key === "temperatedeciduousforest" || key === "centraleuropeangreatforest")
        ) {
          // A deterministic visual mixture, not a calibrated natural species distribution.
          if (growthRandom(`${seed}:european-tree:${point[0]}:${point[1]}`) < 0.5) return "european_beech";
          if (growthRandom(`${seed}:oak-tree:${point[0]}:${point[1]}`) < 0.5) return "pedunculate_oak";
          if (
            key === "centraleuropeangreatforest" &&
            growthRandom(`${seed}:hornbeam-tree:${point[0]}:${point[1]}`) < 0.5
          )
            return "european_hornbeam";
          if (
            key === "centraleuropeangreatforest" &&
            growthRandom(`${seed}:scots-pine-tree:${point[0]}:${point[1]}`) < 0.5
          )
            return "scots_pine";
          return preferred;
        }
        return preferred;
      }
      break;
  }
  // Retain the evergreen role of funerary planting in colder woodland.
  if (preferred !== "garden_parkland") return "norway_spruce";
  return growthRandom(`${seed}:boreal-tree:${point[0]}:${point[1]}`) < 0.65 ? "norway_spruce" : "silver_birch";
}
