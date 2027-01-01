import type { Author } from "@/buildings/authors";
import {
  JAPANESE_TOWN_KINDS,
  JAPANESE_TOWN_MANIFEST,
  type JapaneseTownKind
} from "@/buildings/japanese/japaneseTownManifest";
import { loadJapaneseTownPart } from "@/city3d/three/japaneseTownMeshes";
import { showBlenderPart } from "./blenderPart";
import type { Viewer } from "./studyView";

/** The AI model that made the buildings (2027-01-01). */
const JAPANESE_TOWN_AUTHOR: Author = "Claude Opus 5.6";

const label = (kind: JapaneseTownKind, id: string) => {
  const name = id.replace(/^jp\./, ""),
    own = name.startsWith(`${kind}.`) ? name.slice(kind.length + 1) : name === kind ? "" : name,
    title = kind.replaceAll("-", " ");
  return `${title[0].toUpperCase()}${title.slice(1)}${own ? ` · ${own}` : ""}`;
};

/** The buildings of a Japanese town built in Blender (docs/plan/ce-japanese-town-models.md), each alone. */
export function addJapaneseTownParts(viewer: Viewer): void {
  const category = viewer.catalogue.category("Japanese town and village (Blender)");
  for (const kind of JAPANESE_TOWN_KINDS)
    for (const info of JAPANESE_TOWN_MANIFEST.parts.filter(part => part.kind === kind)) {
      const id = `japanese-town-${info.id}`,
        button = viewer.catalogue.button(category, id, label(kind, info.id)),
        show = () =>
          void showBlenderPart(
            viewer,
            {
              info,
              load: () => loadJapaneseTownPart(info.id),
              author: JAPANESE_TOWN_AUTHOR,
              source: "assets-src/japanese-town",
              facts: [
                [
                  "Scope",
                  "A building or a precinct's piece of a Japanese town or village about 1500. The City Editor stretches it to the walls of its plot's house. Proportions are interpretive."
                ]
              ]
            },
            button
          );
      button.addEventListener("click", show);
      viewer.authors.register(id, { author: JAPANESE_TOWN_AUTHOR, primary: true, show: () => button.click() });
    }
}
