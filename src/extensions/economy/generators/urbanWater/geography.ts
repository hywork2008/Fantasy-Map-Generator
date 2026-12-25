import { getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { computeNaturalFloodRisk } from "../floodHazard";
import { clamp01 } from "./waterMath";

/** Inputs derived from map cells and burg attributes (pure, testable). */
export type BurgWaterGeography = {
  hasRiver: boolean;
  riverFlux: number;
  isWetland: boolean;
  isDry: boolean;
  isCoastal: boolean;
  precipitation: number;
  /** 0..1 local relief among neighbors (higher = more slope for gravity drainage). */
  slopeAdvantage: number;
  /** 0..1 flood-prone from low elevation + flux + wetland. */
  naturalFloodRisk: number;
  irrigationPotential: number;
};

export function readBurgWaterGeography(args: {
  cellId: number;
  isPort: boolean;
  cells: {
    h?: ArrayLike<number>;
    r?: ArrayLike<number>;
    fl?: ArrayLike<number>;
    c?: ArrayLike<ArrayLike<number> | undefined>;
    biomeCode?: ArrayLike<number>;
    g?: ArrayLike<number>;
    haven?: ArrayLike<number>;
  };
  biomesTags: ReadonlyArray<ReadonlyArray<string> | undefined> | undefined;
  gridTemp?: ArrayLike<number>;
  gridPrec?: ArrayLike<number>;
}): BurgWaterGeography {
  const { cellId, cells } = args;
  const height = cells.h?.[cellId] ?? 50;
  const riverId = cells.r?.[cellId] ?? 0;
  const hasRiver = riverId > 0;
  const riverFlux = hasRiver ? Math.max(0, cells.fl?.[cellId] ?? 0) : 0;
  const biomeCode = cells.biomeCode?.[cellId] ?? 0;
  const tags = args.biomesTags?.[biomeCode] ?? [];
  const isWetland = tags.includes("wetland");
  const isDry = tags.includes("dry") || tags.includes("desert");
  const isCoastal = args.isPort || Boolean(cells.haven?.[cellId]);

  const gridCell = cells.g?.[cellId] ?? cellId;
  const precipitation = args.gridPrec?.[gridCell] ?? 45;

  const neighbors = cells.c?.[cellId];
  let maxDrop = 0;
  if (neighbors) {
    for (let i = 0; i < neighbors.length; i++) {
      const n = neighbors[i];
      if (n === undefined) continue;
      const nh = cells.h?.[n] ?? height;
      maxDrop = Math.max(maxDrop, height - nh, nh - height);
    }
  }
  // Height units are 0–100 style; ~8+ points of relief is strong local slope.
  const slopeAdvantage = clamp01(maxDrop / 12);

  const naturalFloodRisk = computeNaturalFloodRisk({
    cellId,
    cells,
    biomesTags: args.biomesTags,
    gridPrec: args.gridPrec
  });

  const irrigationPotential = isDry ? (hasRiver ? 0.75 : 0.15) : hasRiver ? 0.45 : isWetland ? 0.2 : 0.3;

  return {
    hasRiver,
    riverFlux,
    isWetland,
    isDry,
    isCoastal,
    precipitation,
    slopeAdvantage,
    naturalFloodRisk,
    irrigationPotential
  };
}

/** The water geography of a burg where it stands on the live map. */
export function geographyOfBurg(burg: Burg): BurgWaterGeography {
  const world = getWorldContext();
  return readBurgWaterGeography({
    cellId: burg.cell,
    isPort: Boolean(burg.port),
    cells: world.pack.cells,
    biomesTags: world.biomesData?.tags,
    gridTemp: world.grid?.cells?.temp,
    gridPrec: world.grid?.cells?.prec
  });
}
