import * as d3 from "d3";
import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { downloadFile, getFileName } from "@/io/fileTransfer";
import { PopulationRenderer, ReligionsRenderer } from "@/renderers";
import { assignCells, legacyMutation, patchReligion, removeEntity } from "@/runtime/worldRuntime";
import { GenerationPipeline } from "@/services/generationPipeline";
import { clearMainTip, tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { findAll, findCell } from "@/services/worldCellLookup";
import { layerIsOn } from "@/store/layerUtils";
import type { ReligionRowData } from "@/store/religionsEditorState";
import { getReligionsEditorState, setReligionsEditorState } from "@/store/religionsEditorState";
import type { HierarchyElement } from "@/types/HierarchyTree";
import type { Burg, Religion } from "@/types/models";
import { closeDialogs, isDialogOpen, openDialog } from "@/ui/dialogs/dialogService";
import { getArea, getAreaUnit } from "@/ui/helpers/domUtils";
import { confirmationDialog } from "@/ui/helpers/editorHelpers";
import { openPopulationChangeDialog } from "@/ui/helpers/populationHelpers";
import { abbreviate, debounce, rn, si } from "@/utils";
import { EditorBus } from "@/utils/editorBus";
import { getPackPolygon } from "@/utils/graphUtils";
import { getElementById } from "@/utils/nodeUtils";
import { open as openHierarchyTree } from "./hierarchy-tree";
import { toggleBiomes, toggleCultures, toggleProvinces, toggleReligions, toggleStates } from "./layers";
import { editStyle } from "./style";

type HighlightEvent = { id?: string | number | null; target?: EventTarget | null };

let worldContext: WorldContext;
let appServices: AppServices;

export function initReligionsEditor(wc: WorldContext, _vc: Readonly<ViewContext>, as: AppServices) {
  worldContext = wc;
  appServices = as;
}

export function open(): void {
  closeDialogs("#religionsEditor, .stable");
  if (!layerIsOn("toggleReligions")) toggleReligions();
  if (layerIsOn("toggleStates")) toggleStates();
  if (layerIsOn("toggleBiomes")) toggleBiomes();
  if (layerIsOn("toggleCultures")) toggleCultures();
  if (layerIsOn("toggleProvinces")) toggleProvinces();

  setReligionsEditorState({ isOpen: true });
  religionsEditorActions.refresh();
  drawReligionCenters();

  openDialog("religionsEditor", {
    title: "GenerationPipeline.Religions Editor",
    resizable: false,
    onClose: closeReligionsEditor,
    position: { my: "right top", at: "right-10 top+10", of: "svg", collision: "fit" }
  });
}

function closeReligionsEditor(): void {
  setReligionsEditorState({ isOpen: false });
  exitReligionsManualAssignment();
  view.relig.selectAll("path").attr("stroke-width", null).attr("stroke", null);
  view.debug.selectAll("circle").attr("r", 2).attr("stroke", null);
  view.debug.select("#religionCenters").remove();
}

function recalculateReligions(mustUpdate = false): void {
  const { autoChange } = getReligionsEditorState();
  if (!autoChange && !mustUpdate) return;

  legacyMutation(() => {
    GenerationPipeline.Religions.recalculate();
    return { result: undefined, topics: ["map.politics"] };
  });
  ReligionsRenderer.render(worldContext, viewContext, appServices);
  religionsEditorActions.refresh();
}

export const religionsEditorActions = {
  refresh(): void {
    const { extinctVisible } = getReligionsEditorState();
    const { cells, religions, burgs } = worldContext.pack;

    // Collect stats
    (religions as Religion[]).forEach(r => {
      r.cells = r.area = r.rural = r.urban = 0;
    });

    for (const i of cells.i) {
      if (cells.h[i] < 20) continue;
      const religionId = cells.religion[i];
      const rel = religions[religionId] as Religion;
      rel.cells! += 1;
      rel.area! += cells.area[i];
      rel.rural! += cells.pop[i];
      const burgId = cells.burg[i];
      if (burgId) rel.urban! += burgs[burgId].population ?? 0;
    }

    let totalArea = 0;
    let totalPopulation = 0;

    const rowData = (religions as Religion[])
      .map(r => {
        if (r.removed || (!r.i && !r.cells && !extinctVisible)) return null;
        if (r.i && !r.cells && !extinctVisible) return null;

        const area = getArea(r.area ?? 0);
        const rural = (r.rural ?? 0) * worldContext.populationRate;
        const urban = (r.urban ?? 0) * worldContext.populationRate * worldContext.urbanization;
        const population = rn(rural + urban);

        totalArea += area;
        totalPopulation += population;

        return {
          i: r.i,
          name: r.name,
          color: r.color || "",
          area,
          population,
          type: r.type,
          form: r.form || "",
          deity: r.deity || "",
          expansion: r.expansion || "",
          expansionism: r.expansionism || 0,
          cells: r.cells || 0,
          rural,
          urban,
          lock: r.lock,
          isExtinct: !r.cells
        } as ReligionRowData;
      })
      .filter(Boolean) as ReligionRowData[];

    const validReligions = (religions as Religion[]).filter(r => r.i && !r.removed);
    const totalOrganized = validReligions.filter(r => r.type === "Organized").length;
    const totalHeresies = validReligions.filter(r => r.type === "Heresy").length;
    const totalCults = validReligions.filter(r => r.type === "Cult").length;
    const totalFolk = validReligions.filter(r => r.type === "Folk").length;

    setReligionsEditorState({
      religions: rowData,
      totalArea,
      totalPopulation,
      totalOrganized,
      totalHeresies,
      totalCults,
      totalFolk
    });
  },

  changeSort(sortBy: string): void {
    const state = getReligionsEditorState();
    if (state.sortBy === sortBy) {
      setReligionsEditorState({ sortDirection: state.sortDirection * -1 });
    } else {
      setReligionsEditorState({ sortBy, sortDirection: -1 });
    }
  },

  togglePercentageMode(): void {
    setReligionsEditorState(s => ({ isPercentageMode: !s.isPercentageMode }));
  },

  toggleExtinct(): void {
    setReligionsEditorState(s => ({ extinctVisible: !s.extinctVisible }));
    setTimeout(() => {
      religionsEditorActions.refresh();
      drawReligionCenters();
    }, 0);
  },

  setAutoChange(autoChange: boolean): void {
    setReligionsEditorState({ autoChange });
  },

  editStyle(): void {
    editStyle("relig");
  },

  toggleLegend(): void {
    if (view.legend.selectAll("*").size()) {
      EditorBus.clearLegend();
      return;
    }

    const data = (worldContext.pack.religions as Religion[])
      .filter(r => r.i && !r.removed && r.area)
      .sort((a, b) => (b.area ?? 0) - (a.area ?? 0))
      .map(r => [r.i, r.color, r.name] as [number, string, string]);
    EditorBus.drawLegend("GenerationPipeline.Religions", data);
  },

  showHierarchy(): void {
    if (view.customization) return;

    const getDescription = (element: HierarchyElement) => {
      const r = element as unknown as Religion;
      const { name, type, form } = r;
      const rural = r.rural ?? 0;
      const urban = r.urban ?? 0;

      const getTypeText = () => {
        if (name.includes(type)) return "";
        if (form?.includes(type)) return "";
        if (type === "Folk" || type === "Organized") return `. ${type} religion`;
        return `. ${type}`;
      };

      const formText = form === type || !form ? "" : `. ${form}`;
      const population =
        rural * worldContext.populationRate + urban * worldContext.populationRate * worldContext.urbanization;
      const populationText = population > 0 ? `${si(rn(population))} people` : "Extinct";

      return `${name}${getTypeText()}${formText}. ${populationText}`;
    };

    const getShape = (element: HierarchyElement) => {
      const type = element.type as string | undefined;
      if (type === "Folk") return "circle";
      if (type === "Organized") return "square";
      if (type === "Cult") return "hexagon";
      if (type === "Heresy") return "diamond";
      return undefined;
    };

    openHierarchyTree({
      type: "religions",
      data: worldContext.pack.religions as unknown as HierarchyElement[],
      onNodeEnter: religionHighlightOn,
      onNodeLeave: religionHighlightOff,
      getDescription,
      getShape
    });
  },

  enterReligionsManualAssignent(): void {
    if (!layerIsOn("toggleReligions")) toggleReligions();
    view.setCustomization(7);
    setReligionsEditorState({ customization: 7 });

    view.relig.append("g").attr("id", "temp");
    view.debug.select("#religionCenters").style("display", "none");

    tip("Click on religion to select, drag the circle to change religion", true);
    view.viewbox
      .style("cursor", "crosshair")
      .on("click", selectReligionOnMapClick)
      .call(d3.drag<SVGGElement, unknown>().on("drag", dragReligionBrush))
      .on("touchmove mousemove", moveReligionBrush);
  },

  exitReligionsManualAssignment(): void {
    exitReligionsManualAssignment();
  },

  applyReligionsManualAssignent(): void {
    applyReligionsManualAssignent();
  },

  changeBrushSize(size: number): void {
    setReligionsEditorState({ brushSize: size });
    view.debug.select("#brush").attr("r", size);
  },

  toggleProtectExisting(protect: boolean): void {
    setReligionsEditorState({ protectExisting: protect });
  },

  enterAddReligionMode(): void {
    enterAddReligionMode();
  },

  downloadReligionsCsv(): void {
    downloadReligionsCsv();
  },

  recalculateReligions(): void {
    recalculateReligions(true);
  },

  religionHighlightOn(i: number): void {
    religionHighlightOn({ id: i });
  },

  religionHighlightOff(i: number): void {
    religionHighlightOff({ id: i });
  },

  selectReligionOnLineClick(_i: number): void {
    // In React this will just visually select, which currently isn't wired up to brush.
  },

  changeFill(i: number): void {
    const r = worldContext.pack.religions[i];
    EditorBus.openPicker(r.color || "", (newFill: string) => {
      if (!patchReligion({ religionId: i, color: newFill })) return;
      view.relig.select(`#religion${i}`).attr("fill", newFill);
      view.debug.select(`#religionsCenter${i}`).attr("fill", newFill);
      religionsEditorActions.refresh();
    });
  },

  changeName(i: number, name: string): void {
    const code = abbreviate(
      name,
      (worldContext.pack.religions as Religion[]).map(c => c.code).filter((c): c is string => c !== undefined)
    );
    if (!patchReligion({ religionId: i, name, code })) return;
    religionsEditorActions.refresh();
  },

  changeType(i: number, type: string): void {
    const validTypes = ["Folk", "Organized", "Cult", "Heresy"];
    if (validTypes.includes(type)) {
      if (!patchReligion({ religionId: i, type: type as Religion["type"] })) return;
      religionsEditorActions.refresh();
    }
  },

  changeForm(i: number, form: string): void {
    if (!patchReligion({ religionId: i, form })) return;
    religionsEditorActions.refresh();
  },

  regenerateDeity(i: number): void {
    const deity = GenerationPipeline.Religions.getDeityName(worldContext.pack.religions[i].culture);
    if (!patchReligion({ religionId: i, deity })) return;
    religionsEditorActions.refresh();
  },

  changeDeity(i: number, deity: string): void {
    if (!patchReligion({ religionId: i, deity })) return;
    religionsEditorActions.refresh();
  },

  changePopulation(i: number): void {
    const religion = worldContext.pack.religions[i] as Religion;
    if (!religion.cells) {
      tip("Religion does not have any cells, cannot change population", false, "error");
      return;
    }

    const rural = rn((religion.rural ?? 0) * worldContext.populationRate);
    const urban = rn((religion.urban ?? 0) * worldContext.populationRate * worldContext.urbanization);
    const cells = worldContext.pack.cells.i.filter((c: number) => worldContext.pack.cells.religion[c] === i);
    const burgs = worldContext.pack.burgs.filter(b => !b.removed && worldContext.pack.cells.religion[b.cell!] === i);

    openPopulationChangeDialog({
      title: "Change believers number",
      description:
        "All population of religion territory is considered believers of this religion. It means believers number change will directly affect population",
      oldRural: rural,
      oldUrban: urban,
      cells,
      burgs: burgs as Burg[],
      onSuccess: () => {
        if (layerIsOn("togglePopulation")) PopulationRenderer.render(worldContext, viewContext, appServices);
        religionsEditorActions.refresh();
      }
    });
  },

  changeExtent(i: number, extent: string): void {
    if (!patchReligion({ religionId: i, expansion: extent })) return;
    recalculateReligions();
  },

  changeExpansionism(i: number, expansionism: number): void {
    if (!patchReligion({ religionId: i, expansionism })) return;
    recalculateReligions();
  },

  triggerRemove(i: number): void {
    if (view.customization) return;
    confirmationDialog({
      title: "Remove religion",
      message: "Are you sure you want to remove the religion? <br>This action cannot be reverted",
      confirm: "Remove",
      onConfirm: () => removeReligion(i)
    });
  },

  highlightReligion(i: number): void {
    const element = getElementById(`religion${i}`);
    if (element) EditorBus.highlightElement(element, 3);
  },

  updateLockStatus(i: number): void {
    const rel = worldContext.pack.religions[i];
    if (!patchReligion({ religionId: i, lock: !rel.lock })) return;
    religionsEditorActions.refresh();
  }
};

const religionHighlightOn = debounce((event: HighlightEvent) => {
  const religionId = Number(event.id || (event.target as HTMLElement | null)?.dataset?.id);

  if (!layerIsOn("toggleReligions")) return;
  if (view.customization) return;

  const animate = d3.transition().duration(2000).ease(d3.easeSinIn);
  view.relig
    .select(`#religion${religionId}`)
    .raise()
    .transition(animate)
    .attr("stroke-width", 2.5)
    .attr("stroke", "#d0240f");
  view.debug.select(`#religionsCenter${religionId}`).raise().transition(animate).attr("r", 3).attr("stroke", "#d0240f");
}, 200);

function religionHighlightOff(event: HighlightEvent): void {
  const religionId = Number(event.id || (event.target as HTMLElement | null)?.dataset?.id);
  view.relig.select(`#religion${religionId}`).transition().attr("stroke-width", null).attr("stroke", null);
  view.debug.select(`#religionsCenter${religionId}`).transition().attr("r", 2).attr("stroke", null);
}

function removeReligion(religionId: number): void {
  const commit = removeEntity({ kind: "religion", entityId: religionId });
  if (!commit) return;

  view.relig.select(`#religion${religionId}`).remove();
  view.relig.select(`#religion-gap${religionId}`).remove();
  view.debug.select(`#religionsCenter${religionId}`).remove();
  religionsEditorActions.refresh();
}

function drawReligionCenters(): void {
  view.debug.select("#religionCenters").remove();
  const religionCenters = view.debug
    .append("g")
    .attr("id", "religionCenters")
    .attr("stroke-width", 0.8)
    .attr("stroke", "#444444")
    .style("cursor", "move");

  const { extinctVisible } = getReligionsEditorState();
  let data = (worldContext.pack.religions as Religion[]).filter(r => r.i && r.center && !r.removed);
  if (!extinctVisible) data = data.filter(r => (r.cells ?? 0) > 0);

  religionCenters
    .selectAll<SVGCircleElement, Religion>("circle")
    .data(data)
    .enter()
    .append("circle")
    .attr("id", d => `religionsCenter${d.i}`)
    .attr("data-id", d => d.i)
    .attr("r", 2)
    .attr("fill", d => d.color)
    .attr("cx", d => worldContext.pack.cells.p[d.center][0])
    .attr("cy", d => worldContext.pack.cells.p[d.center][1])
    .on("mouseenter", (_event: MouseEvent, d: Religion) => {
      tip(`${d.name}. Drag to move the religion center`, true);
      religionHighlightOn({ id: d.i });
    })
    .on("mouseleave", (_event: MouseEvent, d: Religion) => {
      tip("", true);
      religionHighlightOff({ id: d.i });
    })
    .call(
      d3.drag<SVGCircleElement, Religion>().on("start", religionCenterDragStart).on("drag", religionCenterDragDebounced)
    );
}

let _rcdId = 0,
  _rcdX0 = 0,
  _rcdY0 = 0;

function parseTransform(transform: string): [number, number] {
  if (!transform) return [0, 0];
  const match = transform.match(/translate\((-?\d+(?:\.\d+)?),?\s*(-?\d+(?:\.\d+)?)\)/);
  if (!match) return [0, 0];
  return [parseFloat(match[1]), parseFloat(match[2])];
}

function religionCenterDragStart(
  this: SVGCircleElement,
  event: d3.D3DragEvent<SVGCircleElement, Religion, unknown>
): void {
  _rcdId = +this.dataset.id!;
  const tr = parseTransform(this.getAttribute("transform") ?? "");
  _rcdX0 = +tr[0] - event.x;
  _rcdY0 = +tr[1] - event.y;
}

function religionCenterDragInner(
  this: SVGCircleElement,
  event: d3.D3DragEvent<SVGCircleElement, Religion, unknown>
): void {
  const { x, y } = event;
  this.setAttribute("transform", `translate(${_rcdX0 + x},${_rcdY0 + y})`);
  const cell = findCell(x, y);
  if (worldContext.pack.cells.h[cell] < 20) return;

  if (!patchReligion({ religionId: _rcdId, center: cell })) return;
  recalculateReligions();
}

const religionCenterDragDebounced = debounce(religionCenterDragInner, 50);

function exitReligionsManualAssignment(): void {
  view.setCustomization(0);
  setReligionsEditorState({ customization: 0 });
  view.relig.select("#temp").remove();
  EditorBus.removeCircle();
  EditorBus.restoreDefaultEvents();
  clearMainTip();
  view.debug.select("#religionCenters").style("display", null);

  const assignments: { cellId: number; entityId: number }[] = [];
  worldContext.pack.cells.religion.forEach((r, cellId) => {
    if (!worldContext.pack.religions[r] || worldContext.pack.religions[r].removed) {
      assignments.push({ cellId, entityId: 0 });
    }
  });
  if (assignments.length) assignCells({ field: "religion", assignments });
}

function applyReligionsManualAssignent(): void {
  const assignments = view.relig
    .select("#temp")
    .selectAll<SVGPolygonElement, unknown>("polygon")
    .nodes()
    .map(cell => ({ cellId: +cell.dataset.cell!, entityId: +cell.dataset.religion! }));
  const commit = assignments.length ? assignCells({ field: "religion", assignments }) : null;
  if (commit) {
    ReligionsRenderer.render(worldContext, viewContext, appServices);
    religionsEditorActions.refresh();
  }
  exitReligionsManualAssignment();
}

function exitAddReligionMode(): void {
  view.setCustomization(0);
  setReligionsEditorState({ customization: 0 });
  view.relig.select("#temp").remove();
  EditorBus.removeCircle();
  EditorBus.restoreDefaultEvents();
  clearMainTip();
}

function enterAddReligionMode(): void {
  if (view.customization !== 7) religionsEditorActions.enterReligionsManualAssignent();
  view.setCustomization(8);
  view.relig.append("g").attr("id", "temp");
  tip("Click on the map to add a new religion or spread an existing one", true);
  view.viewbox.style("cursor", "crosshair").on("click", addReligionClick);
}

function addReligionClick(this: SVGElement, event: MouseEvent): void {
  const point = d3.pointer(event, this);
  const center = findCell(point[0], point[1]);
  if (worldContext.pack.cells.h[center] < 20) {
    tip("You cannot place religion center into the water. Please click on a land cell", false, "error");
    return;
  }

  const occupied = (worldContext.pack.religions as Religion[]).some(r => !r.removed && r.center === center);
  if (occupied) {
    tip("This cell is already a religion center. Please select a different cell", false, "error");
    return;
  }

  if (event.shiftKey === false) exitAddReligionMode();
  GenerationPipeline.Religions.add(center);

  ReligionsRenderer.render(worldContext, viewContext, appServices);
  religionsEditorActions.refresh();
  drawReligionCenters();
}

function selectReligionOnMapClick(this: SVGElement, event: MouseEvent): void {
  const point = d3.pointer(event, this);
  const i = findCell(point[0], point[1]);
  if (worldContext.pack.cells.h[i] < 20) return;

  // Selection visual feedback logic would go here
}

function dragReligionBrush(this: SVGElement, event: d3.D3DragEvent<SVGElement, unknown, unknown>): void {
  const { brushSize, protectExisting } = getReligionsEditorState();
  const r = brushSize;
  const point = d3.pointer(event, this);
  EditorBus.moveCircle(point[0], point[1], r);

  const selectedReligion = 0; // Default until UI row selection is hooked up properly

  const found = findAll(point[0], point[1], r);
  const temp = view.relig.select("#temp");
  if (found) {
    found.forEach((i: number) => {
      if (worldContext.pack.cells.h[i] < 20) return;
      if (protectExisting && worldContext.pack.cells.religion[i]) return;
      temp
        .append("polygon")
        .attr("data-cell", i)
        .attr("data-religion", selectedReligion)
        .attr(
          "points",
          getPackPolygon(i, worldContext.pack)
            .map(p => p.join(","))
            .join(" ")
        )
        .attr("fill", worldContext.pack.religions[selectedReligion].color || "#ffffff")
        .attr("stroke", worldContext.pack.religions[selectedReligion].color || "#ffffff")
        .attr("stroke-width", 2)
        .attr("stroke-linejoin", "round");
    });
  }
}

function moveReligionBrush(this: SVGElement, event: MouseEvent | TouchEvent): void {
  const { brushSize } = getReligionsEditorState();
  let point: [number, number];
  if (window.TouchEvent && event instanceof TouchEvent) {
    point = d3.pointer(event.touches[0], this);
  } else {
    point = d3.pointer(event as MouseEvent, this);
  }
  EditorBus.moveCircle(point[0], point[1], brushSize);
}

function downloadReligionsCsv(): void {
  const unit = getAreaUnit();
  let csv = `Id,Religion,Color,Cells,Area,Population,Type,Form,Supreme Deity,Expansion,Expansionism\n`;

  for (const r of worldContext.pack.religions as Religion[]) {
    if (r.removed || (!r.i && !r.cells)) continue;
    const area = getArea(r.area ?? 0);
    const rural = (r.rural ?? 0) * worldContext.populationRate;
    const urban = (r.urban ?? 0) * worldContext.populationRate * worldContext.urbanization;
    const population = rn(rural + urban);
    const name = r.name ? `"${r.name}"` : "No religion";
    const type = r.type || "unknown";
    const form = r.form ? `"${r.form}"` : "unknown";
    const deity = r.deity ? `"${r.deity}"` : "none";
    const expansion = r.expansion || "none";
    const expansionism = r.expansionism || 0;

    csv += `${r.i},${name},${r.color},${r.cells},${area} ${unit},${population},${type},${form},${deity},${expansion},${expansionism}\n`;
  }

  downloadFile(csv, `${getFileName("GenerationPipeline.Religions")}.csv`);
}

document.addEventListener("fmg:refresh-editors", () => {
  if (isDialogOpen("religionsEditor")) religionsEditorActions.refresh();
});
