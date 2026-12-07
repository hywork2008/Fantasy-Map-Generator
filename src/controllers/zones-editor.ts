import { type D3DragEvent, drag, pointer, type Selection, sum } from "d3";
import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import i18n from "@/i18n";
import { downloadFile, getFileName } from "@/io/fileTransfer";
import { PopulationRenderer, ZonesRenderer } from "@/renderers";
import { createZone, patchZone, removeZone } from "@/runtime/worldRuntime";
import { clearMainTip, showMainTip, tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { findAll, findCell } from "@/services/worldCellLookup";
import { layerIsOn } from "@/store/layerUtils";
import { getZonesEditorState, setZonesEditorState } from "@/store/zonesEditorState";
import type { Burg, Zone } from "@/types/models";
import { isDialogOpen, openDialog } from "@/ui/dialogs/dialogService";
import { getArea } from "@/ui/helpers/domUtils";
import { confirmationDialog } from "@/ui/helpers/editorHelpers";
import { openPopulationChangeDialog } from "@/ui/helpers/populationHelpers";
import { rn, unique } from "@/utils";
import { EditorBus } from "@/utils/editorBus";
import { getPackPolygon } from "@/utils/graphUtils";
import { toggleZones } from "./layers";
import { editStyle } from "./style";

let worldContext: WorldContext;
let appServices: AppServices;

type ZoneCellDatum = { cell: number; zoneId: number; fill: string };

export const zonesEditorActions = {
  closeZonesEditor(): void {
    setZonesEditorState({ isOpen: false });
    exitZonesManualAssignment("close");
  },

  refresh(): void {
    zonesEditorAddLines();
  },

  editStyle(): void {
    editStyle("zones");
  },

  toggleLegend(): void {
    toggleLegend();
  },

  changeSort(_field: string): void {
    // sorting is handled by React Component, so we don't need to do anything here
  },

  enterManualAssignment(): void {
    enterZonesManualAssignent();
  },

  applyManualAssignment(): void {
    applyZonesManualAssignent();
  },

  cancelManualAssignment(): void {
    cancelZonesManualAssignent();
  },

  addZone(): void {
    addZonesLayer();
  },

  downloadCsv(): void {
    downloadZonesData();
  },

  selectZone(zoneId: number): void {
    const st = getZonesEditorState();
    if (st.customizationMode) {
      setZonesEditorState({ zones: st.zones.map(z => ({ ...z, focused: z.i === zoneId })) });
    }
  },

  changeColor(zoneId: number): void {
    const zone = worldContext.pack.zones.find(z => z.i === zoneId);
    if (zone) changeFill(zone.color, zone);
  },

  changeName(zoneId: number, val: string): void {
    const zone = worldContext.pack.zones.find(z => z.i === zoneId);
    if (zone) changeDescription(zone, val);
    zonesEditorAddLines();
  },

  changeType(zoneId: number, val: string): void {
    const zone = worldContext.pack.zones.find(z => z.i === zoneId);
    if (zone) changeType(zone, val);
    zonesEditorAddLines();
  },

  changePopulation(zoneId: number): void {
    const zone = worldContext.pack.zones.find(z => z.i === zoneId);
    if (zone) changePopulation(zone);
  },

  toggleVisibility(zoneId: number): void {
    const zone = worldContext.pack.zones.find(z => z.i === zoneId);
    if (zone) toggleVisibility(zone);
  },

  toggleFog(zoneId: number): void {
    const zone = worldContext.pack.zones.find(z => z.i === zoneId);
    if (zone) toggleFog(zone);
  },

  removeZone(zoneId: number): void {
    const zone = worldContext.pack.zones.find(z => z.i === zoneId);
    if (zone) zoneRemove(zone);
  },

  highlightOn(zoneId: number): void {
    view.zones.select(`#zone${zoneId}`).style("outline", "1px solid red");
  },

  highlightOff(zoneId: number): void {
    view.zones.select(`#zone${zoneId}`).style("outline", null);
  }
};

export function editZones(): void {
  if (isDialogOpen("zonesEditor")) return;

  if (!layerIsOn("toggleZones")) toggleZones();

  updateFilters();
  zonesEditorAddLines();
  setZonesEditorState({ isOpen: true });
  openDialog("zonesEditor");
}

function updateFilters(): void {
  const types = unique(worldContext.pack.zones.map((zone: Zone) => zone.type));
  setZonesEditorState({ types });
}

export function refreshZonesEditor(): void {
  zonesEditorAddLines();
}

function zonesEditorAddLines(): void {
  const st = getZonesEditorState();
  const filteredZones =
    st.filterBy === "all"
      ? worldContext.pack.zones
      : worldContext.pack.zones.filter((zone: Zone) => zone.type === st.filterBy);

  const lines = filteredZones.map(({ i, name, type, cells, color, hidden }: Zone) => {
    const area = getArea(sum(cells.map((idx: number) => worldContext.pack.cells.area[idx])));
    const rural = sum(cells.map((idx: number) => worldContext.pack.cells.pop[idx])) * worldContext.populationRate;
    const urban =
      sum(
        cells
          .map((idx: number) => worldContext.pack.cells.burg[idx])
          .map((b: number) => worldContext.pack.burgs[b].population)
      ) *
      worldContext.populationRate *
      worldContext.urbanization;
    const population = rn(rural + urban);
    const focused = view.defs.select(`#fog #focusZone${i}`).size();

    return {
      i,
      name,
      type,
      cells: cells.length,
      area,
      population,
      rural,
      urban,
      color,
      hidden: !!hidden,
      focused: !!focused
    };
  });

  const totalArea = getArea(worldContext.graphWidth * worldContext.graphHeight);
  const totalPop =
    (sum(worldContext.pack.cells.pop) +
      sum(worldContext.pack.burgs.filter((b: { removed?: boolean }) => !b.removed).map(b => b.population ?? 0)) *
        worldContext.urbanization) *
    worldContext.populationRate;

  setZonesEditorState({
    zones: lines,
    totalZones: worldContext.pack.zones.length,
    totalCells: worldContext.pack.cells.i.length,
    totalArea,
    totalPopulation: totalPop
  });
}

function enterZonesManualAssignent(): void {
  if (!layerIsOn("toggleZones")) toggleZones();
  view.setCustomization(10);
  setZonesEditorState({ customizationMode: 10 });

  tip(i18n.t("messages.zonesEditor.clickSelectZoneDrag"), true);
  view.viewbox
    .style("cursor", "crosshair")
    .on("click", selectZoneOnMapClick)
    .call(drag<SVGGElement, unknown>().on("drag", dragZoneBrush))
    .on("touchmove mousemove", moveZoneBrush);

  view.zones.selectAll("*").remove();

  const st = getZonesEditorState();
  const filterBy = st.filterBy;
  const isFiltered = filterBy && filterBy !== "all";
  const visibleZones = worldContext.pack.zones.filter(
    (zone: Zone) => !zone.hidden && (!isFiltered || zone.type === filterBy)
  );
  const data = visibleZones.flatMap(({ i, cells, color }: Zone) =>
    cells.map((cell: number) => ({ cell, zoneId: i, fill: color }))
  );
  view.zones
    .selectAll<SVGPolygonElement, ZoneCellDatum>("polygon")
    .data(data, d => `${d.zoneId}-${d.cell}`)
    .enter()
    .append("polygon")
    .attr("points", d => getPackPolygon(d.cell, worldContext.pack).join(" "))
    .attr("fill", d => d.fill)
    .attr("data-zone", d => d.zoneId)
    .attr("data-cell", d => d.cell);
}

function selectZoneOnMapClick(event: MouseEvent): void {
  if ((event.target as SVGElement).parentElement?.id !== "zones") return;
  const zoneId = (event.target as SVGElement).dataset?.zone;
  if (zoneId) {
    zonesEditorActions.selectZone(+zoneId);
  }
}

function dragZoneBrush(this: SVGElement, event: D3DragEvent<SVGElement, unknown, unknown>): void {
  if (!event.dx && !event.dy) return;
  const st = getZonesEditorState();
  const radius = st.brushSize;
  const eraseMode = event.sourceEvent.shiftKey;
  const landOnly = st.landOnlyBrush;
  const [x, y] = pointer(event, this);
  EditorBus.moveCircle(x, y, radius);

  let selection = radius > 5 ? findAll(x, y, radius) : [findCell(x, y)];
  if (landOnly) selection = selection.filter(i => worldContext.pack.cells.h[i] >= 20);
  if (!selection.length) return;

  const focusedZone = st.zones.find((z: { focused: boolean }) => z.focused);
  const zoneId = focusedZone?.i || 0;
  const zone = worldContext.pack.zones.find((z: Zone) => z.i === zoneId);
  if (!zone && !eraseMode) return;

  if (eraseMode) {
    const data = view.zones
      .selectAll<SVGPolygonElement, ZoneCellDatum>("polygon")
      .data()
      .filter(d => !(d.zoneId === zoneId && selection.includes(d.cell)));
    view.zones
      .selectAll<SVGPolygonElement, ZoneCellDatum>("polygon")
      .data(data, d => `${d.zoneId}-${d.cell}`)
      .exit()
      .remove();
  } else {
    const data = selection.map(cell => ({ cell, zoneId, fill: zone!.color }));
    view.zones
      .selectAll<SVGPolygonElement, ZoneCellDatum>("polygon")
      .data(data, d => `${d.zoneId}-${d.cell}`)
      .enter()
      .append("polygon")
      .attr("points", d => getPackPolygon(d.cell, worldContext.pack).join(" "))
      .attr("fill", d => d.fill)
      .attr("data-zone", d => d.zoneId)
      .attr("data-cell", d => d.cell);
  }
}

function moveZoneBrush(event: MouseEvent): void {
  showMainTip();
  const [px, py] = pointer(event);
  const st = getZonesEditorState();
  const radius = st.brushSize;
  EditorBus.moveCircle(px, py, radius);
}

function applyZonesManualAssignent(): void {
  const data = view.zones.selectAll<SVGPolygonElement, ZoneCellDatum>("polygon").data();
  const zoneCells: Record<number, number[]> = data.reduce((acc: Record<number, number[]>, d) => {
    if (!acc[d.zoneId]) acc[d.zoneId] = [];
    acc[d.zoneId].push(d.cell);
    return acc;
  }, {});

  const st = getZonesEditorState();
  const filterBy = st.filterBy;
  const isFiltered = filterBy && filterBy !== "all";
  const visibleZones = worldContext.pack.zones.filter(
    (zone: Zone) => !zone.hidden && (!isFiltered || zone.type === filterBy)
  );
  visibleZones.forEach((zone: Zone) => {
    patchZone({ zoneId: zone.i, cells: zoneCells[zone.i] || [] });
  });

  ZonesRenderer.render(worldContext, viewContext, appServices);
  zonesEditorAddLines();
  exitZonesManualAssignment();
}

function cancelZonesManualAssignent(): void {
  ZonesRenderer.render(worldContext, viewContext, appServices);
  exitZonesManualAssignment();
}

function exitZonesManualAssignment(_close?: string): void {
  view.setCustomization(0);
  setZonesEditorState({ customizationMode: 0 });
  EditorBus.removeCircle();

  EditorBus.restoreDefaultEvents();
  clearMainTip();
}

function changeFill(fill: string, zone: Zone): void {
  const callback = (newFill: string) => {
    patchZone({ zoneId: zone.i, color: newFill });
    ZonesRenderer.render(worldContext, viewContext, appServices);
    zonesEditorAddLines();
  };

  EditorBus.openPicker(fill, callback);
}

function toggleVisibility(zone: Zone): void {
  const isHidden = Boolean(zone.hidden);
  patchZone({ zoneId: zone.i, hidden: !isHidden });

  ZonesRenderer.render(worldContext, viewContext, appServices);
  zonesEditorAddLines();
}

function toggleFog(zone: Zone): void {
  const st = getZonesEditorState();
  const zRow = st.zones.find(z => z.i === zone.i);
  const inactive = !zRow?.focused;
  if (inactive) {
    const path = view.zones.select(`#zone${zone.i}`).attr("d");
    EditorBus.fog(`focusZone${zone.i}`, path);
  } else {
    EditorBus.unfog(`focusZone${zone.i}`);
  }
  zonesEditorAddLines();
}

function toggleLegend(): void {
  if ((view.legend as Selection<SVGGElement, unknown, null, undefined>).selectAll("*").size()) {
    EditorBus.clearLegend();
    return;
  }

  const st = getZonesEditorState();
  const filterBy = st.filterBy;
  const isFiltered = filterBy && filterBy !== "all";
  const visibleZones = worldContext.pack.zones.filter(
    (zone: Zone) => !zone.hidden && (!isFiltered || zone.type === filterBy)
  );
  const data = visibleZones.map(({ i, name, color }: Zone) => [`zone${i}`, color, name] as [string, string, string]);
  EditorBus.drawLegend(i18n.t("messages.legend.zones"), data);
}

function addZonesLayer(): void {
  const name = "Unknown zone";
  const type = "Unknown";
  const zoneId = worldContext.pack.zones.length ? Math.max(...worldContext.pack.zones.map((z: Zone) => z.i)) + 1 : 0;
  const color = `url(#hatch${zoneId % 42})`;
  createZone({ name, type, color });

  zonesEditorAddLines();
  ZonesRenderer.render(worldContext, viewContext, appServices);
}

function downloadZonesData(): void {
  const st = getZonesEditorState();
  const unit = "sq";
  let data = `Id,Color,Description,Type,Cells,Area ${unit},Population\n`;

  st.zones.forEach(z => {
    data += `${z.i},`;
    data += `${z.color},`;
    data += `${z.name},`;
    data += `${z.type},`;
    data += `${z.cells},`;
    data += `${z.area},`;
    data += `${z.population}\n`;
  });

  const name = `${getFileName("Zones")}.csv`;
  downloadFile(data, name);
}

function changeDescription(zone: Zone, value: string): void {
  patchZone({ zoneId: zone.i, name: value });
  view.zones.select(`#zone${zone.i}`).attr("data-description", value);
}

function changeType(zone: Zone, value: string): void {
  patchZone({ zoneId: zone.i, type: value });
  view.zones.select(`#zone${zone.i}`).attr("data-type", value);
}

function changePopulation(zone: Zone): void {
  const landCells = zone.cells.filter(i => worldContext.pack.cells.h[i] >= 20);
  if (!landCells.length) {
    tip(i18n.t("messages.zonesEditor.zoneDoesHaveAny"), false, "error");
    return;
  }

  const burgs = worldContext.pack.burgs.filter(
    (b: { removed?: boolean; cell: number }) => !b.removed && landCells.includes(b.cell)
  );
  const rural = rn(sum(landCells.map((i: number) => worldContext.pack.cells.pop[i])) * worldContext.populationRate);
  const urban = rn(
    sum(
      landCells
        .map((i: number) => worldContext.pack.cells.burg[i])
        .map((b: number) => worldContext.pack.burgs[b].population)
    ) *
      worldContext.populationRate *
      worldContext.urbanization
  );
  const total = rural + urban;
  const l = (n: number) => Number(n).toLocaleString();

  openPopulationChangeDialog({
    title: i18n.t("messages.zonesEditor.changeZonePopulation"),
    description: i18n.t("messages.zonesEditor.total", { l: l(total) }),
    oldRural: rural,
    oldUrban: urban,
    cells: landCells,
    burgs: burgs as Burg[],
    onSuccess: () => {
      if (layerIsOn("togglePopulation")) PopulationRenderer.render(worldContext, viewContext, appServices);
      zonesEditorActions.refresh();
    }
  });
}

function zoneRemove(zone: Zone): void {
  confirmationDialog({
    title: i18n.t("messages.zonesEditor.removeZone"),
    message: i18n.t("messages.zonesEditor.sureWantRemoveZone"),
    confirm: i18n.t("common.remove"),
    onConfirm: () => {
      removeZone({ zoneId: zone.i });
      view.zones.select(`#zone${zone.i}`).remove();
      EditorBus.unfog(`focusZone${zone.i}`);
      zonesEditorAddLines();
    }
  });
}

export function initZonesEditor(wc: WorldContext, _vc: Readonly<ViewContext>, as: AppServices) {
  worldContext = wc;
  appServices = as;
}

document.addEventListener("fmg:refresh-editors", () => {
  if (isDialogOpen("zonesEditor")) refreshZonesEditor();
});
