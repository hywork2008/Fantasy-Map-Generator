import * as d3 from "d3";
import { worldContext } from "@/context/worldContext";
import { getCoastalHabitatDefinition, getNearshoreHabitatDefinition } from "@/data/coastalHabitatCatalog";
import i18n from "@/i18n";
import { getBiomeNameLabel, getBurgGroupLabel, getRiverNameLabel } from "@/i18n/generatedNames";
import { getHabitatHint, getHabitatLabel } from "@/i18n/habitatNames";
import { findFeatureUnderCoastline } from "@/services/svgHitPriority";
import { viewLayerService as view } from "@/services/viewLayerService";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import { setHoverNotesState } from "@/store/hoverNotesState";
import { layerIsOn } from "@/store/layerUtils";
import { useToastStore } from "@/store/toastStore";
import type { EmblemEl } from "@/types/models";
import { getVisibleDialogElement, isDialogVisible } from "@/ui/helpers/domUtils";
import { getComposedPath } from "@/utils/nodeUtils";
import { convertTemperature, si } from "@/utils/unitUtils";
import {
  getCellPoliticalSummary,
  getCombatDeathsTip,
  getDisplayedPrecipitation,
  getPopulationTip
} from "./cellInfoService";
import { getFriendlyHeight } from "./heightFormat";
import { tooltipExtensions } from "./tooltipExtensions";

export { tooltipExtensions };
export function tip(
  message: string,
  main = false,
  type: "info" | "warn" | "error" | "success" = "info",
  time = 0
): void {
  const store = useToastStore.getState();

  if (main) {
    store.setMainToast(message, tipBackgroundMap[type]);
    if (time) setTimeout(clearMainTip, time);
  } else {
    store.addToast(message, type, false, time);
  }
}
export function showMainTip(): void {
  const store = useToastStore.getState();
  const main = store.getMainToast();
  if (main) {
    const tooltip = document.getElementById("tooltip");
    if (tooltip) {
      tooltip.style.background = main.color;
      tooltip.innerHTML = main.message;
    }
  }
}
export function clearMainTip(): void {
  const store = useToastStore.getState();
  store.clearMainToast();
  const tooltip = document.getElementById("tooltip");
  if (tooltip) {
    tooltip.innerHTML = "";
    tooltip.style.background = "";
  }
}
export function showDataTip(event: MouseEvent): void {
  const target = getTipTarget(event.target);
  if (!target) return;

  let dataTip = target.dataset.tip;
  if (!dataTip) return;

  const shortcut = target.dataset.shortcut;
  if (shortcut && !MOBILE) dataTip += `. Shortcut: ${shortcut}`;

  useToastStore.getState().showHoverTooltip(dataTip, event.clientX, event.clientY, target);
}
export function hideDataTip(event: MouseEvent): void {
  const hoverTooltip = useToastStore.getState().hoverTooltip;
  if (!hoverTooltip) return;

  const nextTarget = event.relatedTarget;
  if (nextTarget instanceof Node && hoverTooltip.target.contains(nextTarget)) return;

  useToastStore.getState().hideHoverTooltip();
}
export function showElementLockTip(event: MouseEvent): void {
  const eventTarget = event.target;
  const target =
    getTipTarget(eventTarget) ??
    (eventTarget instanceof Element ? (eventTarget.closest<HTMLElement>("button") ?? eventTarget) : null);
  if (!target) return;

  const locked = target.classList.contains("icon-lock");
  const message = locked
    ? "Locked. Click to unlock the element and allow it to be changed by regeneration tools"
    : "Unlocked. Click to lock the element and prevent changes to it by regeneration tools";
  useToastStore.getState().showHoverTooltip(message, event.clientX, event.clientY, target);
}
export function showNotes(e: MouseEvent): void {
  if (isDialogVisible("notesEditor")) return;
  const target = e.target as HTMLElement;
  let id = target.id || (target.parentNode as HTMLElement)?.id || (target.parentNode?.parentNode as HTMLElement)?.id;
  if ((target.parentNode?.parentNode as HTMLElement)?.id === "burgLabels") id = `burg${target.dataset.id}`;
  else if ((target.parentNode?.parentNode as HTMLElement)?.id === "burgIcons") id = `burg${target.dataset.id}`;

  const note = worldContext.notes.find(note => note.id === id);
  if (note !== undefined && note.legend !== "") {
    if (currentNoteId === id) return;
    currentNoteId = id;

    setHoverNotesState({ isVisible: true, name: note.name, legend: note.legend });
  } else if (currentNoteId === null && !appPreferencesStore.getState().pinNotes && !isDialogVisible("markerEditor")) {
    // Only clear notes if none are currently pinned/shown; once a note is visible, keep it
    // until another note replaces it so iframes (e.g. encounter, dungeon) don't reload on mouse-out
    setHoverNotesState({ isVisible: false, name: "", legend: "" });
  }
}
export function showMapTooltip(point: [number, number], e: MouseEvent, i: number, g: number): void {
  tip("");
  if (!worldContext.pack?.cells) return;
  const path = e.composedPath ? e.composedPath() : getComposedPath((e.target as Node | null) ?? window);
  if (!path[path.length - 8]) return;
  const group = (path[path.length - 7] as HTMLElement).id;
  const subgroup = (path[path.length - 8] as HTMLElement).id;
  const land = worldContext.pack.cells.h[i] >= 20;

  if (group === "armies") {
    tip(i18n.t("messages.tooltipService.clickEdit", { name: (e.target as HTMLElement).parentElement!.dataset.name }));
    return;
  }

  if (group === "emblems" && (e.target as SVGElement).tagName === "use") {
    const parent = (e.target as SVGElement).parentElement!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [g2, type]: [EmblemEl[], string] =
      parent.id === "burgEmblems"
        ? [worldContext.pack.burgs as EmblemEl[], "burg"]
        : parent.id === "provinceEmblems"
          ? [worldContext.pack.provinces as EmblemEl[], "province"]
          : [worldContext.pack.states as EmblemEl[], "state"];
    const idx = +(e.target as SVGElement).dataset.i!;
    if (e.shiftKey) highlightEmblemElement(type, g2[idx]);

    d3.select(e.target as Element).raise();
    d3.select(parent).raise();

    const entity = g2[idx];
    if (!entity) return;
    const name = entity.fullName || entity.name;
    tip(i18n.t(`messages.tooltipService.emblem.${type}`, { name }));
    return;
  }

  // The coastline's wide hit stroke paints above #rivers; show the river (or route) beneath it instead.
  const underCoastline =
    group === "coastline" ? findFeatureUnderCoastline(e.target as Element, e.clientX, e.clientY) : null;
  const hoverTarget = (underCoastline?.el ?? e.target) as HTMLElement;
  const hoverGroup = underCoastline ? (underCoastline.kind === "river" ? "rivers" : "routes") : group;

  if (hoverGroup === "rivers") {
    const river = +hoverTarget.id.slice(5);
    const r = worldContext.pack.rivers.find(r => r.i === river);
    const name = getRiverNameLabel(r);
    tip(i18n.t("messages.tooltipService.clickEdit", { name }));
    const riversOverviewEl = getVisibleDialogElement("riversOverview");
    if (riversOverviewEl) highlightEditorLine(riversOverviewEl, river, 5000);
    return;
  }

  if (hoverGroup === "routes") {
    const routeId = +hoverTarget.id.slice(5);
    const route = worldContext.pack.routes.find(route => route.i === routeId);
    if (route) {
      if (route.name) {
        tip(i18n.t("messages.tooltipService.clickEditRoute", { name: route.name }));
        return;
      }
      tip(i18n.t("messages.tooltipService.clickEditRoute2"));
      return;
    }
  }

  if (group === "terrain") {
    tip(i18n.t("messages.tooltipService.clickEditReliefIcon"));
    return;
  }

  if (subgroup === "burgLabels" || subgroup === "burgIcons") {
    const burgId = +(path[path.length - 10] as HTMLElement).dataset.id!;
    if (burgId) {
      const burg = worldContext.pack.burgs[burgId];
      const population = si((burg.population ?? 0) * worldContext.populationRate * worldContext.urbanization);
      let garrisonNote = "";
      if (burg.group === "fort" && burg.state) {
        // Phase 5: show land troops stationed on / near this fort cell
        const state = worldContext.pack.states[burg.state];
        const garrison =
          state?.military?.filter(r => !r.n && r.cell === burg.cell).reduce((sum, r) => sum + (r.a || 0), 0) ?? 0;
        if (garrison > 0) {
          garrisonNote = ` Garrison on site: ${si(Math.round(garrison))}.`;
        } else {
          const nearby =
            state?.military
              ?.filter(r => !r.n && Math.hypot(r.x - burg.x, r.y - burg.y) < 15)
              .reduce((sum, r) => sum + (r.a || 0), 0) ?? 0;
          if (nearby > 0) garrisonNote = ` Nearby troops: ${si(Math.round(nearby))}.`;
        }
      }
      tip(
        i18n.t("messages.tooltipService.populationClickEdit", {
          name: burg.name,
          group: getBurgGroupLabel(burg.group),
          population,
          garrisonNote
        })
      );
      const burgsOverviewEl = getVisibleDialogElement("burgsOverview");
      if (burgsOverviewEl) highlightEditorLine(burgsOverviewEl, burgId, 5000);
      return;
    }
  }

  if (group === "labels") {
    tip(i18n.t("messages.tooltipService.clickEditLabel"));
    return;
  }
  if (group === "markers") {
    tip(i18n.t("messages.tooltipService.clickEditMarkerHold"));
    return;
  }

  if (tooltipExtensions.showMapTooltip?.(point, e, i, g, group, subgroup)) return;

  if (group === "ruler") {
    const tag = (e.target as SVGElement).tagName;
    const className = (e.target as SVGElement).getAttribute("class");
    if (tag === "circle" && className === "edge") {
      tip(i18n.t("messages.tooltipService.dragAdjustHoldCtrl"));
      return;
    }
    if (tag === "circle" && className === "control") {
      tip(i18n.t("messages.tooltipService.dragAdjustHoldShift"));
      return;
    }
    if (tag === "circle") {
      tip(i18n.t("messages.tooltipService.dragAdjustMeasurer"));
      return;
    }
    if (tag === "polyline") {
      tip(i18n.t("messages.tooltipService.clickDragAddControl"));
      return;
    }
    if (tag === "path") {
      tip(i18n.t("messages.tooltipService.dragMoveMeasurer"));
      return;
    }
    if (tag === "text") {
      tip(i18n.t("messages.tooltipService.dragMoveClickRemove"));
      return;
    }
  }

  if (subgroup === "burgIcons") {
    tip(i18n.t("messages.tooltipService.clickEditBurg"));
    return;
  }
  if (subgroup === "burgLabels") {
    tip(i18n.t("messages.tooltipService.clickEditBurg"));
    return;
  }

  if (group === "lakes" && !land) {
    const lakeId = +(e.target as HTMLElement).dataset.f!;
    const name = worldContext.pack.features[lakeId]?.name;
    const fullName = subgroup === "freshwater" ? name : `${name} ${subgroup}`;
    tip(i18n.t("messages.tooltipService.lakeClickEdit", { fullName }));
    return;
  }
  if (group === "coastline") {
    tip(i18n.t("messages.tooltipService.clickEditCoastline"));
    return;
  }

  if (group === "zones") {
    const zoneEl = path[path.length - 8] as HTMLElement;
    const zoneId = +zoneEl.dataset.id!;
    const zone = worldContext.pack.zones.find(zone => zone.i === zoneId);
    if (zone) tip(zone.name);
    const zonesEditorEl = getVisibleDialogElement("zonesEditor");
    if (zonesEditorEl) highlightEditorLine(zonesEditorEl, zoneId, 5000);
    return;
  }

  if (group === "combatDeaths") {
    tip(getCombatDeathsTip(i));
    return;
  }

  if (group === "ice") {
    tip(i18n.t("messages.tooltipService.clickEditIce"));
    return;
  }

  if (layerIsOn("togglePrecipitation") && land) tip(getDisplayedPrecipitation(i));
  else if (layerIsOn("toggleCombatDeaths")) tip(getCombatDeathsTip(i));
  else if (layerIsOn("togglePopulation")) tip(getPopulationTip(i));
  else if (layerIsOn("toggleTemperature"))
    tip(
      i18n.t("messages.tooltipService.temperature", {
        convertTemperature: convertTemperature(worldContext.grid.cells.temp[g])
      })
    );
  else if (layerIsOn("toggleBiomes") && worldContext.pack.cells.biomeCode[i]) {
    const biome = worldContext.pack.cells.biomeCode[i];
    tip(i18n.t("messages.tooltipService.biome", { name: getBiomeNameLabel(worldContext.biomesData.name[biome]) }));
    const biomesEditorEl = getVisibleDialogElement("biomesEditor");
    if (biomesEditorEl) highlightEditorLine(biomesEditorEl, biome);
  } else if (layerIsOn("toggleCoastalHabitats")) {
    const cells = worldContext.pack.cells;
    const isLand = cells.h[i] >= 20;
    const code = isLand ? (cells.coastalHabitat?.[i] ?? 0) : (cells.nearshoreHabitat?.[i] ?? 0);
    if (code) {
      const def = isLand ? getCoastalHabitatDefinition(code) : getNearshoreHabitatDefinition(code);
      tip(
        i18n.t(isLand ? "messages.tooltipService.coastalHabitat" : "messages.tooltipService.nearshoreHabitat", {
          label: getHabitatLabel(def),
          hint: getHabitatHint(def)
        })
      );
    } else {
      tip(i18n.t("messages.tooltipService.noCoastalNearshoreHabitat"));
    }
  } else if (layerIsOn("toggleReligions") && worldContext.pack.cells.religion[i]) {
    const religion = worldContext.pack.cells.religion[i];
    const r = worldContext.pack.religions[religion];
    const type = r.type === "Cult" || r.type === "Heresy" ? r.type : `${r.type} religion`;
    tip(`${type}: ${r.name}`);
    const religionsEditorEl = getVisibleDialogElement("religionsEditor");
    if (religionsEditorEl) highlightEditorLine(religionsEditorEl, religion);
  } else if (worldContext.pack.cells.state[i] && (layerIsOn("toggleProvinces") || layerIsOn("toggleStates"))) {
    const state = worldContext.pack.cells.state[i];
    const province = worldContext.pack.cells.province[i];
    tip(getCellPoliticalSummary(i));
    const statesEditorEl = getVisibleDialogElement("statesEditor");
    if (statesEditorEl) highlightEditorLine(statesEditorEl, state);
    const diplomacyEditorEl = getVisibleDialogElement("diplomacyEditor");
    if (diplomacyEditorEl) highlightEditorLine(diplomacyEditorEl, state);
    const militaryOverviewEl = getVisibleDialogElement("militaryOverview");
    if (militaryOverviewEl) highlightEditorLine(militaryOverviewEl, state);
    const provincesEditorEl = getVisibleDialogElement("provincesEditor");
    if (provincesEditorEl) highlightEditorLine(provincesEditorEl, province);
    const mergeStatesForm = getVisibleDialogElement("mergeStatesForm");
    if (mergeStatesForm) highlightEditorLine(mergeStatesForm, state);
  } else if (layerIsOn("toggleCultures") && worldContext.pack.cells.culture[i]) {
    const culture = worldContext.pack.cells.culture[i];
    tip(i18n.t("messages.tooltipService.culture", { name: worldContext.pack.cultures[culture].name }));
    const culturesEditorEl = getVisibleDialogElement("culturesEditor");
    if (culturesEditorEl) highlightEditorLine(culturesEditorEl, culture);
  } else if (layerIsOn("toggleHeight"))
    tip(i18n.t("messages.tooltipService.height", { getFriendlyHeight: getFriendlyHeight(point) }));
}
export function highlightEditorLine(editor: HTMLElement, id: number, timeout = 10000): void {
  for (const el of editor.getElementsByClassName("hovered")) el.classList.remove("hovered");
  const hovered = Array.from(editor.querySelectorAll("div")).find(el => el.dataset.id === String(id));
  if (hovered) hovered.classList.add("hovered");
  if (timeout)
    setTimeout(() => {
      hovered?.classList.remove("hovered");
    }, timeout);
}
export function highlightEmblemElement(type: string, el: EmblemEl): void {
  const id = el.i;
  const cells = worldContext.pack.cells;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const animation = d3.transition().duration(1000).ease(d3.easeSinIn);

  if (type === "burg") {
    const { x = 0, y = 0 } = el;
    view.debug
      .append("circle")
      .attr("cx", x)
      .attr("cy", y)
      .attr("r", 0)
      .attr("fill", "none")
      .attr("stroke", "#d0240f")
      .attr("stroke-width", 1)
      .attr("opacity", 1)
      .transition(animation)
      .attr("r", 20)
      .attr("opacity", 0.1)
      .attr("stroke-width", 0)
      .remove();
    return;
  }

  const [x, y] = el.pole || worldContext.pack.cells.p[el.center!];
  const obj = type === "state" ? cells.state : cells.province;
  const borderCells = cells.i.filter(
    (cellId: number) => obj[cellId] === id && cells.c[cellId].some((n: number) => obj[n] !== id)
  );
  const data = Array.from(borderCells)
    .filter((_c, idx) => !(idx % 2))
    .map((cellId: number) => cells.p[cellId])
    .map((pt: [number, number]) => [pt[0], pt[1], Math.hypot(pt[0] - x, pt[1] - y)]);

  view.debug
    .selectAll("line")
    .data(data)
    .enter()
    .append("line")
    .attr("x1", x)
    .attr("y1", y)
    .attr("x2", (d: number[]) => d[0])
    .attr("y2", (d: number[]) => d[1])
    .attr("stroke", "#d0240f")
    .attr("stroke-width", 0.5)
    .attr("opacity", 0.2)
    .attr("stroke-dashoffset", (d: number[]) => d[2])
    .attr("stroke-dasharray", (d: number[]) => d[2])
    .transition(animation)
    .attr("stroke-dashoffset", 0)
    .attr("opacity", 1)
    .transition()
    .delay(1000)
    .attr("stroke-dashoffset", (d: number[]) => d[2])
    .attr("opacity", 0)
    .remove();
}

const tipBackgroundMap: Record<string, string> = {
  info: "linear-gradient(0.1turn, #ffffff00, #5e5c5c80, #ffffff00)",
  success: "linear-gradient(0.1turn, #ffffff00, #127912cc, #ffffff00)",
  warn: "linear-gradient(0.1turn, #ffffff00, #be5d08cc, #ffffff00)",
  error: "linear-gradient(0.1turn, #ffffff00, #e11d1dcc, #ffffff00)"
};
// @ts-expect-error userAgentData is not strictly in standard TS DOM
const MOBILE: boolean = window.innerWidth < 600 || navigator.userAgentData?.mobile;
let currentNoteId: string | null = null;

function getTipTarget(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;
}
