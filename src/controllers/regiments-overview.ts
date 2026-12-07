import { pointer } from "d3";
import { appServices } from "@/context/appServices";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import i18n from "@/i18n";
import { downloadFile, getFileName } from "@/io/fileTransfer";
import { drawRegiment } from "@/renderers/index";
import { GenerationPipeline } from "@/services/generationPipeline";
import { clearMainTip, tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { findCell } from "@/services/worldCellLookup";
import { layerIsOn } from "@/store/layerUtils";
import { useRegimentsOverviewState } from "@/store/regimentsOverviewState";
import type { MilitaryRegiment, MilitaryUnit } from "@/types/models";
import { closeDialogs, openDialog } from "@/ui/dialogs/dialogService";
import { capitalize, getLatitude, getLongitude, last } from "@/utils";
import { isGunpowderEraEnabled, isGunpowderEraMilitaryUnit } from "@/utils/gunpowderEra";
import { interactionManager } from "./interactionManager";
import { toggleMilitary } from "./layers";

export function overviewRegiments(stateId = -1): void {
  if (view.customization) return;
  closeDialogs(".stable");
  if (!layerIsOn("toggleMilitary")) toggleMilitary();

  useRegimentsOverviewState.getState().setFilterStateId(stateId);
  openDialog("regimentsOverview");
}

export function regimentHighlightOn(stateId: number, regimentId: number): void {
  if (view.customization) return;
  view.armies.select(`g > g#regiment${stateId}-${regimentId}`).transition().duration(2000).style("fill", "#ff0000");
}

export function regimentHighlightOff(stateId: number, regimentId: number): void {
  view.armies.select(`g > g#regiment${stateId}-${regimentId}`).transition().duration(1000).style("fill", null);
}

export function addRegimentOnMap(filterStateId: number, onDone: () => void): void {
  if (filterStateId === -1) {
    tip(i18n.t("messages.regimentsOverview.selectStateList"), false, "error");
    return;
  }

  view.viewbox.style("cursor", "crosshair");
  interactionManager.setClickHandler(function (this: SVGElement, event: MouseEvent) {
    const [px, py] = pointer(event, this);
    const cell = findCell(px, py);
    const x = worldContext.pack.cells.p[cell][0];
    const y = worldContext.pack.cells.p[cell][1];
    const military = worldContext.pack.states[filterStateId].military!;
    const i = military.length ? last(military).i + 1 : 0;
    const n = +(worldContext.pack.cells.h[cell] < 20);
    const reg = {
      a: 0,
      cell,
      i,
      n,
      u: {} as Record<string, number>,
      x,
      y,
      bx: x,
      by: y,
      state: filterStateId,
      icon: "🛡️"
    } as MilitaryRegiment;
    reg.name = GenerationPipeline.Military.getName(reg, military);
    military.push(reg);
    GenerationPipeline.Military.generateNote(reg, worldContext.pack.states[filterStateId]);
    drawRegiment(worldContext, viewContext, appServices, reg, filterStateId);
    clearAddRegimentClickHandler();
    onDone();
  });
  tip(i18n.t("messages.regimentsOverview.clickMapCreateNew"), true);
}

export function clearAddRegimentClickHandler(): void {
  clearMainTip();
  interactionManager.resetClickHandler();
  view.viewbox.style("cursor", "default");
}

export function downloadRegimentsData(): void {
  const units = worldContext.options
    .military!.filter(unit => isGunpowderEraEnabled(worldContext.options) || !isGunpowderEraMilitaryUnit(unit))
    .map((unit: MilitaryUnit) => unit.name);
  let data =
    "State,Id,Icon,Name," +
    units.map((u: string) => capitalize(u)).join(",") +
    ",X,Y,Latitude,Longitude,Base X,Base Y,Base Latitude,Base Longitude\n";

  for (const s of worldContext.pack.states) {
    if (!s.i || s.removed || !s.military?.length) continue;

    for (const r of s.military) {
      data += `${s.name},`;
      data += `${r.i},`;
      data += `${r.icon},`;
      data += `${r.name},`;
      data += `${units.map((unit: string) => r.u[unit]).join(",")},`;

      data += `${r.x},`;
      data += `${r.y},`;
      data += `${getLatitude(r.y, worldContext.mapCoordinates, worldContext.graphHeight, 2)},`;
      data += `${getLongitude(r.x, worldContext.mapCoordinates, worldContext.graphWidth, 2)},`;

      data += `${r.bx},`;
      data += `${r.by},`;
      data += `${getLatitude(r.by, worldContext.mapCoordinates, worldContext.graphHeight, 2)},`;
      data += `${getLongitude(r.bx, worldContext.mapCoordinates, worldContext.graphWidth, 2)}\n`;
    }
  }

  const name = `${getFileName("Regiments")}.csv`;
  downloadFile(data, name);
}
