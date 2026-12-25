import {
  CONTAINER_KINDS,
  CONTAINER_STATES,
  createMedievalContainer,
  MEDIEVAL_CONTAINER_NOTE,
  MEDIEVAL_CONTAINERS
} from "@/buildings/props/medievalContainers";
import { label } from "../page/facts";
import { containerWikipedia } from "../wikipedia";
import { baseText, modelBounds, sizeText } from "./modelBounds";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

/** Every container in each of its states. */
export function addStorageProps(viewer: Viewer): void {
  const props = viewer.catalogue.category("Storage props");
  for (const kind of CONTAINER_KINDS)
    for (const state of CONTAINER_STATES) {
      const spec = MEDIEVAL_CONTAINERS[kind];
      const stateLabel = state === "closed" && kind === "sack" ? "Tied" : label(state);
      const longest = Math.max(spec.width, spec.depth, spec.height);
      addModelStudy(viewer, props, {
        id: `container-${kind}-${state}`,
        button: `${spec.name} · ${stateLabel}`,
        titles: ["Container front elevation", "Container top view"],
        info: { name: spec.name, note: MEDIEVAL_CONTAINER_NOTE },
        create: () => createMedievalContainer(kind, state),
        size: [spec.width, spec.depth, spec.height],
        camera: [longest * 1.65, longest * 1.6, longest * 1.9],
        target: [0, spec.height * 0.43, 0],
        facts: model => {
          const { bounds, size } = modelBounds(model.group);
          return [
            ["State", stateLabel],
            ["Mesh dimensions", sizeText(size, 3)],
            ["Ground contact", baseText(bounds.min.y)]
          ];
        },
        wikipedia: containerWikipedia[kind]
      });
    }
}
