import * as THREE from "three";
import type { Author } from "@/buildings/authors";
import type { FortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";
import { meshProjection } from "@/buildings/meshProjection";
import type { LoadedCastlePart } from "@/city3d/three/fortFacilityAssets";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { fact } from "../page/facts";
import { optionMenu, paragraph } from "../page/optionFields";
import { modelBounds, sizeText } from "./modelBounds";
import type { Viewer } from "./studyView";

const LOD_LABELS = ["LOD0 · near", "LOD1 · standard distance", "LOD2 · far"];

/** A part built by a Blender script (`part_export.py`), as the viewer shows it. */
export interface BlenderPartStudy {
  info: FortFacilityPart;
  load(): Promise<LoadedCastlePart>;
  author: Author;
  /** The folder of the script that builds it. */
  source: string;
  facts: readonly (readonly [string, string])[];
}

/** Shows a part alone, at a level of detail. */
export async function showBlenderPart(
  viewer: Viewer,
  part: BlenderPartStudy,
  button: HTMLButtonElement,
  lod = 0
): Promise<void> {
  const { stage, view } = viewer,
    { info, author, source, facts } = part,
    study = view.begin({ button, titles: ["Side elevation", "Top view"] });
  let loaded: LoadedCastlePart;
  try {
    loaded = await part.load();
  } catch (error) {
    if (view.isCurrent(study)) view.appendFacts(fact("Load error", String(error)));
    return;
  }
  if (!view.isCurrent(study)) return;
  view.addOptions(
    paragraph(
      optionMenu({
        caption: "Level of detail: ",
        ariaLabel: "Level of detail",
        entries: info.lods.map(
          (entry, index) =>
            [String(index), `${LOD_LABELS[index]} · ${entry.triangles.toLocaleString("en")} triangles`] as const
        ),
        value: String(lod),
        change: value => void showBlenderPart(viewer, part, button, Number(value))
      })
    )
  );
  const model = partModel(loaded, lod);
  view.show(model, true);
  const { center, size } = modelBounds(model.group, true);
  stage.aimAround(center, Math.max(size.x, size.y, size.z, 1), [0.85, 0.62, 1.25]);
  view.plans(meshProjection(model, "side"), meshProjection(model, "top"));
  view.appendFacts(
    fact("Model", info.id),
    fact("Created by", author),
    fact("Built with", `Blender ${info.blender} script (${source}), seed ${info.seed}`),
    fact("LOD triangles", info.lods.map(l => `${l.name} ${l.triangles.toLocaleString("en")}`).join(" · ")),
    fact("Mesh dimensions", sizeText(size)),
    fact("Materials", [...loaded.materials.keys()].join(" · ")),
    fact("File", `${info.file} · ${(info.bytes / 1024).toFixed(0)} KiB (meshopt)`),
    ...facts.map(([label, text]) => fact(label, text))
  );
}

function partModel(part: LoadedCastlePart, lod: number): CityStructureMeshes {
  const group = new THREE.Group(),
    pickables = [...part.lods[lod]].map(([id, geometry]) => new THREE.Mesh(geometry, part.materials.get(id)!));
  group.add(...pickables);
  // The geometries and materials belong to the page-wide caches.
  return { group, pickables, dispose: () => group.clear() };
}
