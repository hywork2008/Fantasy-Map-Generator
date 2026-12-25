import { contentDigest } from "@/buildings/canonicalJson";
import { committedSvgHash, levelPlanSvg, planSvg } from "@/buildings/planSvg";
import { type BuildingRecord, TRIANGLE_BUDGET } from "@/buildings/record";
import { validateBuildingRecord } from "@/buildings/validate";
import { catalogueMassing } from "@/city3d/core/catalogueMassing";
import { structureSurfaces } from "@/city3d/core/structureGeometry";
import { createStructureMassing } from "@/city3d/three/structureMeshes";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { fact, label } from "../page/facts";
import { commandButton } from "../page/optionFields";
import { mountPlan } from "../page/planPane";
import { catalogueWikipedia } from "../wikipedia";
import { registerBasilicaTemple } from "./basilicaTemple";
import type { Viewer } from "./studyView";

const PERIOD: Partial<Record<HistoricalPeriod, string>> = {
  earlyMedieval: "Early medieval",
  highMedieval: "High medieval",
  lateMedieval: "Late medieval"
};

interface Entry {
  record: BuildingRecord;
  plan: string | null;
}

const recordModules = import.meta.glob("../../buildings/catalogue/*.json", {
  eager: true,
  import: "default"
}) as Record<string, BuildingRecord>;
const planModules = import.meta.glob("../../buildings/plans/*.svg", {
  eager: true,
  query: "?raw",
  import: "default"
}) as Record<string, string>;

function loadEntries(): Entry[] {
  return Object.values(recordModules)
    .map(record => {
      const plan = Object.entries(planModules).find(([file]) => file.endsWith(`/${record.id}.svg`))?.[1] ?? null;
      return { record, plan };
    })
    .sort((a, b) => a.record.name.localeCompare(b.record.name));
}

function triangleCount(record: BuildingRecord): number {
  return catalogueMassing(record).reduce((sum, structure) => {
    const surfaces = structureSurfaces(structure);
    if (!surfaces) return sum;
    return sum + (surfaces.walls.positions.length + surfaces.roofs.positions.length) / 9;
  }, 0);
}

function hashesAgree(record: BuildingRecord, plan: string | null): boolean {
  const digest = contentDigest(record);
  return record.contentHash === digest && committedSvgHash(plan ?? "") === digest;
}

/** Adds the recorded buildings and opens the first one, as the page does before any choice. */
export function addBuildingCatalogue(viewer: Viewer): void {
  const { authors, catalogue } = viewer;
  // The first building opens without a click, so its other author must be known by then.
  registerBasilicaTemple(viewer);
  const category = catalogue.category("Building catalogue", true);
  const entries = loadEntries();
  authors.select(entries[0]?.record.id ?? "", entries[0]?.record.name ?? "");
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.textContent = "No buildings are in the catalogue.";
    category.append(empty);
    return;
  }
  const buttons = entries.map(entry => {
    const { record } = entry;
    const button = catalogue.button(category, record.id, "");
    const name = document.createElement("span");
    name.className = "bv-name";
    name.textContent = record.name;
    const meta = document.createElement("span");
    meta.className = "bv-meta";
    meta.textContent = `${PERIOD[record.period] ?? record.period} · ${label(record.planFamily ?? "unspecified")} · ${record.occupancyMeters.width} × ${record.occupancyMeters.depth} m`;
    button.append(name, meta);
    button.addEventListener("click", () => showBuilding(viewer, entry, button));
    return button;
  });
  showBuilding(viewer, entries[0], buttons[0]);
}

function showBuilding(viewer: Viewer, entry: Entry, button: HTMLButtonElement): void {
  const { stage, view } = viewer;
  view.begin({ button, titles: ["Roof plan", "Floor plan"] });
  const checked = validateBuildingRecord(entry.record);
  if (!checked.ok) {
    view.warn(checked.errors.join(" "));
    view.appendFacts(fact("Record", entry.record.name || entry.record.id));
    return;
  }
  const record = checked.record;
  mountPlan(viewer.layout.roofHost, entry.plan ?? planSvg(record));
  const triangles = triangleCount(record);
  if (entry.plan !== null && hashesAgree(record, entry.plan)) {
    const structures = catalogueMassing(record);
    view.show(createStructureMassing(structures), true);
    const top = structures.reduce(
      (highest, structure) => Math.max(highest, structure.baseElevationMeters + structure.heightMeters),
      0
    );
    stage.frame([record.occupancyMeters.width, record.occupancyMeters.depth, top]);
  } else view.warn("The record and the SVG do not match.");
  addLevelButtons(viewer, record);
  const provenance = record.provenance;
  view.appendFacts(
    fact("Period", PERIOD[record.period] ?? record.period),
    fact("Plan", label(record.planFamily ?? "unspecified")),
    fact("Occupancy", `${record.occupancyMeters.width} × ${record.occupancyMeters.depth} m`),
    fact("Revision", String(record.revision)),
    fact("Hash", record.contentHash.slice(0, 12)),
    fact("Triangles", String(triangles)),
    fact("Construction", provenance.constructionPeriod),
    fact("Phase", provenance.depictedPhase),
    fact("Source", provenance.dimensionSource),
    fact("Omitted", provenance.omitted.join(", ")),
    fact("Note", provenance.note, catalogueWikipedia[record.id])
  );
  for (const level of record.levels)
    view.appendFacts(fact(level.name, `${level.elevationMeters} m, floor to floor ${level.floorToFloorMeters} m`));
  if (triangles > TRIANGLE_BUDGET) {
    const warn = document.createElement("p");
    warn.className = "bv-warn";
    warn.textContent = `This record uses ${triangles} triangles, above the ${TRIANGLE_BUDGET} budget.`;
    view.appendFacts(warn);
  }
}

/** One button per level, and the plan of the first level. */
function addLevelButtons({ layout }: Viewer, record: BuildingRecord): void {
  const { floors, levelHost } = layout;
  const showLevel = (levelId: string) => {
    for (const button of floors.querySelectorAll("button"))
      button.setAttribute("aria-pressed", String(button.dataset.level === levelId));
    mountPlan(levelHost, levelPlanSvg(record, levelId));
  };
  for (const level of record.levels) {
    const button = commandButton(level.name, () => showLevel(level.id));
    button.dataset.level = level.id;
    floors.append(button);
  }
  showLevel(record.levels[0]?.id ?? "");
}
