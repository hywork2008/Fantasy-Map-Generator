import type { Color } from "@deck.gl/core";
import { forceCollide, forceSimulation } from "d3";
import type { AppServices } from "@/context/appServices";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope } from "@/renderers/core/focusScope";
import { getCachedEmblemIconUrl } from "@/renderers/webgl/emblemIconCache";
import type { Burg, Province, State } from "@/types/models";
import { colorToRgba } from "./color";

export type DeckEmblemType = "burg" | "province" | "state";

export interface DeckEmblemIcon {
  id: string;
  kind: "emblem";
  type: DeckEmblemType;
  cellId: number | null;
  x: number;
  y: number;
  position: [number, number];
  size: number;
  color: Color;
  /** Rendered coa artwork as a data URI, or null while it's still being generated (see emblemIconCache.ts). */
  iconUrl: string | null;
}

export function buildEmblemIcons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  sizes: Record<DeckEmblemType, number>,
  opacity: number,
  appServices: Readonly<AppServices>
): DeckEmblemIcon[] {
  const { pack, graphHeight, graphWidth } = worldContext;
  const states = pack.states.filter(
    state =>
      state.i && !state.removed && state.coa && state.coa.size !== 0 && (!focusScope || state.i === focusScope.stateId)
  );
  const provinces = (pack.provinces as Province[]).filter(
    province =>
      province.i &&
      !province.removed &&
      province.coa &&
      province.coa.size !== 0 &&
      isCellInScope(focusScope, province.center)
  );
  const burgs = pack.burgs.filter(
    burg => burg.i && !burg.removed && burg.coa && burg.coa.size !== 0 && isCellInScope(focusScope, burg.cell)
  );

  const baseSizes = {
    state: getStateEmblemsSize(graphWidth, graphHeight, states, sizes.state),
    province: getProvinceEmblemsSize(graphWidth, graphHeight, provinces, sizes.province),
    burg: getBurgEmblemsSize(graphWidth, graphHeight, burgs, sizes.burg)
  };

  const nodes = [
    ...burgs.map(burg => buildBurgEmblem(worldContext, burg, baseSizes.burg, opacity, appServices)),
    ...provinces.map(province => buildProvinceEmblem(worldContext, province, baseSizes.province, opacity, appServices)),
    ...states.map(state => buildStateEmblem(worldContext, state, baseSizes.state, opacity, appServices))
  ];

  const simulation = forceSimulation(nodes)
    .alphaMin(0.6)
    .alphaDecay(0.2)
    .velocityDecay(0.6)
    .force(
      "collision",
      forceCollide<DeckEmblemIcon>().radius(emblem => emblem.size / 2)
    )
    .stop();
  const ticks = Math.ceil(Math.log(simulation.alphaMin()) / Math.log(1 - simulation.alphaDecay()));
  for (let index = 0; index < ticks; index++) simulation.tick();

  return nodes.map(node => ({ ...node, position: [node.x, node.y] }));
}

function buildBurgEmblem(
  worldContext: Readonly<WorldContext>,
  burg: Burg,
  baseSize: number,
  opacity: number,
  _appServices: Readonly<AppServices>
): DeckEmblemIcon {
  const size = Math.max(1, baseSize * (burg.coa?.size || 1));
  const state = burg.state ? worldContext.pack.states[burg.state] : null;
  // Burgs keep the flat placeholder shield rather than rasterized coa art: a map can have
  // hundreds to thousands of burgs (vs. tens/low hundreds of states+provinces), and deck.gl's
  // IconLayer auto-packing lays every distinct icon into one shared atlas texture whose height
  // grows with icon count — rasterizing coa art for every burg risks exceeding GPU texture size
  // limits on large maps. States/provinces are few enough that this isn't a concern for them.
  return {
    id: `burg-${burg.i}`,
    kind: "emblem",
    type: "burg",
    cellId: burg.cell,
    x: burg.coa?.x || burg.x,
    y: burg.coa?.y || burg.y,
    position: [burg.coa?.x || burg.x, burg.coa?.y || burg.y],
    size,
    color: colorToRgba(state?.color, "#ffffff", opacity),
    iconUrl: null
  };
}

function buildProvinceEmblem(
  worldContext: Readonly<WorldContext>,
  province: Province,
  baseSize: number,
  opacity: number,
  appServices: Readonly<AppServices>
): DeckEmblemIcon {
  const [x, y] = province.pole || worldContext.pack.cells.p[province.center];
  const size = Math.max(1, baseSize * (province.coa?.size || 1));
  const id = `province-${province.i}`;
  const iconUrl = getCachedEmblemIconUrl(id, province.coa, appServices);
  return {
    id,
    kind: "emblem",
    type: "province",
    cellId: province.center,
    x: province.coa?.x || x,
    y: province.coa?.y || y,
    position: [province.coa?.x || x, province.coa?.y || y],
    size,
    color: iconUrl ? colorToRgba("#ffffff", "#ffffff", opacity) : colorToRgba(province.color, "#ffffff", opacity),
    iconUrl
  };
}

function buildStateEmblem(
  worldContext: Readonly<WorldContext>,
  state: State,
  baseSize: number,
  opacity: number,
  appServices: Readonly<AppServices>
): DeckEmblemIcon {
  const [x, y] = state.pole || worldContext.pack.cells.p[state.center];
  const size = Math.max(1, baseSize * (state.coa?.size || 1));
  const id = `state-${state.i}`;
  const iconUrl = getCachedEmblemIconUrl(id, state.coa, appServices);
  return {
    id,
    kind: "emblem",
    type: "state",
    cellId: state.center,
    x: state.coa?.x || x,
    y: state.coa?.y || y,
    position: [state.coa?.x || x, state.coa?.y || y],
    size,
    color: iconUrl ? colorToRgba("#ffffff", "#ffffff", opacity) : colorToRgba(state.color, "#ffffff", opacity),
    iconUrl
  };
}

function getStateEmblemsSize(graphWidth: number, graphHeight: number, states: State[], sizeMod: number): number {
  const startSize = clamp((graphHeight + graphWidth) / 40, 10, 100);
  const statesMod = 1 + states.length / 100 - (15 - states.length) / 200;
  return Math.round((startSize / statesMod) * sizeMod);
}

function getProvinceEmblemsSize(
  graphWidth: number,
  graphHeight: number,
  provinces: Province[],
  sizeMod: number
): number {
  const startSize = clamp((graphHeight + graphWidth) / 100, 5, 70);
  const provincesMod = 1 + provinces.length / 1000 - (115 - provinces.length) / 1000;
  return Math.round((startSize / provincesMod) * sizeMod);
}

function getBurgEmblemsSize(graphWidth: number, graphHeight: number, burgs: Burg[], sizeMod: number): number {
  const startSize = clamp((graphHeight + graphWidth) / 185, 2, 50);
  const burgsMod = 1 + burgs.length / 1000 - (450 - burgs.length) / 1000;
  return Math.round((startSize / burgsMod) * sizeMod);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
