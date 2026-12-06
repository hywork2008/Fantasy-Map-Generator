import { mean, min } from "d3";
import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import { HeightmapConstants } from "@/data/constants";
import { pow } from "@/simulation/deterministicMath";
import { mapSetting } from "@/simulation/mapOptions";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { PackedGraphFeature } from "@/types/models";
import type { WorldState } from "@/types/WorldState";
import { rn } from "@/utils";
import { Names } from "./names-generator";
import { indexLakeVolcanism } from "./volcanicTerrain";

export class LakesModule {
  worldContext: WorldContext = worldContext;
  viewContext: Readonly<ViewContext> = viewContext;
  appServices: AppServices = appServices;
  private LAKE_ELEVATION_DELTA = HeightmapConstants.LAKE_ELEVATION_DELTA;

  getHeight(feature: PackedGraphFeature) {
    const { pack } = this.worldContext;
    const heights = pack.cells.h;
    const minShoreHeight = min(feature.shoreline.map(cellId => heights[cellId])) || 20;
    return rn(minShoreHeight - this.LAKE_ELEVATION_DELTA, 2);
  }

  defineNames(state: WorldState) {
    const { pack } = state;
    pack.features.forEach((feature: PackedGraphFeature) => {
      if (feature.type !== "lake") return;
      feature.name = this.getName(feature);
    });
  }

  getName(feature: PackedGraphFeature): string {
    const { pack } = this.worldContext;
    const landCell = feature.shoreline[0];
    const culture = pack.cells.culture[landCell];
    return Names.getCulture(culture);
  }

  cleanupLakeData = () => {
    for (const feature of worldContext.pack.features) {
      if (feature.type !== "lake") continue;
      delete feature.river;
      delete feature.enteringFlux;
      delete feature.outCell;
      delete feature.closed;
      feature.height = rn(feature.height, 3);

      const inlets = feature.inlets?.filter(r => worldContext.pack.rivers.find(river => river.i === r));
      if (!inlets?.length) delete feature.inlets;
      else feature.inlets = inlets;

      const outlet = feature.outlet && worldContext.pack.rivers.find(river => river.i === feature.outlet);
      if (!outlet) delete feature.outlet;
    }
  };

  defineClimateData(heights: number[] | Uint8Array) {
    const { pack, grid } = this.worldContext;
    const { cells, features } = pack;
    const lakeOutCells = new Uint16Array(cells.i.length);

    const getFlux = (lake: PackedGraphFeature) => {
      return lake.shoreline.reduce((acc, c) => acc + grid.cells.prec[cells.g[c]], 0);
    };

    const getLakeTemp = (lake: PackedGraphFeature) => {
      if (lake.cells < 6) return grid.cells.temp[cells.g[lake.firstCell]];
      return rn(mean(lake.shoreline.map(c => grid.cells.temp[cells.g[c]])) as number, 1);
    };

    const getLakeEvaporation = (lake: PackedGraphFeature) => {
      const height = pow(lake.height - 18, Number(mapSetting("heightExponent"))); // height in meters
      const evaporation = ((700 * (lake.temp + 0.006 * height)) / 50 + 75) / (80 - lake.temp); // based on Penman formula, [1-11]
      return rn(evaporation * lake.cells);
    };

    const getLowestShoreCell = (lake: PackedGraphFeature) => {
      return lake.shoreline.reduce((minCell, c) => (heights[c] < heights[minCell] ? c : minCell));
    };

    const volcanismByLake = indexLakeVolcanism(pack, grid);

    features.forEach(feature => {
      if (feature.type !== "lake") return;
      feature.flux = getFlux(feature);
      feature.temp = getLakeTemp(feature);
      feature.evaporation = getLakeEvaporation(feature);
      if (feature.closed) return; // no outlet for lakes in depressed areas
      // Lava craters do not drain as water rivers; their overflow is a lava flow.
      if (volcanismByLake.get(feature.i) === "active") return;

      feature.outCell = getLowestShoreCell(feature);
      lakeOutCells[feature.outCell as number] = feature.i;
    });

    return lakeOutCells;
  }

  // check if lake can be potentially open (not in deep depression)
  detectCloseLakes(h: number[] | Uint8Array) {
    const { pack } = this.worldContext;
    const { cells } = pack;
    const ELEVATION_LIMIT = generationRequestStore.getState().lakeElevationLimit;

    pack.features.forEach(feature => {
      if (feature.type !== "lake") return;
      delete feature.closed;

      const MAX_ELEVATION = feature.height + ELEVATION_LIMIT;
      if (MAX_ELEVATION > 99) {
        feature.closed = false;
        return;
      }

      let isDeep = true;
      const lowestShorelineCell = feature.shoreline.reduce((minCell, c) => (h[c] < h[minCell] ? c : minCell));
      const queue = [lowestShorelineCell];
      const checked = [];
      checked[lowestShorelineCell] = true;

      while (queue.length && isDeep) {
        const cellId: number = queue.pop() as number;

        for (const neibCellId of cells.c[cellId]) {
          if (checked[neibCellId]) continue;
          if (h[neibCellId] >= MAX_ELEVATION) continue;

          if (h[neibCellId] < 20) {
            const nFeature = pack.features[cells.f[neibCellId]];
            if (nFeature.type === "ocean" || feature.height > nFeature.height) isDeep = false;
          }

          checked[neibCellId] = true;
          queue.push(neibCellId);
        }
      }

      feature.closed = isDeep;
    });
  }
}

export const Lakes = new LakesModule();
