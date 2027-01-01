import type { Author } from "@/buildings/authors";
import { FORT_FACILITY_MANIFEST, type FortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";
import { SHOW_CASTLES } from "@/buildings/fortresses/showCastles";
import { loadFortFacilityPart } from "@/city3d/three/fortFacilityAssets";
import { type BlenderPartStudy, showBlenderPart } from "./blenderPart";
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
    button.addEventListener("click", () => void showBlenderPart(viewer, study(info), button));
    viewer.authors.register(id, { author: FORT_PARTS_AUTHOR, primary: true, show: () => button.click() });
  }
}

const study = (info: FortFacilityPart): BlenderPartStudy => {
  const show = showCastle(info);
  return {
    info,
    load: () => loadFortFacilityPart(info.id),
    author: FORT_PARTS_AUTHOR,
    source: "assets-src/fort-facilities",
    facts: [
      ...(show ? [["Built", show.built] as const] : []),
      [
        "Scope",
        show
          ? "A whole castle as one part, its walls carried down for the slope it stands on. Laid out from survey footprints, plans and photographs; ornament and window counts are interpretive."
          : info.size
            ? "One building of a fort's or a castle's ward at its planned size, its masonry carried two metres below the ground. Proportions are interpretive."
            : "A piece the City Editor stacks or repeats: towers and gatehouses are built from a foot, storeys and a head to any height. Proportions are interpretive."
      ]
    ]
  };
};
