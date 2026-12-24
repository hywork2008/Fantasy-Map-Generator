import { easeSinIn, transition } from "d3";
import type { AppServices } from "@/context/appServices";
import type { EnvironmentLayers, FocusFields, ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { getSecondRainSeason } from "@/generators/precipitation-generator";
import { createPrecipitationDisplayReader } from "@/generators/precipitationDisplay";
import { getPrecipitationWindDirections, type PrecipitationWindDirections } from "@/generators/precipitationModel";
import { precipitationDisplayStore } from "@/state/precipitationDisplayStore";
import { rn } from "@/utils";
import { TIME } from "@/utils/debug";
import { mapDensityCells } from "@/utils/mapScope";
import { isGridCellInScope } from "./core/focusScope";
import type { IRenderer } from "./core/IRenderer";

export const PrecipitationRenderer: IRenderer = {
  id: "precipitation",

  render(
    worldContext: Readonly<WorldContext>,
    viewContext: Readonly<EnvironmentLayers & FocusFields>,
    _appServices: AppServices
  ): void {
    TIME && console.time("PrecipitationRenderer");
    const { grid } = worldContext;
    const { prec, focusScope } = viewContext;

    prec.selectAll("circle").remove();
    const { cells, points } = grid;
    const readPrecipitation = createPrecipitationDisplayReader(worldContext);
    prec.select("#wind").style("display", precipitationDisplayStore.getState().mode === "month" ? "none" : "");

    const show = transition().duration(800).ease(easeSinIn);
    prec.selectAll("text").attr("opacity", 0).transition(show).attr("opacity", 1);

    const cellsNumberModifier = (mapDensityCells(grid) / 10000) ** 0.25;
    const data = Array.from(cells.i).filter(
      i => (cells.h[i] as number) >= 20 && readPrecipitation(i) && isGridCellInScope(focusScope, i)
    );
    const getRadius = (p: number) => rn(Math.sqrt(p / 4) / cellsNumberModifier, 2);

    prec
      .style("display", "block")
      .selectAll("circle")
      .data(data)
      .enter()
      .append("circle")
      .attr("cx", d => points[d][0])
      .attr("cy", d => points[d][1])
      .attr("r", d => getRadius(readPrecipitation(d)));

    TIME && console.timeEnd("PrecipitationRenderer");
  },

  clear(viewContext: Readonly<EnvironmentLayers>): void {
    viewContext.prec.selectAll("circle").remove();
  }
};

/**
 * Replaces the precipitation layer's content with the wind arrows of the current grid. Call it
 * after `generatePrecipitation()`; the generator itself draws nothing.
 */
export function redrawPrecipitationWindDirections(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<EnvironmentLayers>
): void {
  viewContext.prec.selectAll("*").remove();
  const { grid, mapCoordinates, options } = worldContext;
  const windDirections = getPrecipitationWindDirections({
    cellCount: grid.cells.h.length,
    cellsX: grid.cellsX,
    cellsY: grid.cellsY,
    latN: mapCoordinates.latN ?? 0,
    latT: mapCoordinates.latT ?? 0,
    winds: options.winds,
    secondSeason: getSecondRainSeason(worldContext)
  });
  drawPrecipitationWindDirections(worldContext, viewContext, windDirections);
}

/** Draws the wind annotations produced by the pure precipitation model. */
export function drawPrecipitationWindDirections(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<EnvironmentLayers>,
  windDirections: PrecipitationWindDirections
): void {
  const wind = viewContext.prec
    .append("g")
    .attr("id", "wind")
    .style("display", precipitationDisplayStore.getState().mode === "month" ? "none" : "");

  for (let tier = 0; tier < 6; tier++) {
    const west = windDirections.westerly.filter(source => source.windTier === tier);
    if (west.length > 3) {
      const first = west[0].cellId;
      const last = west[west.length - 1].cellId;
      const y = (worldContext.grid.points[first][1] + worldContext.grid.points[last][1]) / 2;
      wind.append("text").attr("text-rendering", "optimizeSpeed").attr("x", 20).attr("y", y).text("⇉");
    }

    const east = windDirections.easterly.filter(source => source.windTier === tier);
    if (east.length > 3) {
      const first = east[0].cellId;
      const last = east[east.length - 1].cellId;
      const y = (worldContext.grid.points[first][1] + worldContext.grid.points[last][1]) / 2;
      wind
        .append("text")
        .attr("text-rendering", "optimizeSpeed")
        .attr("x", worldContext.graphWidth - 52)
        .attr("y", y)
        .text("⇇");
    }
  }

  if (windDirections.northerly)
    wind
      .append("text")
      .attr("text-rendering", "optimizeSpeed")
      .attr("x", worldContext.graphWidth / 2)
      .attr("y", 42)
      .text("⇊");
  if (windDirections.southerly)
    wind
      .append("text")
      .attr("text-rendering", "optimizeSpeed")
      .attr("x", worldContext.graphWidth / 2)
      .attr("y", worldContext.graphHeight - 20)
      .text("⇈");
}

export function animatePrecipitationTurnOn(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  appServices: AppServices,
  onEnd: () => void
): void {
  const { prec } = viewContext;
  const priorR = new Map<string, number>();
  prec.selectAll<SVGCircleElement, unknown>("circle").each(function () {
    priorR.set(`${this.getAttribute("cx")}_${this.getAttribute("cy")}`, parseFloat(this.getAttribute("r") ?? "0"));
  });

  prec.interrupt();
  prec.selectAll("*").interrupt();
  prec.style("display", "block");

  PrecipitationRenderer.render(worldContext, viewContext, appServices);

  import("d3").then(d3 => {
    prec.selectAll<SVGCircleElement, unknown>("circle").each(function () {
      const finalR = parseFloat(this.getAttribute("r") ?? "0");
      const startR = priorR.get(`${this.getAttribute("cx")}_${this.getAttribute("cy")}`) ?? 0;
      d3.select(this).attr("r", startR).transition().duration(800).ease(d3.easeSinIn).attr("r", finalR);
    });

    prec.transition().duration(800).on("end.prec-state", onEnd);
  });
}

export function animatePrecipitationTurnOff(viewContext: Readonly<EnvironmentLayers>, onEnd: () => void): void {
  const { prec } = viewContext;
  prec.selectAll("*").interrupt();
  prec.interrupt();

  import("d3").then(d3 => {
    const hide = d3.transition().duration(1000).ease(d3.easeSinIn);
    prec.selectAll("text").attr("opacity", 1).transition(hide).attr("opacity", 0);
    prec.selectAll("circle").transition(hide).attr("r", 0).remove();
    prec.transition().delay(1000).style("display", "none").on("end.prec-state", onEnd);
  });
}
