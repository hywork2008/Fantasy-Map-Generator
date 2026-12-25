import { CASTLE_KIT_AUTHOR, createCastleAssembly, createCastlePart } from "@/buildings/fortresses/castleKit";
import { CASTLE_KIT_PARTS, CASTLE_KIT_SAMPLES } from "@/buildings/fortresses/castleKitSamples";
import { meshProjection } from "@/buildings/meshProjection";
import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/generators/castlePatterns";
import { castleAssemblyInput } from "@/city-editor/generators/vector/generation/castleAssembly";
import { fitVectorCastlePlan } from "@/city-editor/generators/vector/generation/castleCourt";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { fact } from "../page/facts";
import { modelBounds, sizeText } from "./modelBounds";
import type { Viewer } from "./studyView";

/** The castle kit (docs/plan/ce-meshless-castle-overhaul.md §7.1): each part alone, then whole castles. */
export function addCastleKit(viewer: Viewer): void {
  const kit = viewer.catalogue.category("Castle kit");
  for (const [id, name, note, part] of CASTLE_KIT_PARTS)
    addEntry(viewer, kit, id, name, note, () => createCastlePart(part));
  for (const sample of CASTLE_KIT_SAMPLES)
    addEntry(viewer, kit, sample.id, sample.name, sample.note, () => createSampleCastle(sample));
}

function addEntry(
  { authors, catalogue, stage, view }: Viewer,
  kit: HTMLElement,
  kitId: string,
  name: string,
  note: string,
  build: () => CityStructureMeshes
): void {
  const id = `castle-kit-${kitId}`;
  const button = catalogue.button(kit, id, name);
  button.addEventListener("click", () => {
    view.begin({ button, titles: ["Side elevation", "Top view"] });
    const model = build();
    view.show(model, true);
    const { center, size } = modelBounds(model.group, true);
    stage.aimAround(center, Math.max(size.x, size.y, size.z), [0.9, 0.8, 1.2]);
    view.plans(meshProjection(model, "side"), meshProjection(model, "top"));
    view.appendFacts(
      fact("Model", name),
      fact("Mesh dimensions", sizeText(size, 1)),
      fact("Construction", note, "Castle"),
      fact(
        "Scope",
        "Parametric parts sized by their arguments; meeting parts overlap rather than being cut to fit. Whole castles are laid out by the meshless City Editor's castle planner on a square curtain."
      )
    );
  });
  authors.register(id, { author: CASTLE_KIT_AUTHOR, primary: true, show: () => button.click() });
}

/** A castle laid out by the City Editor's planner on a square curtain with the gate in its front. */
function createSampleCastle(sample: (typeof CASTLE_KIT_SAMPLES)[number]): CityStructureMeshes {
  const half = sample.side / 2;
  const ring: [number, number][] = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half]
    ],
    gate: [number, number] = [0, -half],
    styled = buildFortressPlanOnRing(ring, gate, CASTLE_STYLE_PROFILES[sample.style]),
    plan = fitVectorCastlePlan(styled, ring, gate, {
      wallWidthMeters: styled.wallWidthMeters ?? 4.2,
      artillery: sample.artillery
    });
  return createCastleAssembly(
    castleAssemblyInput(plan, ring, gate, {
      id: sample.id,
      toGround: ([x, y]) => [x, -y],
      ...(sample.style === "motte-bailey" ? { motteHeightMeters: 7 } : {})
    })
  );
}
