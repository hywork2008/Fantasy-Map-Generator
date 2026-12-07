import { drag, easeSinInOut, pointer, select, sum, transition } from "d3";
import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { lockRegimentForBattle, unlockRegimentForBattle } from "@/generators/battleLock";
import i18n from "@/i18n";
import { regimentCampaignAnchor } from "@/renderers/campaignFocus";
import { campaignSidePx, kmPerMapPixel } from "@/renderers/campaignWindow";
import { drawRegiment, moveRegiment } from "@/renderers/index";
import { moveRegiment as moveRegimentCommand } from "@/runtime/worldRuntime";
import { GenerationPipeline } from "@/services/generationPipeline";
import { clearMainTip, tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { findCell } from "@/services/worldCellLookup";
import { mapSetting } from "@/simulation/mapOptions";
import { elSelected, modules, setElSelected } from "@/store/editorState";
import { layerIsOn } from "@/store/layerUtils";
import { getRegimentEditorState, setRegimentEditorState } from "@/store/regimentEditorState";
import type { MilitaryRegiment } from "@/types/models";
import type { WorldNote } from "@/types/WorldState";
import { closeDialog, closeDialogs, openConfirm, openDialog } from "@/ui/dialogs/dialogService";
import { last, rn } from "@/utils";
import { EditorBus } from "@/utils/editorBus";
import { isGunpowderEraEnabled, isGunpowderEraMilitaryUnit } from "@/utils/gunpowderEra";
import { getElementBySelector } from "@/utils/nodeUtils";
import { Battle, type BattleRegiment } from "./battle-screen";
import { interactionManager } from "./interactionManager";
import { toggleMilitary } from "./layers";
import { editNotes } from "./notes-editor";

let worldContext: WorldContext;
let appServices: AppServices;

let _regDragState: {
  reg: MilitaryRegiment;
  w: number;
  h: number;
  size: number;
  self: boolean;
  baseRect: Element;
  text: Element;
  iconRect: Element;
  icon: SVGElement;
  image: SVGImageElement;
  baseLine: d3.Selection<SVGLineElement, unknown, null, undefined>;
  rotationControl: d3.Selection<SVGCircleElement, unknown, null, undefined>;
  pendingX: number;
  pendingY: number;
} | null = null;

type RegimentBounds = { x: number; y: number; width: number; height: number };

function getRegEl(): SVGGElement {
  return elSelected!.node() as SVGGElement;
}

function getOptionalRegEl(): SVGGElement | null {
  return (elSelected?.node() as SVGGElement | null) ?? null;
}

function findRegiment(stateId: number, regimentId: number): MilitaryRegiment | undefined {
  return (worldContext.pack.states[stateId]?.military as MilitaryRegiment[] | undefined)?.find(r => r.i === regimentId);
}

/** Regiments of states at war with `stateId`. Diplomacy "Enemy" on either side counts. */
function enemyRegiments(stateId: number): { state: number; i: number; x: number; y: number }[] {
  const states = worldContext.pack.states;
  const own = states[stateId];
  if (!own) return [];
  const forces: { state: number; i: number; x: number; y: number }[] = [];
  for (let otherId = 0; otherId < states.length; otherId++) {
    if (otherId === stateId) continue;
    const other = states[otherId];
    if (!other || other.removed) continue;
    const forward = own.diplomacy?.[otherId];
    const back = other.diplomacy?.[stateId];
    if (forward !== "Enemy" && back !== "Enemy") continue;
    for (const regiment of other.military ?? []) {
      if (!Number.isFinite(regiment.x) || !Number.isFinite(regiment.y)) continue;
      forces.push({ state: regiment.state, i: regiment.i, x: regiment.x, y: regiment.y });
    }
  }
  return forces;
}

// Reads the regiment currently open in the editor from regimentEditorState, not from DOM
// dataset attributes — the store is the source of truth once syncRegimentState() has run.
function getRegiment(): MilitaryRegiment | undefined {
  const { stateId, regimentId } = getRegimentEditorState();
  if (stateId === null || regimentId === null) return undefined;
  return findRegiment(stateId, regimentId);
}

function syncRegimentState(regiment: MilitaryRegiment, stateId: number): void {
  const unitOptions = (worldContext.options.military ?? []).filter(
    unit => isGunpowderEraEnabled(worldContext.options) || !isGunpowderEraMilitaryUnit(unit)
  );
  setRegimentEditorState({
    regimentId: regiment.i,
    stateId,
    name: regiment.name,
    isNaval: !!regiment.n,
    icon: regiment.icon ?? "",
    units: unitOptions.map((u: { name: string; type: string }) => ({
      name: u.name,
      type: u.type,
      count: regiment.u[u.name] || 0
    }))
  });
}

function drawMarchRoute(): void {
  const reg = getRegiment()!;
  const clr = worldContext.pack.states[getRegimentEditorState().stateId!].color ?? "#ff0000";

  const routeGroup = view.viewbox
    .insert("g", "g#armies")
    .attr("id", "regimentMarchRoute")
    .attr("pointer-events", "none");

  if (!reg.path || reg.path.length === 0) return;

  const pathIndex = reg.pathIndex || 0;
  // Start from the current exact position
  let d = `M ${reg.x},${reg.y}`;

  // Connect through the remaining cells in the path
  for (let i = pathIndex; i < reg.path.length; i++) {
    const cellId = reg.path[i];
    const p = worldContext.pack.cells.p[cellId];
    if (p) {
      d += ` L ${p[0]},${p[1]}`;
    }
  }

  routeGroup
    .append("path")
    .attr("d", d)
    .attr("fill", "none")
    .attr("stroke", clr)
    .attr("stroke-width", 2)
    .attr("stroke-dasharray", "4,4")
    .attr("opacity", 0.8)
    .style("animation", "dash 1s linear infinite");
}

function drawRotationControl(): void {
  const reg = getRegiment()!;
  const bbox = getRegimentBounds(reg);

  view.debug
    .append("circle")
    .attr("id", "rotationControl")
    .attr("cx", bbox.x + bbox.width)
    .attr("cy", bbox.y + bbox.height / 2)
    .attr("r", 1)
    .attr("opacity", 1)
    .attr("fill", "yellow")
    .attr("stroke-width", 0.3)
    .attr("stroke", "black")
    .attr("cursor", "alias")
    .attr("transform", `rotate(${reg.angle || 0})`)
    .attr("transform-origin", `${reg.x}px ${reg.y}px`)
    .on("mouseenter", () => tip(i18n.t("messages.regimentEditor.dragRotateRegiment"), true))
    .on("mouseleave", () => tip("", true))
    .call(drag<SVGCircleElement, unknown>().on("drag", rotateRegimentDrag));
}

function getRegimentBounds(regiment: MilitaryRegiment): RegimentBounds {
  try {
    const bbox = getOptionalRegEl()?.getBBox();
    if (bbox && Number.isFinite(bbox.width) && Number.isFinite(bbox.height) && (bbox.width > 0 || bbox.height > 0)) {
      return bbox;
    }
  } catch {
    // WebGL hybrid hides the SVG armies layer; hidden SVG nodes may not expose a useful bbox.
  }

  const size = Math.max(+view.armies.attr("box-size") || 6, 1);
  const width = regiment.n ? size * 4 : size * 6;
  const height = size * 2;
  return {
    x: regiment.x - width / 2,
    y: regiment.y - size,
    width,
    height
  };
}

function rotateRegimentDrag(this: SVGCircleElement, event: d3.D3DragEvent<SVGCircleElement, unknown, unknown>): void {
  const reg = getRegiment()!;
  const { x, y } = event;
  const angle = rn(Math.atan2(y - reg.y, x - reg.x) * (180 / Math.PI), 2);
  getOptionalRegEl()?.setAttribute("transform", `rotate(${angle})`);
  this.setAttribute("transform", `rotate(${angle})`);
  reg.angle = rn(angle, 2);
}

function dragRegimentStart(this: SVGGElement): void {
  select(this).raise();
  select(this.parentNode as Element).raise();
  const reg = (worldContext.pack.states[+this.dataset.state!].military as MilitaryRegiment[])?.find(
    r => r.i === +this.dataset.id!
  );
  if (!reg) return;
  const size = +view.armies.attr("box-size");
  const w = reg.n ? size * 4 : size * 6;
  const h = size * 2;
  _regDragState = {
    reg,
    w,
    h,
    size,
    self: (getRegEl() as Node) === (this as Node),
    baseRect: this.querySelector("rect")!,
    text: this.querySelector("text")!,
    iconRect: this.querySelectorAll("rect")[1],
    icon: this.querySelector(".regimentIcon") as SVGElement,
    image: this.querySelector(".regimentImage") as SVGImageElement,
    baseLine: view.viewbox.select("g#regimentBase > line"),
    rotationControl: view.debug.select("#rotationControl"),
    pendingX: reg.x,
    pendingY: reg.y
  };
}

function dragRegimentDrag(this: SVGGElement, event: d3.D3DragEvent<SVGGElement, unknown, unknown>): void {
  if (!_regDragState) return;
  const { w, h, size, self, baseRect, text, iconRect, icon, image, baseLine, rotationControl } = _regDragState;
  const { x, y } = event;
  _regDragState.pendingX = x;
  _regDragState.pendingY = y;
  const x1 = rn(x - w / 2, 2);
  const y1 = rn(y - size, 2);
  this.setAttribute("transform-origin", `${x}px ${y}px`);
  baseRect.setAttribute("x", String(x1));
  baseRect.setAttribute("y", String(y1));
  text.setAttribute("x", String(x));
  text.setAttribute("y", String(y));
  iconRect.setAttribute("x", String(x1 - h));
  iconRect.setAttribute("y", String(y1));
  icon.setAttribute("x", String(x1 - size));
  icon.setAttribute("y", String(y));
  image.setAttribute("x", String(x1 - h));
  image.setAttribute("y", String(y1));
  if (self) {
    baseLine.attr("x2", x).attr("y2", y);
    rotationControl
      .attr("cx", x1 + w)
      .attr("cy", y)
      .attr("transform-origin", `${x}px ${y}px`);
  }
}

function dragRegimentEnd(): void {
  if (!_regDragState) return;
  const { reg, pendingX, pendingY } = _regDragState;
  moveRegimentCommand({ stateId: reg.state, regimentId: reg.i, x: pendingX, y: pendingY });
  _regDragState = null;
}

function closeEditor(): void {
  view.debug.selectAll("*").remove();
  view.viewbox.selectAll("g#regimentMarchRoute").remove();
  view.armies.selectAll(":scope > g").classed("draggable", false);
  view.armies
    .selectAll<SVGGElement, unknown>("g>g")
    .call(drag<SVGGElement, unknown>().on("drag", null).on("end", null));
  setRegimentEditorState({ isOpen: false, mode: "normal" });
  EditorBus.restoreDefaultEvents();
  setElSelected(null);
  modules.editRegiment = false;
}

export function editRegiment(selectorOrEl?: string | Element): void {
  const rawEl =
    typeof selectorOrEl === "string" ? getElementBySelector<SVGGElement>(selectorOrEl) : (selectorOrEl ?? null);
  if (!(rawEl instanceof SVGGElement)) return;
  openRegimentEditor(+rawEl.dataset.state!, +rawEl.dataset.id!, rawEl);
}

export function editRegimentById(stateId: number, regimentId: number): void {
  const rawEl = getElementBySelector<SVGGElement>(`#regiment${stateId}-${regimentId}`);
  openRegimentEditor(stateId, regimentId, rawEl);
}

function openRegimentEditor(stateId: number, regimentId: number, rawEl: SVGGElement | null): void {
  if (view.customization) return;
  closeDialogs(".stable");
  if (!layerIsOn("toggleMilitary")) toggleMilitary();

  view.armies.selectAll(":scope > g").classed("draggable", true);
  view.armies
    .selectAll<SVGGElement, unknown>(":scope > g > g")
    .call(
      drag<SVGGElement, unknown>()
        .on("start", dragRegimentStart)
        .on("drag", dragRegimentDrag)
        .on("end", dragRegimentEnd)
    );

  setElSelected(rawEl ? select(rawEl) : null);
  if (!worldContext.pack.states[stateId]) return;
  const reg = findRegiment(stateId, regimentId);
  if (!reg) return;

  syncRegimentState(reg, stateId);
  drawMarchRoute();
  drawRotationControl();

  setRegimentEditorState({ isOpen: true, mode: "normal" });

  openDialog("regimentEditor", {
    resizable: false,
    onClose: closeEditor,
    position: { my: "left top", at: "left+10 top+10", of: "#map" }
  });

  modules.editRegiment = true;
}

export const regimentEditorActions = {
  changeName(name: string): void {
    const reg = getRegiment();
    if (!reg) return;
    reg.name = name;
    setRegimentEditorState({ name });
  },

  restoreName(): void {
    const reg = getRegiment();
    if (!reg) return;
    const regs = worldContext.pack.states[getRegimentEditorState().stateId!].military ?? [];
    const name = GenerationPipeline.Military.getName(reg, regs);
    reg.name = name;
    setRegimentEditorState({ name });
  },

  changeType(): void {
    const reg = getRegiment();
    if (!reg) return;
    reg.n = +!reg.n;
    const isNaval = !!reg.n;
    setRegimentEditorState({ isNaval });

    const size = +view.armies.attr("box-size");
    const baseRect = getRegEl().querySelectorAll("rect")[0];
    const iconRect = getRegEl().querySelectorAll("rect")[1];
    const icon = getRegEl().querySelector(".regimentIcon") as SVGElement;
    const x = isNaval ? reg.x - size * 2 : reg.x - size * 3;
    baseRect.setAttribute("x", String(x));
    baseRect.setAttribute("width", String(isNaval ? size * 4 : size * 6));
    iconRect.setAttribute("x", String(x - size * 2));
    icon.setAttribute("x", String(x - size));
    (getRegEl().querySelector("text") as SVGTextElement).textContent = String(
      GenerationPipeline.Military.getTotal(reg)
    );
  },

  changeEmblem(): void {
    const regiment = getRegiment();
    if (!regiment) return;
    const regEl = getRegEl();

    EditorBus.selectIcon(regiment.icon ?? "", (value: string) => {
      regiment.icon = value;
      setRegimentEditorState({ icon: value });
      if (!regEl?.isConnected) return;
      const isExternal = value.startsWith("http") || value.startsWith("data:image");
      (regEl.querySelector(".regimentIcon") as SVGElement).textContent = isExternal ? "" : value;
      (regEl.querySelector(".regimentImage") as SVGImageElement).setAttribute("href", isExternal ? value : "");
    });
  },

  changeUnit(unitName: string, count: number): void {
    const reg = getRegiment();
    if (!reg) return;
    reg.u[unitName] = count;
    reg.a = sum(Object.values(reg.u) as number[]);
    (getRegEl().querySelector("text") as SVGTextElement).textContent = String(
      GenerationPipeline.Military.getTotal(reg)
    );

    const units = getRegimentEditorState().units.map(u => (u.name === unitName ? { ...u, count } : u));
    setRegimentEditorState({ units });

    document.dispatchEvent(new CustomEvent("fmg:refresh-military"));
  },

  splitRegiment(): void {
    const reg = getRegiment();
    if (!reg) return;
    const u1 = reg.u;
    const state = getRegimentEditorState().stateId!;
    const military = worldContext.pack.states[state].military ?? [];
    const i = last(military).i + 1;
    const u2 = Object.assign({}, u1);

    Object.keys(u2).forEach(u => {
      u2[u] = Math.floor(u2[u] / 2);
    });
    const a = sum(Object.values(u2) as number[]);
    if (!a) {
      tip(i18n.t("messages.regimentEditor.enoughForcesSplit"), false, "error");
      return;
    }

    Object.keys(u1).forEach(u => {
      u1[u] = Math.ceil(u1[u] / 2);
    });
    reg.a = sum(Object.values(u1) as number[]);
    (getRegEl().querySelector("text") as SVGTextElement).textContent = String(
      GenerationPipeline.Military.getTotal(reg)
    );

    // sync updated counts to store
    const unitOptions = worldContext.options.military ?? [];
    setRegimentEditorState({
      units: unitOptions.map((u: { name: string; type: string }) => ({
        name: u.name,
        type: u.type,
        count: reg.u[u.name] || 0
      }))
    });

    const shift = +view.armies.attr("box-size") * 2;
    const findY = (x: number, startY: number) => {
      let yVal = startY;
      do {
        yVal += shift;
      } while (military.find(r => (r as MilitaryRegiment).x === x && (r as MilitaryRegiment).y === yVal));
      return yVal;
    };
    const newReg = {
      a,
      cell: reg.cell,
      i,
      n: reg.n,
      u: u2,
      x: reg.x,
      y: findY(reg.x, reg.y),
      bx: reg.bx,
      by: reg.by,
      state,
      icon: reg.icon
    } as MilitaryRegiment;
    newReg.name = GenerationPipeline.Military.getName(newReg, military);
    military.push(newReg);
    GenerationPipeline.Military.generateNote(newReg, worldContext.pack.states[state]);
    drawRegiment(worldContext, viewContext, appServices, newReg, state);

    document.dispatchEvent(new CustomEvent("fmg:refresh-military"));
  },

  toggleAdd(): void {
    const { mode } = getRegimentEditorState();
    if (mode === "adding") {
      clearMainTip();
      interactionManager.resetClickHandler();
      view.viewbox.style("cursor", "default");
      setRegimentEditorState({ mode: "normal" });
    } else {
      setRegimentEditorState({ mode: "adding" });
      view.viewbox.style("cursor", "crosshair");
      interactionManager.setClickHandler(addRegimentOnClick);
      tip(i18n.t("messages.regimentEditor.clickMapCreateNew"), true);
    }
  },

  toggleAttack(): void {
    const { mode } = getRegimentEditorState();
    if (mode === "attacking") {
      clearMainTip();
      view.armies.selectAll(":scope > g").classed("draggable", true);
      interactionManager.resetClickHandler();
      view.viewbox.style("cursor", "default");
      setRegimentEditorState({ mode: "normal" });
    } else {
      setRegimentEditorState({ mode: "attacking" });
      view.viewbox.style("cursor", "crosshair");
      interactionManager.setClickHandler(attackRegimentOnClick);
      tip(i18n.t("messages.regimentEditor.clickAnotherRegimentInitiate"), true);
      view.armies.selectAll(":scope > g").classed("draggable", false);
    }
  },

  toggleAttach(): void {
    const { mode } = getRegimentEditorState();
    if (mode === "attaching") {
      clearMainTip();
      view.armies.selectAll(":scope > g").classed("draggable", true);
      interactionManager.resetClickHandler();
      view.viewbox.style("cursor", "default");
      setRegimentEditorState({ mode: "normal" });
    } else {
      setRegimentEditorState({ mode: "attaching" });
      view.viewbox.style("cursor", "crosshair");
      interactionManager.setClickHandler(attachRegimentOnClick);
      tip(i18n.t("messages.regimentEditor.clickAnotherRegimentUnite"), true);
      view.armies.selectAll(":scope > g").classed("draggable", false);
    }
  },

  regenerateLegend(): void {
    const index = worldContext.notes.findIndex((n: WorldNote) => n.id === getRegEl().id);
    if (index !== -1) worldContext.notes.splice(index, 1);
    const s = worldContext.pack.states[getRegimentEditorState().stateId!];
    GenerationPipeline.Military.generateNote(getRegiment()!, s);
  },

  editLegend(): void {
    const reg = getRegiment();
    if (!reg) return;
    editNotes(getRegEl().id, reg.name);
  },

  viewIn3d(): boolean {
    const regiment = getRegiment();
    if (!regiment || !Number.isFinite(regiment.x) || !Number.isFinite(regiment.y)) return false;
    const battle = Battle.context;
    const anchor = regimentCampaignAnchor({
      regiment: { state: regiment.state, i: regiment.i, x: regiment.x, y: regiment.y },
      battle: battle
        ? {
            x: battle.x,
            y: battle.y,
            cell: battle.cell,
            attackers: battle.attackers.regiments,
            defenders: battle.defenders.regiments
          }
        : null,
      enemies: enemyRegiments(regiment.state),
      contactReachPx: campaignSidePx(kmPerMapPixel(worldContext.distanceScale, mapSetting("distanceUnit"))),
      cellAt: findCell
    });
    void import("./viewMode").then(({ openCampaignViewAt }) => openCampaignViewAt(anchor.x, anchor.y));
    return true;
  },

  removeRegiment(): void {
    openConfirm(i18n.t("messages.regimentEditor.sureWantRemoveRegiment"), {
      title: i18n.t("messages.regimentEditor.removeRegiment"),
      confirm: i18n.t("common.remove"),
      onConfirm: () => {
        const military = worldContext.pack.states[getRegimentEditorState().stateId!].military ?? [];
        const reg = getRegiment();
        if (!reg) return;
        const regIndex = military.indexOf(reg);
        if (regIndex === -1) return;
        military.splice(regIndex, 1);

        const index = worldContext.notes.findIndex((n: WorldNote) => n.id === getRegEl().id);
        if (index !== -1) worldContext.notes.splice(index, 1);
        getRegEl().remove();

        document.dispatchEvent(new CustomEvent("fmg:refresh-military"));
        closeDialog("regimentEditor");
      }
    });
  }
};

function addRegimentOnClick(this: SVGElement, event: MouseEvent): void {
  const pt = pointer(event, this) as [number, number];
  const cell = findCell(pt[0], pt[1]);
  const [x, y] = worldContext.pack.cells.p[cell];
  const state = getRegimentEditorState().stateId!;
  const military = worldContext.pack.states[state].military ?? [];
  const i = military.length ? last(military).i + 1 : 0;
  const n = +(worldContext.pack.cells.h[cell] < 20);
  const reg = { a: 0, cell, i, n, u: {}, x, y, bx: x, by: y, state, icon: "🛡️" } as MilitaryRegiment;
  reg.name = GenerationPipeline.Military.getName(reg, military);
  military.push(reg);
  GenerationPipeline.Military.generateNote(reg, worldContext.pack.states[state]);
  drawRegiment(worldContext, viewContext, appServices, reg, state);
  document.dispatchEvent(new CustomEvent("fmg:refresh-military"));
  regimentEditorActions.toggleAdd();
}

function attackRegimentOnClick(this: SVGElement, event: MouseEvent): void {
  const target = event.target as SVGElement;
  const regSelected = target.parentElement!;
  const army = regSelected.parentElement!;
  const oldState = getRegimentEditorState().stateId!;
  const newState = +regSelected.dataset.state!;

  if (army.parentElement!.id !== "armies") {
    tip(i18n.t("messages.regimentEditor.clickRegimentAttack"), false, "error");
    return;
  }
  if ((regSelected as Node) === (getRegEl() as Node)) {
    tip(i18n.t("messages.regimentEditor.regimentCannotAttackItself"), false, "error");
    return;
  }
  if (oldState === newState) {
    tip(i18n.t("messages.regimentEditor.cannotAttackFraternalRegiment"), false, "error");
    return;
  }

  const attacker = getRegiment() as BattleRegiment;
  const defender = worldContext.pack.states[+regSelected.dataset.state!].military?.find(
    (r: MilitaryRegiment) => r.i === +regSelected.dataset.id!
  ) as BattleRegiment | undefined;
  if (!attacker.a || !defender?.a) {
    tip(i18n.t("messages.regimentEditor.regimentHasNoTroops"), false, "error");
    return;
  }

  attacker.px = attacker.x;
  attacker.py = attacker.y;
  defender.px = defender.x;
  defender.py = defender.y;

  moveRegiment(worldContext, viewContext, appServices, attacker, defender.x, defender.y - 8);

  // Advance Time is async (requestAnimationFrame-driven) and can run during this ~1s charge
  // animation. Lock both regiments so background simulation (Military.updateDynamic, detachment
  // merges) doesn't splice either of them out of state.military before Battle is instantiated —
  // see battleLock.ts.
  lockRegimentForBattle(attacker);
  lockRegimentForBattle(defender);
  const releaseBattleLock = () => {
    unlockRegimentForBattle(attacker);
    unlockRegimentForBattle(defender);
  };

  const attack = transition().delay(300).duration(700).ease(easeSinInOut);

  view.svg
    .append("text")
    .attr("text-rendering", "optimizeSpeed")
    .attr("x", view.svgWidth / 2)
    .attr("y", view.svgHeight / 2)
    .text("⚔️")
    .attr("font-size", 0)
    .attr("opacity", 1)
    .style("dominant-baseline", "central")
    .style("text-anchor", "middle")
    .transition(attack)
    .attr("font-size", 1000)
    .attr("opacity", 0.2)
    .on("interrupt", releaseBattleLock)
    .on("end", () => {
      try {
        new Battle(attacker, defender);
      } finally {
        releaseBattleLock();
      }
    })
    .remove();

  clearMainTip();
  closeDialog("regimentEditor");
}

function attachRegimentOnClick(this: SVGElement, event: MouseEvent): void {
  const target = event.target as SVGElement;
  const regSelected = target.parentElement!;
  const army = regSelected.parentElement!;
  const oldState = getRegimentEditorState().stateId!;
  const newState = +regSelected.dataset.state!;

  if (army.parentElement!.id !== "armies") {
    tip(i18n.t("messages.regimentEditor.clickRegiment"), false, "error");
    return;
  }
  if ((regSelected as Node) === (getRegEl() as Node)) {
    tip(i18n.t("messages.regimentEditor.cannotAttachRegimentItself"), false, "error");
    return;
  }

  const reg = getRegiment()!;
  const sel = (worldContext.pack.states[newState].military as MilitaryRegiment[]).find(
    r => r.i === +regSelected.dataset.id!
  )!;

  for (const unit of worldContext.options.military ?? []) {
    const u = unit.name;
    if (reg.u[u]) {
      if (sel.u[u]) sel.u[u] += reg.u[u];
      else sel.u[u] = reg.u[u];
    }
  }
  sel.a = sum(Object.values(sel.u) as number[]);
  (regSelected.querySelector("text") as SVGTextElement).textContent = String(GenerationPipeline.Military.getTotal(sel));

  const military = worldContext.pack.states[oldState].military ?? [];
  military.splice(military.indexOf(reg), 1);
  const index = worldContext.notes.findIndex((n: WorldNote) => n.id === getRegEl().id);
  if (index !== -1) worldContext.notes.splice(index, 1);
  getRegEl().remove();

  document.dispatchEvent(new CustomEvent("fmg:refresh-military"));
  closeDialog("regimentEditor");
  editRegiment(`#${regSelected.id}`);
}

export function initRegimentEditor(wc: WorldContext, _vc: Readonly<ViewContext>, as: AppServices) {
  worldContext = wc;
  appServices = as;
}
