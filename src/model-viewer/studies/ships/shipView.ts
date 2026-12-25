import { meshProjection } from "@/buildings/meshProjection";
import type { ModelPartFactory } from "@/buildings/modelPartTypes";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { optionMenu } from "../../page/optionFields";
import type { Point } from "../../stage/viewerStage";
import type { Viewer } from "../studyView";

type Entries<T extends string> = readonly (readonly [value: T, text: string])[];

export const SHIP_TITLES = ["Ship elevation", "Deck plan"] as const;
export const SAIL_STATES = [
  ["set", "Set"],
  ["furled", "Furled · moored"]
] as const;
export const GUNPORT_STATES = [
  ["open", "Open"],
  ["closed", "Closed"]
] as const;
export const OAR_STATES = [
  ["out", "Out"],
  ["stowed", "Stowed"]
] as const;

/** A menu for one part of a ship's state, such as its sails. */
export function stateMenu<T extends string>(
  name: string,
  entries: Entries<T>,
  value: T,
  change: (value: T) => void
): HTMLLabelElement {
  return optionMenu({ caption: name, ariaLabel: name, entries, value, change: chosen => change(chosen as T) });
}

/** A menu of the complete model and each of its components. */
export function partMenu(
  complete: string,
  parts: readonly ModelPartFactory[],
  value: string,
  change: (value: string) => void
): HTMLLabelElement {
  const components = parts.map(part => [part.id, `${part.role} · ${part.quality}`] as const);
  return stateMenu("Assembly part", [["all", complete], ...components], value, change);
}

/** The selected component, or "all" when the edition on show has no such component. */
export function availablePart(parts: readonly ModelPartFactory[], selected: string): string {
  return parts.some(part => part.id === selected) ? selected : "all";
}

/** Puts a ship on show with its two projections; ships float, so the ground disc stays hidden. */
export function showShip(
  { stage, view }: Viewer,
  model: CityStructureMeshes,
  info: { length: number; beam: number; height: number },
  camera: Point,
  target: Point
): void {
  view.show(model, false);
  stage.frame([info.length, info.beam, info.height]);
  stage.aim(camera, target);
  view.plans(meshProjection(model, "side"), meshProjection(model, "top"));
}
