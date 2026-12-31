import * as THREE from "three";
import type { Author } from "@/buildings/authors";
import { FORT_FACILITY_MANIFEST, type FortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";
import { SHOW_CASTLES } from "@/buildings/fortresses/showCastles";
import { meshProjection } from "@/buildings/meshProjection";
import { type LoadedFortFacilityPart, loadFortFacilityPart } from "@/city3d/three/fortFacilityAssets";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { fact } from "../page/facts";
import { optionMenu, paragraph } from "../page/optionFields";
import { modelBounds, sizeText } from "./modelBounds";
import type { Viewer } from "./studyView";

/** The AI model that made the fort's parts (2026-12-31). */
const FORT_PARTS_AUTHOR: Author = "Claude Opus 5.6";
const FAMILY_LABELS: Readonly<Record<string, string>> = {
  fort: "Fort",
  castle: "Castle",
  shiro: "Japanese castle",
  show: "Show castle"
};
const showCastle = (info: FortFacilityPart) => SHOW_CASTLES.find(castle => `show.${castle.id}` === info.id);
const LOD_LABELS = ["LOD0 · near", "LOD1 · standard distance", "LOD2 · far"];

/** The fort's parts built in Blender (docs/plan/ce-meshless-fort-interior-facilities.md §7), each alone. */
export function addFortParts(viewer: Viewer): void {
  const category = viewer.catalogue.category("Fort and castle parts (Blender)");
  for (const info of FORT_FACILITY_MANIFEST.parts) {
    const id = `fort-part-${info.id}`,
      [family, ...rest] = info.id.split(/[.-]/),
      button = viewer.catalogue.button(
        category,
        id,
        `${FAMILY_LABELS[family] ?? family} · ${showCastle(info)?.name ?? rest.join(" ")}`
      );
    button.addEventListener("click", () => void showPart(viewer, info, button));
    viewer.authors.register(id, { author: FORT_PARTS_AUTHOR, primary: true, show: () => button.click() });
  }
}

async function showPart(viewer: Viewer, info: FortFacilityPart, button: HTMLButtonElement, lod = 0): Promise<void> {
  const { stage, view } = viewer,
    study = view.begin({ button, titles: ["Side elevation", "Top view"] });
  let part: LoadedFortFacilityPart;
  try {
    part = await loadFortFacilityPart(info.id);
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
        change: value => void showPart(viewer, info, button, Number(value))
      })
    )
  );
  const model = partModel(part, lod);
  view.show(model, true);
  const { center, size } = modelBounds(model.group, true);
  stage.aimAround(center, Math.max(size.x, size.y, size.z, 1), [0.85, 0.62, 1.25]);
  view.plans(meshProjection(model, "side"), meshProjection(model, "top"));
  view.appendFacts(
    fact("Model", info.id),
    fact("Created by", FORT_PARTS_AUTHOR),
    fact("Built with", `Blender ${info.blender} script (assets-src/fort-facilities), seed ${info.seed}`),
    fact("LOD triangles", info.lods.map(l => `${l.name} ${l.triangles.toLocaleString("en")}`).join(" · ")),
    fact("Mesh dimensions", sizeText(size)),
    fact("Materials", [...part.materials.keys()].join(" · ")),
    fact("File", `${info.file} · ${(info.bytes / 1024).toFixed(0)} KiB (meshopt)`),
    ...(showCastle(info) ? [fact("Built", showCastle(info)!.built)] : []),
    fact(
      "Scope",
      showCastle(info)
        ? "A whole castle as one part, its walls carried down for the slope it stands on. Laid out from survey footprints, plans and photographs; ornament and window counts are interpretive."
        : info.size
          ? "One building of a fort's or a castle's ward at its planned size, its masonry carried two metres below the ground. Proportions are interpretive."
          : "A piece the City Editor stacks or repeats: towers and gatehouses are built from a foot, storeys and a head to any height. Proportions are interpretive."
    )
  );
}

function partModel(part: LoadedFortFacilityPart, lod: number): CityStructureMeshes {
  const group = new THREE.Group(),
    pickables = [...part.lods[lod]].map(([id, geometry]) => new THREE.Mesh(geometry, part.materials.get(id)!));
  group.add(...pickables);
  // The geometries and materials belong to the page-wide caches.
  return { group, pickables, dispose: () => group.clear() };
}
