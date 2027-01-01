import { type FortressFailureReason, fortressFailureMessage } from "@/city-editor/generators/bastionedTown/validate";
import {
  COMPACT_BLOCK_SCALE,
  COMPACT_BLOCK_SCALE_MAX,
  COMPACT_BLOCK_SCALE_MIN,
  compactBlockScale,
  usesCompactBlockScale
} from "@/city-editor/generators/compactBlocks";
import { randomSeed } from "@/city-editor/generators/generation/settings";
import { vectorCompoundBreakdown } from "@/city-editor/generators/vector/compound/breakdown";
import { FORT_MAX_POPULATION } from "@/city-editor/generators/vector/generation/castleChoice";
import {
  vectorCityRequest,
  vectorPlotSettings,
  vectorTerrainRequest
} from "@/city-editor/generators/vector/generation/editorCity";
import {
  DEFAULT_VECTOR_FRAME_LIMIT,
  type VectorEditorGenerationInput
} from "@/city-editor/generators/vector/generation/editorInput";
import { japaneseTownMaxPopulation } from "@/city-editor/generators/vector/generation/gridTown";
import { standaloneCitadel, vectorGroupPlotFabric } from "@/city-editor/generators/vector/generation/handoffSettings";
import {
  siteDisk,
  syntheticVectorInput,
  vectorInputFromDescriptor
} from "@/city-editor/generators/vector/generation/input";
import {
  DEFAULT_VECTOR_GENERATION,
  type VectorGenerationResult
} from "@/city-editor/generators/vector/generation/pipeline";
import { meshlessSettingGaps } from "@/city-editor/generators/vector/generation/settingSupport";
import {
  fmgSettlementGroup,
  isJapaneseSettlement,
  isWallLess,
  resolveVectorSettlementGroup,
  SETTLEMENT_GROUPS,
  usesCompoundEngine,
  vectorSettlementGroupOf,
  vectorSettlementWallLess
} from "@/city-editor/generators/vector/generation/settlementGroup";
import { DEFAULT_VECTOR_URBAN, vectorUrbanMode } from "@/city-editor/generators/vector/generation/urban";
import { vectorWallShares } from "@/city-editor/generators/vector/generation/urbanCapacity";
import { villageMaxPopulation } from "@/city-editor/generators/vector/generation/villagePlan";
import { VECTOR_WALL_SHAPES, vectorWallChoice } from "@/city-editor/generators/vector/generation/wallShape";
import { assertVectorDocument, VECTOR_DOCUMENT_LIMITS } from "@/city-editor/generators/vector/validation/document";
import { vectorUrbanStages } from "@/city-editor/generators/vector/validation/urban";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { parseIncomingPayload } from "@/city-editor/services/io/incomingCity";
import {
  prepareVectorGenerationWorker,
  startVectorGeneration,
  type VectorGenerationTask,
  type VectorGenerationTimings
} from "@/city-editor/services/vectorGenerationWorkerClient";
import { drawVectorMap } from "@/city-editor/services/vectorMapDrawing";
import {
  isJapaneseTown,
  isVillageFabric,
  type JapaneseTownFabric,
  PLOT_FABRICS,
  PLOT_REGION_DEFAULTS,
  PLOT_REGIONS,
  type PlotFabric,
  type PlotRegion,
  plotRegionOf,
  type VillageFabric
} from "@/city-editor/types/contracts/burgage";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import {
  type ResolvedSettlementGroup,
  type SettlementGroup,
  TERRAIN_ARCHETYPE_SETTINGS,
  TERRAIN_RELIEF_CLASS_SETTINGS,
  type TerrainArchetypeSetting,
  type TerrainReliefClassSetting
} from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import type { TanneryBends, VectorStage } from "@/city-editor/types/vector/urban";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import {
  formatGenerationTimingReport,
  generationTimingReport,
  logGenerationTimingReport
} from "./generationTimingReport";

const text = (key: string) => editorText(`cityEditor.vector.generation.${key}` as EditorMessageKey);
/** The widest map multiplier the panel offers: a walled town's range (10 radii) is twice its own map (5 radii). */
const FRAME_SCALE_MAX = 8;
/** The widest generation range in site radii the generation input takes (`frameLimit`). */
const FRAME_LIMIT_MAX = 40;
/** Default population chosen when switching to `fort` from a larger urban population. */
const FORT_DEFAULT_POPULATION = 350;
/** Default population chosen when switching to a village pattern from a larger urban population. */
const VILLAGE_DEFAULT_POPULATION = 800;
/** A typed number held to its field's bounds, or the fallback when it is not a number. */
const clampNumber = (value: string, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return value.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
export function createVectorGenerationPanel(
  scope: EditorLifetime,
  parent: HTMLElement,
  map: HTMLElement,
  read: () => VectorCityDocument,
  commit: (doc: VectorCityDocument, label: string) => void,
  restore: () => void,
  linked?: BurgSiteDescriptor,
  onRender?: (doc: VectorCityDocument, stage: VectorStage) => void,
  start = startVectorGeneration,
  readEntryKey?: () => object,
  editorInput?: VectorEditorGenerationInput,
  /** Read-only current document for display; never mutated. Defaults to a copy. */
  peek: () => Readonly<VectorCityDocument> = read,
  /** Optional split containers so the host can place quick controls at the top and advanced controls in a tab. */
  containers?: { quick?: HTMLElement; advanced?: HTMLElement }
) {
  const details = document.createElement("details"),
    summary = document.createElement("summary"),
    body = document.createElement("div"),
    quickBox = document.createElement("div"),
    quickActions = document.createElement("div"),
    status = document.createElement("output");
  quickBox.className = "ce-vector-quick-gen ce-vector-panel-body";
  quickBox.dataset.vectorGenerationQuick = "";
  quickActions.className = "ce-vector-quick-actions";
  summary.textContent = text("title");
  details.append(summary, body);
  if (containers?.quick) containers.quick.append(quickBox);
  else parent.append(quickBox);
  if (containers?.advanced) {
    containers.advanced.append(body);
  } else {
    parent.append(details);
  }
  // The first generation's worker loads its code while the settings are chosen.
  if (start === startVectorGeneration) prepareVectorGenerationWorker();
  status.className = "ce-vector-generation-status";
  status.setAttribute("aria-live", "polite");
  body.style.cssText = "display:flex;flex-direction:column;gap:6px;margin:10px 0";
  const diagnosticList = document.createElement("ul");
  diagnosticList.className = "ce-vector-generation-diagnostics";
  const showDiagnostics = (doc: VectorCityDocument) => {
    diagnosticList.replaceChildren(
      ...(doc.generation?.diagnostics ?? []).map(d => {
        const li = document.createElement("li"),
          key = `cityEditor.vector.generation.diagnostics.${d.code}` as EditorMessageKey;
        li.textContent = `${editorText(key)} (${d.entityId})`;
        return li;
      })
    );
  };
  // Settings the city was requested with that meshless does not generate yet (feature parity P1).
  const gapBox = document.createElement("div"),
    gapTitle = document.createElement("p"),
    gapList = document.createElement("ul");
  gapBox.dataset.vectorSettingGaps = "";
  gapTitle.textContent = text("settingGaps.title");
  gapTitle.style.cssText = "margin:4px 0 0;font-weight:bold";
  gapList.className = "ce-vector-generation-setting-gaps";
  gapBox.append(gapTitle, gapList);
  const showSettingGaps = (doc: Readonly<VectorCityDocument>) => {
    const requested = doc.context.requestedSettings ?? editorInput?.settings,
      gaps = requested ? meshlessSettingGaps(requested as GenerationSettings) : [];
    gapBox.hidden = !gaps.length;
    gapList.replaceChildren(
      ...gaps.map(g => {
        const li = document.createElement("li");
        li.dataset.settingGap = g.id;
        li.textContent = editorText("cityEditor.vector.generation.settingGaps.item" as EditorMessageKey, {
          value0: g.id,
          value1: text(`settingGaps.states.${g.state}`),
          value2: g.stage
        });
        return li;
      })
    );
  };
  let pending: VectorGenerationResult | undefined,
    label = "";
  let job: ReturnType<typeof start> | undefined,
    epoch = 0;
  const stop = () => {
    const had = !!job || !!pending;
    epoch++;
    job?.cancel();
    job = undefined;
    if (had && scope.active) status.textContent = text("cancelled");
  };
  scope.own(stop);
  const field = (key: string, element: HTMLElement) => {
    const row = document.createElement("label");
    row.textContent = text(key);
    row.append(element);
    body.append(row);
    return element;
  };
  const number = (key: string, value: number) => {
    const input = document.createElement("input");
    input.type = "number";
    input.step = "any";
    input.value = String(value);
    input.dataset.generationField = key;
    field(key, input);
    return input;
  };
  const input = (key: string, value: string) => {
    const input = document.createElement("input");
    input.value = value;
    input.dataset.generationField = key;
    field(key, input);
    return input;
  };
  const button = (key: string, action: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text(key);
    b.dataset.generationAction = key;
    scope.listen(b, "click", () => {
      scope.invalidate("import");
      scope.invalidate("vector-generation-input");
      try {
        if (key !== "adopt") stop();
        action();
      } catch (error) {
        fail(error);
      }
    });
    body.append(b);
    return b;
  };
  const fail = (error: unknown) => {
    console.error("Meshless generation failed", error);
    pending = undefined;
    adopt.disabled = true;
    const message = error instanceof Error ? error.message : "invalid-input",
      fortress = message.match(/^fortress-[a-z-]+$/)?.[0] as FortressFailureReason | undefined,
      match =
        message.match(
          /urban-[a-z-]+|edited-urban|invalid-urban-settings|site-[a-z-]+|fixed-[a-z-]+|urban-generated|edited-generation|unbridged-road|bridge-[a-z-]+|generation-timeout|generation-worker|gate-access|region-[a-z-]+|route-budget|coastal-coverage-missing|invalid-generation-settings/
        )?.[0] ?? "invalid-input",
      key = `cityEditor.vector.generation.errors.${match}` as EditorMessageKey,
      translated = editorText(key);
    status.textContent = fortress
      ? fortressFailureMessage(fortress)
      : translated === key
        ? `${text("errors.invalid-input")} (${message.slice(0, 180)})`
        : translated;
    restore();
  };
  const seed = input("seed", editorInput?.seed ?? read().recipe.seed),
    radius = number("radius", 150),
    cx = number("centerX", 0),
    cy = number("centerY", 0),
    river = document.createElement("input");
  // A typed seed is reproduced once; otherwise every Generate city press draws a new one.
  let seedTyped = false;
  scope.listen(seed, "input", () => (seedTyped = true));
  river.type = "checkbox";
  river.checked = true;
  field("river", river);
  const width = number("roadWidth", 5),
    clearance = number("clearance", 0.5),
    branches = number("branches", 0),
    wall = document.createElement("select");
  wall.dataset.generationField = "wall";
  for (const value of ["none", "rectangle", "ellipse", ...VECTOR_WALL_SHAPES]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text(value);
    wall.append(option);
  }
  field("wall", wall);
  // A wall picked in the panel wins over the editor's wall settings until the next document change.
  let wallPicked = false;
  scope.listen(wall, "change", () => (wallPicked = true));
  const stage = document.createElement("select");
  stage.dataset.generationField = "stage";
  const updateStages = (doc: VectorCityDocument) => {
    const values: VectorStage[] = doc.urban
      ? vectorUrbanStages(doc.urban.settings.mode)
      : ["inputs", "skeleton", "regions"];
    stage.replaceChildren(
      ...values.map((value, i) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = `${i + 1}/${values.length} ${text(value)}`;
        return option;
      })
    );
    stage.value = doc.urban ? "housing" : "regions";
  };
  updateStages(read());
  field("stage", stage);
  const draw = (doc: VectorCityDocument) => {
    const svg = drawVectorMap(doc, stage.value as VectorStage);
    svg.style.cssText = "width:100%;height:100%;min-height:300px";
    svg.dataset.generationPreview = String(!!pending);
    map.replaceChildren(svg);
    onRender?.(doc, stage.value as VectorStage);
  };
  const preview = (doc: VectorCityDocument, key: string, stages: VectorGenerationResult["stages"] = []) => {
    assertVectorDocument(doc);
    pending = { document: doc, stages };
    label = text(key);
    updateStages(doc);
    stage.disabled = false;
    adopt.disabled = false;
    draw(doc);
    showDiagnostics(doc);
    status.textContent = text("candidate");
  };
  button("synthetic", () =>
    preview(syntheticVectorInput(seed.value, Number(radius.value), river.checked), "synthetic")
  );
  button("current", () => {
    const doc = read();
    delete doc.generation;
    doc.site = {
      kind: "synthetic",
      id: "manual-site",
      revision: doc.revision,
      transform: { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
      center: [Number(cx.value), Number(cy.value)],
      domain: [siteDisk([Number(cx.value), Number(cy.value)], Number(radius.value))],
      water: [],
      fixedPaths: Object.values(doc.paths)
        .filter(p => p.origin === "imported" && p.editPolicy === "fixed")
        .map(p => structuredClone(p)),
      crossings: []
    };
    if (read().site) throw new Error("site-already-attached");
    doc.revision++;
    preview(doc, "current");
  });
  const fmg = button("linked", () => {
    const descriptor = read().site?.descriptor ?? linked;
    if (!descriptor) throw new Error("site-required");
    preview(vectorInputFromDescriptor(descriptor), "linked");
  });
  fmg.disabled = !linked;
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json,application/json";
  file.className = "ce-vector-source-file";
  file.setAttribute("aria-label", text("openInput"));
  field("openInput", file);
  scope.listen(file, "change", async () => {
    const ticket = scope.ticket("vector-generation-input"),
      selected = file.files?.[0];
    file.value = "";
    if (!selected) return;
    if (selected.size > VECTOR_DOCUMENT_LIMITS.textLength) {
      fail(new Error("region-budget"));
      return;
    }
    try {
      const payload = parseIncomingPayload(await selected.text());
      if (!ticket()) return;
      if (!payload?.descriptor) throw new Error("invalid-input");
      preview(vectorInputFromDescriptor(payload.descriptor), "linked");
    } catch (error) {
      if (ticket()) fail(error);
    }
  });
  const run = (
    task: VectorGenerationTask,
    key: "generate" | "develop" | "terrain",
    sourceOverride?: VectorCityDocument
  ) => {
    pending = undefined;
    adopt.disabled = true;
    status.textContent = text("running");
    // The current city is copied and serialised only when it is needed: after a first city it is large, and a
    // generation from the panel's own input does not read it.
    const token = epoch,
      entry = readEntryKey?.(),
      snapshot = readEntryKey ? undefined : JSON.stringify(peek());
    const current = () =>
      scope.active &&
      token === epoch &&
      (readEntryKey ? readEntryKey() === entry : JSON.stringify(peek()) === snapshot);
    let timings: VectorGenerationTimings | undefined;
    const source = sourceOverride ?? read();
    // The open land is split afterwards, by the page (ce-meshless-deferred-land-use.md §4.2).
    job = start(
      source,
      task.kind === "skeleton" || task.kind === "terrain" ? task : { ...task, landUse: false },
      undefined,
      progress => {
        if (!current()) return;
        const count = progress.total === undefined ? "" : ` (${progress.completed ?? 0}/${progress.total})`;
        status.textContent = `${text("running")} ${text(`progress.${progress.phase}`)}${count}`;
      },
      value => {
        timings = value;
      }
    );
    void job.result
      .then(result => {
        if (!result || !current()) return;
        job = undefined;
        const adopted = performance.now();
        if (task.kind === "terrain") {
          commit(result.document, text("terrain"));
          updateStages(result.document);
          showDiagnostics(result.document);
          showTerrain(result.document);
        } else if (task.kind === "city") {
          commit(result.document, text("city"));
          updateStages(result.document);
          showDiagnostics(result.document);
          showUrban(result.document);
        } else {
          preview(result.document, key, result.stages);
          if (key === "develop") showUrban(result.document);
          else
            status.textContent = `${text("result")} ${Object.keys(result.document.paths).length} / ${result.document.generation!.blocks.length} / ${result.document.generation!.diagnostics.length}`;
        }
        if (timings) showTimings(task, result.document, timings, performance.now() - adopted);
      })
      .catch(error => {
        if (current()) {
          job = undefined;
          fail(error);
        }
      });
  };
  const skeletonButton = button("generate", () => {
    const settings: VectorGenerationSettings = {
      ...DEFAULT_VECTOR_GENERATION,
      seed: seed.value,
      roadWidthMeters: Number(width.value),
      clearanceMeters: Number(clearance.value),
      branches: Number(branches.value),
      wall: wall.value as VectorGenerationSettings["wall"]
    };
    run({ kind: "skeleton", settings }, "generate");
  });
  const mode = document.createElement("select");
  mode.dataset.generationField = "mode";
  for (const value of ["medieval", "medieval-facilities"]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    mode.append(option);
  }
  // Without the editor's settings the panel opens on the mode under development, so Generate city shows it.
  mode.value = editorInput ? vectorUrbanMode(editorInput.settings) : "medieval-facilities";
  field("mode", mode);
  // How the tanners' row meets the river's bends: one continuous row (default) or a tanners' leat.
  const tanneryBends = document.createElement("select");
  tanneryBends.dataset.generationField = "tanneryBends";
  for (const value of ["continuous", "leat"] as const) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text(`tanneryBendsOptions.${value}`);
    tanneryBends.append(option);
  }
  tanneryBends.value = "continuous";
  field("tanneryBends", tanneryBends);
  // How street blocks are cut into plots (docs/plan/ce-burgage-plot-fabric.md). Burgage plots are the default while
  // they are developed, so Generate city shows their state.
  const plotRegion = document.createElement("select"),
    plotFabric = document.createElement("select");
  plotFabric.dataset.generationField = "plotFabric";
  // The culture area whose plot patterns are offered (docs/plan/ce-meshless-japanese-plot-patterns.md §4.2): a view of
  // the list, never a setting of its own, as the pattern names its area.
  plotRegion.dataset.generationField = "plotRegion";
  for (const value of PLOT_REGIONS) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text(`plotRegionOptions.${value}`);
    plotRegion.append(option);
  }
  /** Offers the patterns of an area alone, with this one of them picked. */
  const showPlotFabric = (picked: PlotFabric) => {
    plotRegion.value = plotRegionOf(picked);
    plotFabric.replaceChildren(
      ...PLOT_FABRICS.filter(value => plotRegionOf(value) === plotRegion.value).map(value => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = text(`plotFabricOptions.${value}`);
        return option;
      })
    );
    plotFabric.value = picked;
  };
  showPlotFabric(editorInput ? (editorInput.settings.plotFabric ?? "compact") : "burgage-dense");
  field("plotRegion", plotRegion);
  field("plotFabric", plotFabric);
  // Block edge multiplier of medium-block compact patterns (`compactBlockScale`): 1 would be plain compact.
  const blockScale = document.createElement("input");
  blockScale.type = "number";
  blockScale.min = String(COMPACT_BLOCK_SCALE_MIN);
  blockScale.max = String(COMPACT_BLOCK_SCALE_MAX);
  blockScale.step = "0.1";
  blockScale.value = String(COMPACT_BLOCK_SCALE["compact-medium"]);
  blockScale.dataset.generationField = "compactBlockScale";
  field("compactBlockScale", blockScale);
  const showBlockScale = () => {
    blockScale.disabled = !usesCompactBlockScale(plotFabric.value as PlotFabric);
    // No Japanese pattern has lane-bounded blocks to scale.
    blockScale.parentElement!.hidden = plotRegion.value !== "europe";
  };
  showBlockScale();
  scope.listen(plotFabric, "change", showBlockScale);
  // The map's multiplier over the one the town's size gives, and the generation range in site radii
  // (docs/plan/ce-meshless-widened-frame.md §13): the same town stands on any map up to the range. Only a city
  // generated from the editor's settings takes them.
  const frameScale = number("frameScale", editorInput?.frameScale ?? 1),
    frameLimit = number("frameLimit", editorInput?.frameLimit ?? DEFAULT_VECTOR_FRAME_LIMIT);
  frameScale.min = "1";
  frameScale.max = String(FRAME_SCALE_MAX);
  frameScale.step = "0.1";
  frameLimit.min = "1";
  frameLimit.max = String(FRAME_LIMIT_MAX);
  frameLimit.step = "1";
  frameScale.title = text("frameScaleTip");
  frameLimit.title = text("frameLimitTip");
  const frameChoices = () => ({
    frameScale: clampNumber(frameScale.value, 1, FRAME_SCALE_MAX, 1),
    frameLimit: clampNumber(frameLimit.value, 1, FRAME_LIMIT_MAX, DEFAULT_VECTOR_FRAME_LIMIT)
  });
  // Generation mode switch in GENERATE quick controls: Settlement vs pure heightmap Terrain (§6.1).
  const generationMode = document.createElement("select");
  generationMode.dataset.generationField = "generationMode";
  for (const value of ["settlement", "terrain"] as const) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text(`generationModes.${value}`);
    generationMode.append(option);
  }
  generationMode.value =
    editorInput?.settings.mode === "terrain" || (!editorInput && Boolean(peek().context.terrainSummary))
      ? "terrain"
      : "settlement";
  field("generationMode", generationMode);

  const terrainType = document.createElement("select");
  terrainType.dataset.generationField = "terrainType";
  for (const value of TERRAIN_ARCHETYPE_SETTINGS) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = editorText(`cityEditor.vector.settings.terrainArchetypes.${value}` as EditorMessageKey);
    terrainType.append(option);
  }
  terrainType.value = editorInput?.settings.terrainGeneration?.archetype ?? "auto";
  field("terrainType", terrainType);

  const terrainReliefClass = document.createElement("select");
  terrainReliefClass.dataset.generationField = "terrainReliefClass";
  for (const value of TERRAIN_RELIEF_CLASS_SETTINGS) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = editorText(`cityEditor.vector.settings.terrainReliefClasses.${value}` as EditorMessageKey);
    terrainReliefClass.append(option);
  }
  terrainReliefClass.value = editorInput?.settings.terrainGeneration?.reliefClass ?? "auto";
  field("terrainReliefClass", terrainReliefClass);

  const updateTerrainQuickSettings = () => {
    if (!editorInput) return;
    const prev = editorInput.settings.terrainGeneration ?? {};
    const next = { ...prev };
    if (terrainType.value === "auto") delete next.archetype;
    else next.archetype = terrainType.value as TerrainArchetypeSetting;
    if (terrainReliefClass.value === "auto") delete next.reliefClass;
    else next.reliefClass = terrainReliefClass.value as TerrainReliefClassSetting;
    if (Object.keys(next).length) editorInput.settings.terrainGeneration = next;
    else delete editorInput.settings.terrainGeneration;
  };
  for (const control of [terrainType, terrainReliefClass]) {
    scope.listen(control, "change", updateTerrainQuickSettings);
  }

  // The settlement group generated (docs/plan/ce-meshless-burg-group-generation.md §4.3): `auto` or one of FMG's
  // nine, shared with the city settings, which show the same choice.
  const settlementGroup = document.createElement("select"),
    settlementGroupResolved = document.createElement("small");
  settlementGroup.dataset.generationField = "settlementGroup";
  for (const value of SETTLEMENT_GROUPS) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text(`settlementGroupOptions.${value}`);
    settlementGroup.append(option);
  }
  settlementGroup.value = editorInput?.settings.settlementGroup ?? "auto";
  settlementGroupResolved.dataset.settlementGroupResolved = "";
  settlementGroupResolved.style.cssText = "display:block;opacity:0.8";
  field("settlementGroup", settlementGroup).after(settlementGroupResolved);
  /** The plot pattern with its block edge multiplier, which only medium-block compact patterns keep. */
  const plotSettings = () => vectorPlotSettings(plotFabric.value as PlotFabric, Number(blockScale.value));
  const population = number(
      "population",
      editorInput?.settings.population?.targetPopulation ?? (read().context.targetPopulation || 1000)
    ),
    populationCapNote = document.createElement("small");
  populationCapNote.dataset.populationCapNote = "";
  populationCapNote.style.cssText = "display:block;opacity:0.75;font-size:10px";
  populationCapNote.hidden = true;
  population.after(populationCapNote);
  const laneSpacing = number("laneSpacing", 36),
    laneWidth = number("laneWidth", 2.4),
    maxLanes = number("maxLanes", 32),
    occupancy = number("lotOccupancy", 100),
    expansion = document.createElement("input");
  expansion.type = "checkbox";
  expansion.checked = true;
  expansion.dataset.generationField = "allowExpansion";
  field("allowExpansion", expansion);
  /** The editor's settings with the panel's group, plot pattern and people. */
  const panelSettings = (): GenerationSettings | undefined =>
    editorInput && {
      ...editorInput.settings,
      settlementGroup: settlementGroup.value as SettlementGroup,
      plotFabric: plotFabric.value as PlotFabric,
      population: {
        ...editorInput.settings.population!,
        targetPopulation: Number(population.value)
      }
    };
  /** The group the panel's choices generate: the editor's settings resolve `auto`, else the FMG burg or the city. */
  const resolvedGroup = (): ResolvedSettlementGroup => {
    const settings = panelSettings(),
      chosen = settlementGroup.value as SettlementGroup;
    if (settings) return resolveVectorSettlementGroup(settings);
    if (chosen !== "auto") return chosen;
    return linked ? fmgSettlementGroup(linked) : (vectorSettlementGroupOf(read().generation?.settings) ?? "town");
  };
  // A roadside village is unwalled (ce-meshless-roadside-burgage-village.md §4.3), and so are a fort and a group chosen
  // without a town wall (plan §4.3 (2)): the wall choice is off, and the city settings learn the pattern and the
  // group, so they turn their wall settings off too. A village's map already reaches as far as its roads run, so it
  // has no multiplier. A compound is generated whole: it has no skeleton of its own (D7).
  const enforcePopulationCap = (autoAdjust: boolean) => {
    const isFort = settlementGroup.value === "fort",
      isVillage = isVillageFabric(plotFabric.value as PlotFabric),
      cap = isFort
        ? FORT_MAX_POPULATION
        : isVillage
          ? villageMaxPopulation(plotFabric.value as VillageFabric)
          : isJapaneseTown(plotFabric.value as PlotFabric)
            ? japaneseTownMaxPopulation(plotFabric.value as JapaneseTownFabric)
            : undefined,
      recommended = isFort
        ? FORT_DEFAULT_POPULATION
        : isVillage
          ? Math.min(VILLAGE_DEFAULT_POPULATION, cap!)
          : undefined;
    if (cap !== undefined) {
      population.max = String(cap);
      const current = Number(population.value);
      if (Number.isFinite(current) && current > cap) {
        population.value = String(autoAdjust && recommended !== undefined ? recommended : cap);
        if (editorInput?.settings.population) {
          editorInput.settings.population.targetPopulation = Number(population.value);
        }
      }
      populationCapNote.textContent = `max ${cap}`;
      populationCapNote.hidden = false;
    } else {
      population.removeAttribute("max");
      populationCapNote.hidden = true;
    }
  };
  const showGroup = (autoAdjustPopulation = false) => {
    enforcePopulationCap(autoAdjustPopulation);
    const village = isVillageFabric(plotFabric.value as PlotFabric),
      group = resolvedGroup(),
      settings = panelSettings(),
      wallLess = settings
        ? vectorSettlementWallLess(settings)
        : village || plotRegion.value === "japan" || isWallLess(settlementGroup.value === "auto" ? undefined : group),
      japanese = isJapaneseSettlement({
        plotFabric: plotFabric.value as PlotFabric,
        descriptor: settings?.descriptor ?? linked
      });
    wall.disabled = wallLess;
    if (wallLess) wall.value = "none";
    wall.title = village
      ? editorText("cityEditor.vector.settings.villageUnwalled" as EditorMessageKey)
      : wallLess
        ? editorText(`cityEditor.vector.settings.${japanese ? "japanUnwalled" : "groupUnwalled"}` as EditorMessageKey)
        : editorText("cityEditor.vector.settings.wallsHint" as EditorMessageKey);
    frameScale.disabled = frameLimit.disabled = village || !editorInput;
    frameScale.title = village ? text("frameVillage") : text("frameScaleTip");
    frameLimit.title = village ? text("frameVillage") : text("frameLimitTip");
    const isTerrain = generationMode.value === "terrain";
    skeletonButton.disabled = isTerrain || usesCompoundEngine(group);
    skeletonButton.title = skeletonButton.disabled && !isTerrain ? text("compoundNoSkeleton") : "";
    // A mining town is always built with its facilities (docs/plan/ce-meshless-mining-town.md §3).
    mode.disabled = group === "mining_town";
    if (mode.disabled) mode.value = "medieval-facilities";
    mode.title = mode.disabled ? text("miningFacilities") : "";
    settlementGroupResolved.hidden = settlementGroup.value !== "auto";
    settlementGroupResolved.textContent = editorText(
      "cityEditor.vector.generation.settlementGroupResolved" as EditorMessageKey,
      { value0: text(`settlementGroupOptions.${group}`) }
    );
    if (editorInput) {
      editorInput.settings.plotFabric = plotFabric.value as PlotFabric;
      if (settlementGroup.value === "auto") delete editorInput.settings.settlementGroup;
      else editorInput.settings.settlementGroup = settlementGroup.value as SettlementGroup;
      if (editorInput.settings.population && Number.isFinite(Number(population.value))) {
        editorInput.settings.population.targetPopulation = Number(population.value);
      }
    }
  };
  showGroup(false);
  // Choosing City gives a walled medieval city its plots with yards, unless a pattern was picked by hand.
  let pickedFabric = false,
    fabricBefore: string | undefined;
  // A pattern brings its own castle or none, until the castle is turned on or off by hand.
  const ownCitadel = () => standaloneCitadel(plotFabric.value as PlotFabric);
  let citadelWas = editorInput?.settings.config.features.citadel;
  const showCitadel = () => {
    if (!editorInput || editorInput.settings.descriptor) return;
    const { config } = editorInput.settings;
    if (config.features.citadel !== citadelWas) return;
    citadelWas = ownCitadel();
    editorInput.settings.config = { ...config, features: { ...config.features, citadel: citadelWas } };
  };
  scope.listen(plotFabric, "change", () => {
    pickedFabric = true;
    showCitadel();
    showGroup(true);
  });
  // Each area keeps the pattern last picked in it while the panel is open.
  const lastFabric: Partial<Record<PlotRegion, PlotFabric>> = {};
  scope.listen(plotRegion, "change", () => {
    const region = plotRegion.value as PlotRegion,
      left = plotFabric.value as PlotFabric;
    lastFabric[plotRegionOf(left)] = left;
    pickedFabric = true;
    showPlotFabric(lastFabric[region] ?? PLOT_REGION_DEFAULTS[region]);
    showBlockScale();
    showCitadel();
    showGroup(true);
  });
  scope.listen(settlementGroup, "change", () => {
    const own =
      editorInput && !pickedFabric && plotRegion.value === "europe"
        ? vectorGroupPlotFabric({
            ...editorInput.settings,
            settlementGroup: settlementGroup.value as SettlementGroup
          })
        : undefined;
    if (own) {
      fabricBefore ??= plotFabric.value;
      plotFabric.value = own;
    } else if (fabricBefore !== undefined && !pickedFabric) {
      plotFabric.value = fabricBefore;
      fabricBefore = undefined;
    }
    showBlockScale();
    showGroup(true);
  });
  scope.listen(population, "change", () => showGroup(false));
  // Stage timings of the last generation, always kept: shown here and logged to the developer console.
  const timingBox = document.createElement("details"),
    timingSummary = document.createElement("summary"),
    timingOutput = document.createElement("pre");
  timingBox.dataset.vectorGenerationTimings = "";
  timingBox.hidden = true;
  timingOutput.style.cssText = "margin:4px 0;font-size:11px;white-space:pre;overflow-x:auto";
  timingBox.append(timingSummary, timingOutput);
  const showTimings = (
    task: VectorGenerationTask,
    doc: VectorCityDocument,
    timings: VectorGenerationTimings,
    adoptMs: number
  ) => {
    const rivers = Object.values(doc.paths).filter(p => p.role === "river").length,
      urban = task.kind === "city" ? task.urban : task.kind === "urban" ? task.settings : undefined,
      settings =
        task.kind === "terrain"
          ? `${doc.context.terrainSummary?.archetype ?? "terrain"} / ${doc.context.terrainSummary?.reliefClass ?? "auto"}`
          : urban
            ? `${urban.mode} / ${urban.plotFabric ?? "compact"}`
            : "streets only",
      seedText = task.kind === "urban" ? "" : ` / seed ${task.settings.seed}`,
      report = generationTimingReport(`${task.kind}: ${settings} / rivers ${rivers}${seedText}`, timings, [
        { stage: "page/adopt-and-draw", ms: adoptMs }
      ]);
    timingSummary.textContent = `${text("timings")}: ${report.totalMs.toFixed(0)} ms`;
    timingOutput.textContent = formatGenerationTimingReport(report);
    timingBox.dataset.totalMs = String(report.totalMs);
    timingBox.hidden = false;
    logGenerationTimingReport(report);
  };
  const showTerrain = (doc: VectorCityDocument) => {
    const summary = doc.context.terrainSummary;
    if (!summary) return;
    status.textContent = editorText("cityEditor.vector.generation.terrainResult" as EditorMessageKey, {
      value0: editorText(`cityEditor.vector.settings.terrainArchetypes.${summary.archetype}` as EditorMessageKey),
      value1: editorText(`cityEditor.vector.settings.terrainReliefClasses.${summary.reliefClass}` as EditorMessageKey),
      value2: Math.round(summary.minElevationMeters),
      value3: Math.round(summary.maxElevationMeters),
      value4: summary.riverCount,
      value5: summary.lakeCount
    });
  };
  const showUrban = (doc: VectorCityDocument) => {
    const u = doc.urban;
    if (!u) return;
    if (u.inputRevision !== doc.revision) return;
    const c = u.checkpoints.find(c => c.id === stage.value);
    const visibleFacilities = (c?.placementIds ?? Object.keys(doc.placements))
      .map(id => doc.placements[id])
      // A shop-house's rear works is counted with its house (docs/plan/ce-town-trade-rear-works.md R2).
      .filter(p => p.building?.kind === "facility" && !p.building.annexOf);
    status.textContent = `${text("population")}: ${u.report.targetPopulation}; ${text("capacity")}: ${c?.capacityDwellings ?? u.report.capacityDwellings} / ${u.report.requiredDwellings}; ${text("unplaced")}: ${c?.unplacedPopulation ?? u.report.unplacedPopulation}; ${text("facilities")}: ${visibleFacilities.length} / ${u.report.requiredFacilities}; ${text("provisional")}: ${visibleFacilities.filter(p => p.building?.provenance === "provisional").length}${c ? `; ${text("stagePopulation")}: ${c.assignedPopulation}` : ""}`;
    // A compound's people by shelter: its core, its annex or camp, its support huts (plan §4.3 (3)).
    const compound = vectorCompoundBreakdown(doc);
    if (compound) {
      const label = (key: string) => text(`compoundBreakdown.${compound.group}.${key}`);
      status.textContent += `; ${label("core")}: ${compound.core}; ${label("annex")}: ${compound.annex}; ${label("support")}: ${compound.support}${compound.outsideMap ? `; ${text("outsideMap")}: ${compound.outsideMap}` : ""}`;
    }
    // Inside against beyond the wall, for the finished town only: earlier stages hold fewer buildings.
    const shares = !c || c.id === "housing" ? vectorWallShares(doc) : undefined;
    if (shares) {
      const { inside: a, outside: b } = shares,
        total = a.population + b.population;
      status.textContent += `; ${editorText("cityEditor.vector.generation.wallShare" as EditorMessageKey, {
        value0: a.houses,
        value1: b.houses,
        value2: a.facilities,
        value3: b.facilities,
        value4: a.population,
        value5: b.population,
        value6: total ? Math.round((a.population / total) * 100) : 0
      })}`;
    }
    for (const reason of u.report.reasons) {
      const li = document.createElement("li");
      li.textContent = text(`urbanDiagnostics.${reason}`);
      diagnosticList.append(li);
    }
    // Facilities cut off at the map's edge stand on a wider map (plan §13): say how to show them.
    const framed = u.report.unplacedFacilities.filter(f => f.reason === "frame").length;
    if (framed) {
      const li = document.createElement("li");
      li.dataset.frameGuidance = "";
      li.textContent = editorText(
        `cityEditor.vector.generation.${frameScale.disabled ? "frameGuidanceFixed" : "frameGuidance"}` as EditorMessageKey,
        { value0: framed }
      );
      diagnosticList.append(li);
    }
    for (const f of u.report.unplacedFacilities) {
      const li = document.createElement("li");
      li.textContent = `${f.id}: ${text(`missing.${f.reason}`)}`;
      diagnosticList.append(li);
    }
  };
  /** Percent in the panel, a share in the settings. */
  const lotOccupancy = () => Math.min(1, Math.max(0.1, Number(occupancy.value) / 100 || 1));
  const developButton = button("develop", () => {
    // The compound engine is told the group of the city it generates again (plan §4.0 (3), D7).
    const group = vectorSettlementGroupOf(read().generation?.settings) ?? resolvedGroup();
    run(
      {
        kind: "urban",
        settings: {
          ...DEFAULT_VECTOR_URBAN,
          mode: mode.value as "medieval" | "medieval-facilities",
          // Every person, a fort's too: its compound houses them in its castle, camp and huts (burg-group plan G2).
          population: Number(population.value),
          laneSpacingMeters: Number(laneSpacing.value),
          laneWidthMeters: Number(laneWidth.value),
          maxLanes: Number(maxLanes.value),
          allowExpansion: expansion.checked,
          lotOccupancy: lotOccupancy(),
          tanneryBends: tanneryBends.value as TanneryBends,
          ...plotSettings(),
          ...(usesCompoundEngine(group) ? { settlementGroup: group } : {})
        }
      },
      "develop"
    );
  });
  const adopt = button("adopt", () => {
    if (!pending) return;
    const doc = pending.document;
    pending = undefined;
    adopt.disabled = true;
    commit(doc, label);
  });
  adopt.disabled = true;
  const cancel = button("cancel", () => {
    pending = undefined;
    adopt.disabled = true;
    restore();
    updateStages(read());
    status.textContent = text("cancelled");
  });
  const generateCity = document.createElement("button");
  generateCity.type = "button";
  generateCity.dataset.generationAction = "city";
  generateCity.textContent = text("city");
  const showGenerationMode = () => {
    const isTerrain = generationMode.value === "terrain";
    if (editorInput) {
      if (isTerrain) editorInput.settings.mode = "terrain";
      else if (editorInput.settings.mode === "terrain") delete editorInput.settings.mode;
    }
    generateCity.textContent = text(isTerrain ? "terrain" : "city");
    generateCity.dataset.generationMode = generationMode.value;
    settlementGroup.parentElement!.hidden = isTerrain;
    population.parentElement!.hidden = isTerrain;
    plotRegion.parentElement!.hidden = isTerrain;
    plotFabric.parentElement!.hidden = isTerrain;
    terrainType.parentElement!.hidden = !isTerrain;
    terrainReliefClass.parentElement!.hidden = !isTerrain;
    developButton.disabled = isTerrain;
    showGroup(false);
  };
  scope.listen(generationMode, "change", () => {
    showGenerationMode();
    if (!peek().generation && !peek().site && !peek().context.terrainSummary) {
      status.textContent = text(generationMode.value === "terrain" ? "readyTerrain" : "readyCity");
    }
  });
  scope.listen(generateCity, "click", () => {
    scope.invalidate("import");
    scope.invalidate("vector-generation-input");
    stop();
    if (!seedTyped) seed.value = randomSeed();
    seedTyped = false;
    try {
      if (generationMode.value === "terrain") {
        const { source, task } = vectorTerrainRequest(editorInput, {
          seed: seed.value,
          extentMeters: editorInput?.frame.extentMeters ?? 1200,
          terrainGeneration: {
            ...editorInput?.settings.terrainGeneration,
            archetype: terrainType.value as TerrainArchetypeSetting,
            reliefClass: terrainReliefClass.value as TerrainReliefClassSetting
          },
          forestSettings: editorInput?.settings.forestSettings,
          reliefScale: editorInput?.settings.elevationRelief
        });
        run(task, "terrain", source);
        return;
      }
      const { source, task, editorWall } = vectorCityRequest(
        editorInput,
        {
          seed: seed.value,
          targetPopulation: Number(population.value),
          mode: mode.value as "medieval" | "medieval-facilities",
          plotFabric: plotFabric.value as PlotFabric,
          compactBlockScale: Number(blockScale.value),
          lotOccupancy: lotOccupancy(),
          tanneryBends: tanneryBends.value as TanneryBends,
          wall: wall.value as VectorGenerationSettings["wall"],
          wallPicked,
          settlementGroup: settlementGroup.value as SettlementGroup,
          ...frameChoices()
        },
        () =>
          linked
            ? vectorInputFromDescriptor(linked)
            : syntheticVectorInput(seed.value, Number(radius.value), river.checked, true)
      );
      if (editorWall) wall.value = editorWall;
      run(task, "develop", source);
    } catch (error) {
      fail(error);
    }
  });
  quickActions.append(generateCity, adopt, cancel);
  quickBox.append(
    generationMode.parentElement!,
    quickActions,
    status,
    settlementGroup.parentElement!,
    population.parentElement!,
    plotRegion.parentElement!,
    plotFabric.parentElement!,
    terrainType.parentElement!,
    terrainReliefClass.parentElement!,
    seed.parentElement!
  );
  showGenerationMode();
  body.append(timingBox, diagnosticList, gapBox);
  scope.listen(stage, "change", () => {
    const doc = pending?.stages.find(s => s.id === stage.value)?.document ?? pending?.document ?? read();
    draw(doc);
    showDiagnostics(doc);
    showUrban(doc);
  });
  const clearOnInput = (event: Event) => {
    if (event.target === stage) return;
    scope.invalidate("import");
    scope.invalidate("vector-generation-input");
    stop();
    pending = undefined;
    adopt.disabled = true;
    restore();
  };
  scope.listen(body, "input", clearOnInput);
  scope.listen(quickBox, "input", clearOnInput);
  for (const eventName of ["click", "input"] as const)
    scope.listen(
      parent,
      eventName,
      event => {
        if (
          body.contains(event.target as Node) ||
          quickBox.contains(event.target as Node) ||
          (event.target as Element).closest?.("[data-vector-presentation]")
        )
          return;
        stop();
        pending = undefined;
        adopt.disabled = true;
      },
      { capture: true }
    );
  scope.listen(
    map,
    "pointerdown",
    () => {
      stop();
      pending = undefined;
      adopt.disabled = true;
    },
    { capture: true }
  );
  return {
    /** Generate the city on the panel's seed, as Generate city does with a typed seed (an FMG city handed over,
     * P9k-1, keeps its burg's seed). */
    generateCity() {
      seedTyped = true;
      generateCity.click();
    },
    refresh() {
      stop();
      scope.invalidate("vector-generation-input");
      pending = undefined;
      adopt.disabled = true;
      const doc = peek();
      fmg.disabled = !linked && !doc.site?.descriptor;
      seed.value =
        doc.generation?.settings.seed ?? (doc.site ? doc.recipe.seed : (editorInput?.seed ?? doc.recipe.seed));
      width.value = String(doc.generation?.settings.roadWidthMeters ?? 5);
      clearance.value = String(doc.generation?.settings.clearanceMeters ?? 0.5);
      branches.value = String(doc.generation?.settings.branches ?? 0);
      // Before any generation, the wall follows the editor's settings, as Generate city used to.
      wall.value =
        doc.generation?.settings.wall ??
        (editorInput
          ? vectorWallChoice(
              editorInput.settings,
              seed.value,
              doc.context.historicalPeriod,
              editorInput.frame.extentMeters
            ).wall
          : "none");
      showDiagnostics(doc);
      showSettingGaps(doc);
      updateStages(doc);
      mode.value = doc.urban?.settings.mode ?? vectorUrbanMode(editorInput?.settings);
      population.value = String(
        doc.urban?.settings.population ??
          (doc.context.targetPopulation ||
            editorInput?.settings.population?.targetPopulation ||
            linked?.burg.population ||
            1000)
      );
      laneSpacing.value = String(doc.urban?.settings.laneSpacingMeters ?? 36);
      laneWidth.value = String(doc.urban?.settings.laneWidthMeters ?? 2.4);
      maxLanes.value = String(doc.urban?.settings.maxLanes ?? 32);
      expansion.checked = doc.urban?.settings.allowExpansion ?? true;
      occupancy.value = String(Math.round((doc.urban?.settings.lotOccupancy ?? 1) * 100));
      tanneryBends.value = doc.urban?.settings.tanneryBends ?? "continuous";
      frameScale.value = String(doc.context.frameScale ?? editorInput?.frameScale ?? 1);
      frameLimit.value = String(doc.context.frameLimit ?? editorInput?.frameLimit ?? DEFAULT_VECTOR_FRAME_LIMIT);
      if (usesCompactBlockScale(doc.urban?.settings.plotFabric))
        blockScale.value = String(compactBlockScale(doc.urban!.settings));
      settlementGroup.value =
        editorInput?.settings.settlementGroup ?? doc.context.requestedSettings?.settlementGroup ?? "auto";
      generationMode.value =
        editorInput?.settings.mode === "terrain" || (!editorInput && Boolean(doc.context.terrainSummary))
          ? "terrain"
          : "settlement";
      terrainType.value = editorInput?.settings.terrainGeneration?.archetype ?? "auto";
      terrainReliefClass.value = editorInput?.settings.terrainGeneration?.reliefClass ?? "auto";
      showGenerationMode();
      stage.disabled = !!doc.generation && doc.generation.inputRevision !== doc.revision;
      if (doc.context.terrainSummary && !doc.generation) {
        showTerrain(doc);
      } else {
        status.textContent = doc.generation
          ? doc.generation.inputRevision === doc.revision
            ? text("adopted")
            : text("stale")
          : doc.site
            ? text("inputReady")
            : text(generationMode.value === "terrain" ? "readyTerrain" : "readyCity");
      }
      showUrban(doc);
    },
    /** Show the settlement group the city settings chose (plan D3). */
    syncSettlementGroup() {
      settlementGroup.value = editorInput?.settings.settlementGroup ?? "auto";
      showGroup(true);
    },
    /** Mirror quick terrain controls when `Terrain` tab settings change. */
    syncTerrainSettings() {
      terrainType.value = editorInput?.settings.terrainGeneration?.archetype ?? "auto";
      terrainReliefClass.value = editorInput?.settings.terrainGeneration?.reliefClass ?? "auto";
      showGenerationMode();
    }
  };
}
