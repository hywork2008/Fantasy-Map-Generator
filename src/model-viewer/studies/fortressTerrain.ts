import { KRAK, type KrakPhase } from "@/buildings/fortresses/krak";
import { levelPlanSvg } from "@/buildings/planSvg";
import { createStructureMassing } from "@/city3d/three/structureMeshes";
import { fact } from "../page/facts";
import { commandButton } from "../page/optionFields";
import type { Viewer } from "./studyView";

/** Studies on City Editor terrain. Their generators load on demand, so an answer may arrive after another choice. */
export function addTerrainStudies(viewer: Viewer, fortresses: HTMLElement): void {
  const add = (id: string, text: string, show: (viewer: Viewer, button: HTMLButtonElement) => Promise<void>) => {
    const button = viewer.catalogue.button(fortresses, id, text);
    button.addEventListener("click", () => {
      void show(viewer, button).catch(error =>
        viewer.view.warn(error instanceof Error ? error.message : String(error))
      );
    });
    return button;
  };
  for (const phase of ["hospitalier-1270", "mamluk-1302"] as const) {
    const text = `${KRAK.name} · ${phase === "hospitalier-1270" ? "c. 1270" : "Mamluk alterations"}`;
    add(`krak-${phase}`, text, (host, button) => showKrak(host, button, phase)).dataset.phase = phase;
  }
  add("cliff-fortress", "Cliff fortress · crag study", showCliffStudy).dataset.study = "cliff";
  add("terraced-river", "Terraced river · escarpment study", showTerraceStudy).dataset.study = "terrace";
}

function cityDownload(text: string, fileName: string, city: unknown): HTMLButtonElement {
  return commandButton(text, () => {
    const blob = new Blob([JSON.stringify(city, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

async function showKrak({ stage, view }: Viewer, button: HTMLButtonElement, phase: KrakPhase): Promise<void> {
  const study = view.begin({ button, titles: ["Fortress plan", "Inner ward plan"] });
  const [{ createFortressStudy }, { cityTerrain }, { modularFortressStructures }, { createTownWater }] =
    await Promise.all([
      import("@/city-editor/generators/fortressStudy"),
      import("@/city-editor/generators/terrainElevation"),
      import("@/city-editor/renderers/modularFortress"),
      import("@/city3d/three/waterMeshes")
    ]);
  if (!view.isCurrent(study)) return;
  const city = createFortressStudy(phase);
  const terrain = cityTerrain(city);
  const parts = modularFortressStructures(city, city.castles![0], terrain)!;
  view.show(createStructureMassing(parts), false);
  view.displayed.showWater(createTownWater(city, terrain));
  const top = Math.max(...parts.map(part => part.baseElevationMeters + part.heightMeters));
  stage.frame([160, 190, top]);
  stage.aim([200, top + 110, 220], [0, terrain.heightAt([0, 0]) + 8, 0]);
  const outline = (points: [number, number][]) =>
    `${points.map(([x, y], i) => `${i ? "L" : "M"}${x},${-y}`).join(" ")} Z`;
  const paths = [...parts]
    .sort((a, b) => a.baseElevationMeters + a.heightMeters - b.baseElevationMeters - b.heightMeters)
    .map(
      part =>
        `<path d="${[outline(part.footprint!), ...(part.holes ?? []).map(outline)].join(" ")}" fill-rule="evenodd" fill="${part.color ? "#456d7f" : part.id.includes("talus") ? "#aaa28e" : "#c1b8a2"}" stroke="#4a463c" stroke-width="0.6"/>`
    );
  view.plans(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-110 -115 220 230">${paths.join("")}</svg>`,
    levelPlanSvg(KRAK.inner, KRAK.inner.levels[0].id)
  );
  view.appendFacts(
    fact("Model", `${KRAK.name} — modular hill study`),
    fact("Phase", phase === "hospitalier-1270" ? "Hospitaller, c. 1270" : "Mamluk alterations, c. 1302"),
    fact("Parts", String(parts.length)),
    fact("Note", KRAK.note, "Krak des Chevaliers"),
    fact("Source", KRAK.source),
    fact("Inner ward", KRAK.inner.provenance.dimensionSource)
  );
  view.appendFacts(cityDownload("Download editable CE hill study", `krak-${phase}.city.json`, city));
}

/** The terrain field studies and what is needed to draw them. */
async function loadTerrainField() {
  const [studies, { cityTerrain }, { createTownWater }] = await Promise.all([
    import("@/city-editor/generators/terrainField/study"),
    import("@/city-editor/generators/terrainElevation"),
    import("@/city3d/three/waterMeshes")
  ]);
  return { ...studies, cityTerrain, createTownWater };
}

async function showCliffStudy({ stage, view }: Viewer, button: HTMLButtonElement): Promise<void> {
  const study = view.begin({ button, titles: ["Cliff fortress", "Summit"] });
  const { createCliffFortressStudy, cityTerrain, createTownWater } = await loadTerrainField();
  if (!view.isCurrent(study)) return;
  const city = createCliffFortressStudy();
  const terrain = cityTerrain(city);
  view.displayed.showWater(createTownWater(city, terrain));
  const castle = city.castles?.[0];
  const platform = city.terrain?.features.find(feature => feature.kind === "platform");
  const top = platform?.levelMeters ?? terrain.datumMeters + terrain.heightAt([0, 0]);
  stage.frame([240, 240, Math.max(24, top)]);
  stage.aim([180, top + 80, 220], [0, top * 0.4, 0]);
  view.appendFacts(
    fact("Model", "Cliff fortress study"),
    fact("Template", city.terrain?.field?.template ?? "crag"),
    fact("Frame", `${city.frame.extentMeters} m`),
    fact("Summit sample", `${top.toFixed(1)} m`),
    fact("Castle", castle ? castle.id : "none"),
    fact("Ramp", city.terrain?.ramps?.length ? "planned" : "none")
  );
  view.appendFacts(cityDownload("Download editable CE cliff study", "cliff-fortress.city.json", city));
}

async function showTerraceStudy({ stage, view }: Viewer, button: HTMLButtonElement): Promise<void> {
  const study = view.begin({ button, titles: ["Terraced river", "Pads"] });
  const { createTerraceRiverStudy, cityTerrain, createTownWater } = await loadTerrainField();
  if (!view.isCurrent(study)) return;
  const city = createTerraceRiverStudy();
  const terrain = cityTerrain(city);
  view.displayed.showWater(createTownWater(city, terrain));
  const pads = (city.terrain?.features ?? []).flatMap(feature =>
    feature.kind === "platform" && feature.role === "pad" ? [feature.levelMeters.toFixed(0)] : []
  );
  const corridor = city.terrain?.features.find(feature => feature.kind === "riverCorridor");
  stage.frame([280, 220, 28]);
  stage.aim([160, 90, 200], [0, 8, 0]);
  view.appendFacts(
    fact("Model", "Terraced river study"),
    fact("Template", city.terrain?.field?.template ?? "escarpment"),
    fact("Frame", `${city.frame.extentMeters} m`),
    fact("Pads", pads.map(level => `${level} m`).join(", ")),
    fact("River", corridor?.bank.kind ?? "none")
  );
  view.appendFacts(cityDownload("Download editable CE terrace study", "terrace-river.city.json", city));
}
