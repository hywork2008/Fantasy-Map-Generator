import type React from "react";
import { create } from "zustand";
import { MAP_LAYER_TOGGLES } from "@/renderers/layers";
import { patchPresentation } from "@/runtime/worldRuntime";

/**
 * Describes an SVG <g> element that an extension wants to create and manage.
 * The extension system reads these specs when `addLayers()` is called and
 * inserts elements at the specified position within #viewbox.
 */
export interface SvgLayerSpec {
  /** DOM element ID for the SVG <g> (e.g. "marketsLayerFill") */
  id: string;
  /** Insert this element before the element with this DOM ID */
  insertBefore?: string;
  /** Insert this element after the element with this DOM ID */
  insertAfter?: string;
  /** Initial CSS display value — omit for visible-by-default */
  display?: "none";
}

export interface LayerConfig {
  id: string;
  name: React.ReactNode;
  shortcut: string | null;
  tooltip: string;
  isSolid?: boolean;
  /** SVG <g> elements the extension system should create/re-acquire for this toggle. */
  svgLayers?: SvgLayerSpec[];
  /**
   * Plain-text key for alphabetical panel order.
   * Defaults to `id` with the `toggle` prefix stripped (e.g. toggleMilitary → "Military").
   * Use only when that default would sort under the wrong letter relative to the button label —
   * e.g. toggleBurgIcons → "BurgIcons" but the label is "Icons"; toggleCompass → "Compass" but
   * the label is "Wind Rose". Not for controlling SVG/WebGL paint order (that is DOM / deck order).
   */
  sortKey?: string;
}

/**
 * Panel label: underlines the first case-insensitive occurrence of a letter shortcut in the label.
 * Labels without that letter (Emblems/Y, Ice/J, Lakes/Q) and symbol shortcuts are not underlined.
 */
export function layerButtonName(label: string, shortcut: string | null): React.ReactNode {
  const at = shortcut && /^[a-z]$/i.test(shortcut) ? label.toLowerCase().indexOf(shortcut.toLowerCase()) : -1;
  if (at < 0) return <>{label}</>;
  const before = label.slice(0, at);
  const after = label.slice(at + 1);
  return (
    <>
      {before || null}
      <u>{label[at]}</u>
      {after || null}
    </>
  );
}

/** The host Layers panel buttons, built from the map layer list (docs/plan/layer-registry.md). */
export const DEFAULT_LAYERS: LayerConfig[] = MAP_LAYER_TOGGLES.map(({ toggle }) => ({
  id: toggle.id,
  name: layerButtonName(toggle.label, toggle.shortcut),
  shortcut: toggle.shortcut,
  tooltip: toggle.tooltip,
  ...(toggle.sortKey !== undefined && { sortKey: toggle.sortKey }),
  ...(toggle.isSolid !== undefined && { isSolid: toggle.isSolid })
}));

interface LayerState {
  // Ordered array of layer configurations
  layers: LayerConfig[];

  // Which layers are currently "on" (e.g., activeLayers["toggleTexture"] = true)
  activeLayers: Record<string, boolean>;

  // Available presets (e.g. presets["political"] = ["toggleBorders", ...])
  presets: Record<string, string[]>;
  // Human-readable labels for presets (e.g. presetLabels["political"] = "Political map")
  presetLabels: Record<string, string>;
  activePreset: string;
  presetDisabled: boolean;

  // Actions
  setPresetDisabled: (disabled: boolean) => void;
  setLayers: (layers: LayerConfig[]) => void;
  addLayers: (newLayers: LayerConfig[]) => void;
  removeLayers: (layerIds: string[]) => void;
  toggleLayer: (id: string, forceState?: boolean) => void;
  setPresets: (presets: Record<string, string[]>) => void;
  addPresetLabel: (id: string, label: string) => void;
  removePresetLabel: (id: string) => void;
  setActivePreset: (preset: string) => void;
  setAllActiveLayers: (activeLayers: Record<string, boolean>) => void;
  /** Runtime projection only: never mirror canonical PresentationData back into itself. */
  hydrateActiveLayers: (activeLayers: Record<string, boolean>) => void;
  /**
   * Runtime projection only: apply a saved paint order without writing it back.
   * Unknown ids (e.g. newly registered extension layers) keep their relative panel position at the end.
   */
  hydrateLayerOrder: (layerOrder: readonly string[]) => void;
}

const toSortKey = (l: LayerConfig) => l.sortKey ?? l.id.replace(/^toggle/, "");

const sortLayers = (layers: LayerConfig[]) => {
  return [...layers].sort((a, b) => toSortKey(a).localeCompare(toSortKey(b)));
};

/**
 * Zustand owns transient panel state, while the saved visibility values live in
 * PresentationData. Keep the legacy store in lockstep during the migration.
 */
function mirrorActiveLayers(activeLayers: Record<string, boolean>): void {
  patchPresentation({ activeLayers });
}

export const useLayerState = create<LayerState>((set, get) => ({
  layers: [],
  activeLayers: {},
  presets: {},
  presetLabels: {},
  activePreset: "custom",
  presetDisabled: false,

  setPresetDisabled: disabled => set({ presetDisabled: disabled }),
  setLayers: layers => set({ layers: sortLayers(layers) }),

  addLayers: newLayers => {
    set(state => {
      const existingIds = new Set(state.layers.map(l => l.id));
      const filtered = newLayers.filter(l => !existingIds.has(l.id));
      if (filtered.length === 0) return state;
      return { layers: sortLayers([...state.layers, ...filtered]) };
    });
  },

  removeLayers: layerIds => {
    set(state => {
      const idSet = new Set(layerIds);
      return { layers: state.layers.filter(l => !idSet.has(l.id)) };
    });
  },

  toggleLayer: (id, forceState) => {
    const { activeLayers } = get();
    const currentState = activeLayers[id] ?? false;
    const nextState = forceState !== undefined ? forceState : !currentState;
    set({ activeLayers: { ...activeLayers, [id]: nextState } });
    mirrorActiveLayers({ [id]: nextState });
  },

  setPresets: presets => set({ presets }),

  addPresetLabel: (id, label) => set(state => ({ presetLabels: { ...state.presetLabels, [id]: label } })),

  removePresetLabel: id =>
    set(state => {
      const newLabels = { ...state.presetLabels };
      delete newLabels[id];
      return { presetLabels: newLabels };
    }),

  setActivePreset: activePreset => set({ activePreset }),

  setAllActiveLayers: activeLayers => {
    // `PresentationData.activeLayers` is the canonical projection source. A
    // full replacement must explicitly turn off keys absent from the incoming
    // record; patching only its `true` entries leaves stale WebGL layers alive.
    const previousActiveLayers = get().activeLayers;
    const clearedPreviousLayers = Object.fromEntries(Object.keys(previousActiveLayers).map(id => [id, false]));
    set({ activeLayers });
    mirrorActiveLayers({ ...clearedPreviousLayers, ...activeLayers });
  },

  hydrateActiveLayers: activeLayers => set({ activeLayers }),

  hydrateLayerOrder: layerOrder => {
    if (!layerOrder.length) return;
    const current = get().layers;
    if (!current.length) return;

    const byId = new Map(current.map(layer => [layer.id, layer]));
    const ordered: typeof current = [];
    for (const id of layerOrder) {
      const layer = byId.get(id);
      if (!layer) continue;
      ordered.push(layer);
      byId.delete(id);
    }
    for (const layer of current) {
      if (byId.has(layer.id)) ordered.push(layer);
    }
    set({ layers: ordered });
    setTimeout(() => {
      document.dispatchEvent(new CustomEvent("fmg:sync-layers-order", { detail: ordered }));
    }, 0);
  }
}));
