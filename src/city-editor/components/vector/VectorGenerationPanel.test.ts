import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import type { VectorEditorGenerationInput } from "@/city-editor/generators/vector/generation/editorInput";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { renderVectorDocument } from "@/city-editor/renderers/vector/documentSvg";
import { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { startVectorGeneration } from "@/city-editor/services/vectorGenerationWorkerClient";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { createVectorGenerationPanel } from "./VectorGenerationPanel";

let startOverride: typeof startVectorGeneration | undefined;
let root: HTMLElement,
  panel: HTMLElement,
  map: HTMLElement,
  scope: EditorLifetime,
  history: VectorDocumentHistory,
  ui: ReturnType<typeof createVectorGenerationPanel>;
function mount(
  initial = createVectorDocument(),
  linked?: BurgSiteDescriptor,
  editorInput?: VectorEditorGenerationInput
) {
  history = new VectorDocumentHistory(initial);
  scope = new EditorLifetime(root);
  const refresh = () => {
    map.replaceChildren(renderVectorDocument(history.document));
    ui.refresh();
  };
  ui = createVectorGenerationPanel(
    scope,
    panel,
    map,
    () => history.document,
    (doc, label) => {
      history.commit(doc, label);
      refresh();
    },
    () => map.replaceChildren(renderVectorDocument(history.document)),
    linked,
    undefined,
    startOverride ??
      // As the generation worker does: by the settlement group's engine (burg-group plan §4.0).
      ((source, task) => ({
        result: Promise.resolve().then(() => dispatchVectorGeneration(source, task)),
        cancel: vi.fn()
      })),
    () => history.currentEntryKey,
    editorInput
  );
  refresh();
}
beforeEach(() => {
  startOverride = undefined;
  root = document.createElement("div");
  panel = document.createElement("aside");
  map = document.createElement("main");
  root.append(panel, map);
  document.body.append(root);
});
afterEach(() => {
  scope.dispose();
  root.remove();
  vi.restoreAllMocks();
});
const click = (key: string) => root.querySelector<HTMLButtonElement>(`[data-generation-action="${key}"]`)!.click();
const field = (key: string) =>
  root.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-generation-field="${key}"]`)!;
const fill = (key: string, value: string) => {
  field(key).value = value;
  field(key).dispatchEvent(new Event("input", { bubbles: true }));
};

describe("M4 input, generation and adopted stages", () => {
  it("generates and commits a default CE city with one action, retaining a typed seed and population", async () => {
    const settings = {
      ...defaultGenerationSettings(),
      population: defaultPopulationSettings(),
      historicalPeriod: "ageOfExploration" as const
    };
    mount(createVectorDocument(), undefined, {
      seed: "b5o620",
      settings,
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    });
    expect(field("seed").value).toBe("b5o620");
    expect(field("population").value).toBe("5000");
    // A typed seed is reproduced; an untouched seed is redrawn on every press (see the next case).
    fill("seed", "b5o620");
    click("city");
    await vi.waitFor(() => expect(history.index).toBe(1), { timeout: 60000 });
    const generated = history.document;
    expect(generated.format).toBe("fmg-vector-city");
    expect(generated.recipe.seed).toBe("b5o620");
    expect(generated.context.historicalPeriod).toBe("ageOfExploration");
    expect(generated.urban?.report.targetPopulation).toBe(5000);
    expect(generated.urban?.settings.mode).toBe("medieval");
    expect(generated.urban?.report.requiredFacilities).toBe(0);
    expect(generated.urban?.report.unplacedPopulation).toBe(0);
    expect(Object.keys(generated.paths).length).toBeGreaterThan(4);
    // Generated houses are fabric records (native v8), drawn as housing buildings.
    expect(generated.urban!.report.housingBuildings).toBeGreaterThan(0);
    expect(Object.keys(generated.fabric?.cells ?? {}).length).toBeGreaterThan(0);
    expect(map.querySelector('[data-vector-building-kind="housing"]')).not.toBeNull();
    expect(root.querySelector<HTMLButtonElement>('[data-generation-action="adopt"]')!.disabled).toBe(true);
    expect(history.undo()!.fabric).toBeUndefined();
    expect(history.redo()!.fabric).toBeDefined();
  }, 60000);

  it("generates the city with the building generation chosen in the panel, and keeps that choice", async () => {
    mount(createVectorDocument(), undefined, {
      seed: "b5o620",
      settings: {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(2000),
        historicalPeriod: "ageOfExploration" as const
      },
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    });
    expect(field("mode").value).toBe("medieval");
    field("mode").value = "medieval-facilities";
    field("mode").dispatchEvent(new Event("change", { bubbles: true }));
    fill("seed", "b5o620");
    click("city");
    await vi.waitFor(() => expect(history.index).toBe(1), { timeout: 120000 });
    const urban = history.document.urban!;
    expect(urban.settings.mode).toBe("medieval-facilities");
    expect(urban.report.placedFacilities).toBeGreaterThan(0);
    expect(history.document.context.requestedSettings?.facilityLayout).toBe("population");
    expect(field("mode").value).toBe("medieval-facilities");
  }, 120000);

  it("plans the site for the panel's population and keeps the chosen wall when generating a city", async () => {
    mount(createVectorDocument(), undefined, {
      seed: "b5o620",
      settings: {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(),
        historicalPeriod: "ageOfExploration" as const
      },
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    });
    expect(field("population").value).toBe("5000");
    fill("population", "50000");
    field("wall").value = "none";
    field("wall").dispatchEvent(new Event("change", { bubbles: true }));
    click("city");
    await vi.waitFor(() => expect(history.index).toBe(1), { timeout: 120000 });
    const report = history.document.urban!.report;
    expect(report.targetPopulation).toBe(50000);
    // The editor opened at 5,000 people; a 50,000-person city needs a site planned for 50,000.
    expect(report.capacityDwellings).toBeGreaterThanOrEqual(report.requiredDwellings);
    expect(report.unplacedPopulation).toBe(0);
    expect(history.document.generation!.settings.wall).toBe("none");
    expect(Object.values(history.document.paths).some(p => p.role === "wall")).toBe(false);
    expect(field("wall").value).toBe("none");
    // Generate city without a typed seed draws a new one and records it.
    expect(field("seed").value).not.toBe("b5o620");
    expect(history.document.recipe.seed).toBe(field("seed").value);
  }, 120000);
  it("widens the map by the panel's multiplier, keeps it with the city and shows it again (widened frame §13)", async () => {
    mount(createVectorDocument(), undefined, {
      seed: "b5o620",
      settings: {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(),
        historicalPeriod: "ageOfExploration" as const
      },
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    });
    expect(field("frameScale").value).toBe("1");
    expect(field("frameLimit").value).toBe("10");
    fill("seed", "b5o620");
    fill("frameScale", "1.5");
    click("city");
    await vi.waitFor(() => expect(history.index).toBe(1), { timeout: 120000 });
    const doc = history.document;
    expect(doc.context.frameScale).toBe(1.5);
    expect(doc.context.frameLimit).toBeUndefined();
    const town = doc.frame.townExtentMeters!;
    expect(doc.frame.extentMeters).toBeGreaterThan(town);
    expect(doc.frame.extentMeters).toBeLessThanOrEqual(town * 1.5 + 1e-6);
    expect(field("frameScale").value).toBe("1.5");
    // A facility cut off at the map's edge is reported with how to draw it.
    const framed = structuredClone(doc);
    framed.urban!.report.unplacedFacilities.push({ id: "trade-workshop.dedicated-wet-tannery:9", reason: "frame" });
    framed.urban!.report.requiredFacilities++;
    history.commit(framed, "framed");
    ui.refresh();
    expect(root.querySelector("[data-frame-guidance]")?.textContent).toContain("1");
  }, 120000);
  it("previews input and generation without changing saved history, then adopts one transaction per operation", async () => {
    mount();
    click("synthetic");
    expect(history.index).toBe(0);
    expect(map.querySelectorAll("[data-vector-path]").length).toBeGreaterThan(0);
    click("cancel");
    expect(map.querySelector("[data-vector-path]")).toBeNull();
    click("synthetic");
    click("adopt");
    expect(history.index).toBe(1);
    expect(history.document.site?.kind).toBe("synthetic");
    click("generate");
    await vi.waitFor(() => expect(map.querySelector("[data-vector-block]")).not.toBeNull());
    expect(history.index).toBe(1);
    expect(map.querySelector("[data-vector-block]")).not.toBeNull();
    field("stage").value = "inputs";
    field("stage").dispatchEvent(new Event("change"));
    expect(map.querySelector("[data-vector-block]")).toBeNull();
    click("adopt");
    expect(history.index).toBe(2);
    expect(history.document.generation?.blocks.length).toBeGreaterThan(0);
    expect(history.undo()!.generation).toBeUndefined();
    expect(history.redo()!.generation).toBeDefined();
  });
  it("retains linked FMG geometry on a dedicated input path and invalidates a candidate when settings change", () => {
    mount(createVectorDocument(), fixture.descriptor as unknown as BurgSiteDescriptor);
    click("linked");
    expect(history.index).toBe(0);
    expect(map.querySelector("[data-vector-surveyed-water]")).not.toBeNull();
    fill("seed", "changed");
    click("adopt");
    expect(history.index).toBe(0);
    click("linked");
    click("adopt");
    expect(history.document.site!.crossings[0].id).toBe(113);
    expect(history.document.site!.descriptor).toEqual(fixture.descriptor);
  });
  it("ignores a stale FMG file read after another history transaction or disposal", async () => {
    mount();
    const deferred = Promise.withResolvers<string>(),
      file = new File([""], "fmg.json");
    vi.spyOn(file, "text").mockReturnValue(deferred.promise);
    const input = root.querySelector<HTMLInputElement>(".ce-vector-source-file")!;
    Object.defineProperty(input, "files", { value: [file] });
    input.dispatchEvent(new Event("change"));
    history.commit(syntheticVectorInput("current"));
    ui.refresh();
    deferred.resolve(JSON.stringify(fixture));
    await deferred.promise;
    await Promise.resolve();
    expect(history.document.recipe.seed).toBe("current");
    expect(history.document.site!.kind).toBe("synthetic");
    const stale = root.querySelector<HTMLButtonElement>('[data-generation-action="generate"]')!;
    scope.dispose();
    stale.click();
    expect(history.index).toBe(1);
  });
  it("shows blocked input errors without adopting partial output", async () => {
    mount();
    click("generate");
    await vi.waitFor(() =>
      expect(root.querySelector(".ce-vector-generation-status")!.textContent).not.toContain("Generating candidate")
    );
    expect(history.index).toBe(0);
    expect(root.querySelector(".ce-vector-generation-status")!.textContent).not.toBe("");
    expect(root.querySelector<HTMLButtonElement>('[data-generation-action="adopt"]')!.disabled).toBe(true);
  });
});

describe("M9 asynchronous generation ownership", () => {
  it("keeps a preview adoptable while using read-only presentation controls", () => {
    mount();
    click("synthetic");
    const preview = document.createElement("fieldset"),
      view = document.createElement("button");
    preview.dataset.vectorPresentation = "";
    preview.append(view);
    panel.append(preview);
    view.click();
    click("adopt");
    expect(history.document.site?.kind).toBe("synthetic");
    expect(history.index).toBe(1);
  });
  it("cancels a running job on settings changes and ignores delayed replies", async () => {
    const deferred = Promise.withResolvers<Awaited<ReturnType<typeof startVectorGeneration>["result"]>>(),
      cancel = vi.fn();
    startOverride = () => ({ result: deferred.promise, cancel });
    mount();
    click("generate");
    const running = root.querySelector(".ce-vector-generation-status")!.textContent;
    fill("seed", "edited");
    expect(root.querySelector(".ce-vector-generation-status")!.textContent).not.toBe(running);
    expect(cancel).toHaveBeenCalledOnce();
    deferred.resolve({ document: createVectorDocument(), stages: [] });
    await Promise.resolve();
    expect(history.index).toBe(0);
    expect(root.querySelector<HTMLButtonElement>('[data-generation-action="adopt"]')!.disabled).toBe(true);
  });
  it("compares history identity when different transactions contain identical JSON", async () => {
    const deferred = Promise.withResolvers<Awaited<ReturnType<typeof startVectorGeneration>["result"]>>();
    startOverride = () => ({ result: deferred.promise, cancel: vi.fn() });
    mount();
    click("generate");
    history.commit(history.document, "same JSON, new transaction");
    deferred.resolve({ document: syntheticVectorInput("late"), stages: [] });
    await Promise.resolve();
    expect(history.document.site).toBeUndefined();
    expect(root.querySelector<HTMLButtonElement>('[data-generation-action="adopt"]')!.disabled).toBe(true);
  });
});

describe("M5 adopted urban checkpoints", () => {
  it("previews, cancels and adopts one urban transaction with dynamic stages", async () => {
    mount();
    click("synthetic");
    click("adopt");
    click("generate");
    await vi.waitFor(() =>
      expect(root.querySelector<HTMLButtonElement>('[data-generation-action="adopt"]')!.disabled).toBe(false)
    );
    click("adopt");
    fill("mode", "medieval-facilities");
    // The capacities below are the compact lots'; the panel opens on burgage plots while they are developed.
    fill("plotFabric", "compact");
    fill("population", "500");
    fill("maxLanes", "4");
    const index = history.index;
    click("develop");
    await vi.waitFor(() =>
      expect(root.querySelector<HTMLButtonElement>('[data-generation-action="adopt"]')!.disabled).toBe(false)
    );
    expect(history.index).toBe(index);
    expect(map.querySelector('[data-vector-building-kind="housing"]')).not.toBeNull();
    field("stage").value = "facilities";
    field("stage").dispatchEvent(new Event("change"));
    expect(map.querySelector('[data-vector-building-kind="housing"]')).toBeNull();
    expect(map.querySelector('[data-vector-building-kind="facility"]')).not.toBeNull();
    expect(root.querySelector(".ce-vector-generation-status")!.textContent).toContain("13 / 112");
    click("cancel");
    expect(map.querySelector("[data-vector-placement]")).toBeNull();
    click("develop");
    await vi.waitFor(() =>
      expect(root.querySelector<HTMLButtonElement>('[data-generation-action="adopt"]')!.disabled).toBe(false)
    );
    click("adopt");
    expect(history.index).toBe(index + 1);
    expect(history.document.urban).toBeDefined();
    expect(field("stage").querySelectorAll("option")).toHaveLength(6);
    history.undo();
    ui.refresh();
    expect(history.document.urban).toBeUndefined();
    history.redo();
    ui.refresh();
    expect(history.document.urban).toBeDefined();
    fill("mode", "medieval");
    click("develop");
    await vi.waitFor(() =>
      expect(root.querySelector<HTMLButtonElement>('[data-generation-action="adopt"]')!.disabled).toBe(false)
    );
    click("adopt");
    expect(history.document.urban!.report.placedFacilities).toBe(0);
    expect(field("stage").querySelectorAll("option")).toHaveLength(5);
  });
});

describe("settings meshless does not generate (feature parity P1)", () => {
  it("lists the requested settings meshless cannot generate yet, and nothing for a default city", () => {
    const settings = defaultGenerationSettings();
    settings.population = defaultPopulationSettings(3000);
    settings.facilityLayout = "population";
    settings.moats = { town: true };
    mount(createVectorDocument(), undefined, {
      seed: "p1",
      settings,
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    });
    const box = panel.querySelector<HTMLElement>("[data-vector-setting-gaps]")!,
      ids = [...box.querySelectorAll<HTMLElement>("[data-setting-gap]")].map(li => li.dataset.settingGap);
    expect(box.hidden).toBe(false);
    expect(ids).toEqual(expect.arrayContaining(["moats"]));
    // The facility programme is generated meshless with the mesh editor's effect (P9i-5).
    expect(ids).not.toContain("facilityLayout");
    expect(box.textContent).not.toContain("{{");
    scope.dispose();
    panel.replaceChildren();
    mount();
    expect(panel.querySelector<HTMLElement>("[data-vector-setting-gaps]")!.hidden).toBe(true);
  });

  it("chooses the settlement group, shows what auto resolves to and turns the wall off for a group without one", () => {
    const editorInput: VectorEditorGenerationInput = {
      seed: "groups",
      settings: {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(3000),
        historicalPeriod: "lateMedieval" as const
      },
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    };
    editorInput.settings.config.features.walls = true;
    mount(createVectorDocument(), undefined, editorInput);
    const group = field("settlementGroup") as HTMLSelectElement,
      resolved = root.querySelector<HTMLElement>("[data-settlement-group-resolved]")!;
    expect([...group.options].map(o => o.value)).toEqual([
      "auto",
      "capital",
      "city",
      "fort",
      "monastery",
      "caravanserai",
      "trading_post",
      "mining_town",
      "village",
      "hamlet",
      "town"
    ]);
    expect(group.value).toBe("auto");
    expect(resolved.hidden).toBe(false);
    expect(resolved.textContent).toContain("Town");
    expect(field("wall").disabled).toBe(false);
    const pick = (value: string) => {
      group.value = value;
      group.dispatchEvent(new Event("change", { bubbles: true }));
    };
    pick("monastery");
    expect(editorInput.settings.settlementGroup).toBe("monastery");
    expect(resolved.hidden).toBe(true);
    expect(field("wall").disabled).toBe(true);
    expect(field("wall").value).toBe("none");
    // A compound is generated whole by the compound engine (D7): it has no skeleton of its own. A town has one.
    const skeleton = root.querySelector<HTMLButtonElement>('[data-generation-action="generate"]')!;
    expect(skeleton.disabled).toBe(true);
    pick("caravanserai");
    expect(skeleton.disabled).toBe(true);
    pick("city");
    expect(field("wall").disabled).toBe(false);
    expect(skeleton.disabled).toBe(false);
    pick("auto");
    expect(editorInput.settings.settlementGroup).toBeUndefined();
    // Shown again from the editor's settings, as the city settings choose it.
    editorInput.settings.settlementGroup = "hamlet";
    ui.syncSettlementGroup();
    expect(group.value).toBe("hamlet");
    expect(field("wall").disabled).toBe(true);
    // A mining town is built with its facilities, whatever the building generation picked (ce-meshless-mining-town.md).
    pick("mining_town");
    expect(field("mode").disabled).toBe(true);
    expect((field("mode") as HTMLSelectElement).value).toBe("medieval-facilities");
    pick("town");
    expect(field("mode").disabled).toBe(false);
  });
  it("generates a city as the settlement group chosen, unwalled when the group has no wall", async () => {
    const editorInput: VectorEditorGenerationInput = {
      seed: "monastery",
      settings: {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(600),
        historicalPeriod: "lateMedieval" as const,
        settlementGroup: "monastery"
      },
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    };
    editorInput.settings.config.features.walls = true;
    mount(createVectorDocument(), undefined, editorInput);
    expect(field("settlementGroup").value).toBe("monastery");
    click("city");
    await vi.waitFor(() => expect(history.index).toBe(1), { timeout: 120000 });
    const doc = history.document;
    expect(doc.context.settlementGroup).toBe("monastery");
    expect(doc.context.requestedSettings?.settlementGroup).toBe("monastery");
    expect(doc.generation!.settings.wall).toBe("none");
    expect(Object.values(doc.paths).some(p => p.role === "wall")).toBe(false);
    expect(validateVectorDocument(doc)).toEqual([]);
  }, 120000);
  it("auto-adjusts and clamps target population for fort (max 1000) and burgage-village (max 2000)", () => {
    const editorInput: VectorEditorGenerationInput = {
      seed: "pop-cap",
      settings: {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(5000)
      },
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    };
    mount(createVectorDocument(), undefined, editorInput);
    const pop = field("population") as HTMLInputElement;
    const change = (key: string, value: string) => {
      field(key).value = value;
      field(key).dispatchEvent(new Event("change", { bubbles: true }));
    };
    expect(pop.value).toBe("5000");

    change("settlementGroup", "fort");
    expect(pop.value).toBe("350");
    expect(pop.max).toBe("1000");
    expect(editorInput.settings.population?.targetPopulation).toBe(350);

    change("population", "1500");
    expect(pop.value).toBe("1000");
    expect(editorInput.settings.population?.targetPopulation).toBe(1000);

    change("settlementGroup", "city");
    expect(pop.max).toBe("");
    change("population", "5000");
    expect(pop.value).toBe("5000");

    change("plotFabric", "burgage-village");
    expect(pop.value).toBe("800");
    expect(pop.max).toBe("2000");
    expect(editorInput.settings.population?.targetPopulation).toBe(800);

    change("population", "3500");
    expect(pop.value).toBe("2000");
    expect(editorInput.settings.population?.targetPopulation).toBe(2000);
  });

  it("offers the plot patterns of the culture area picked, and takes back the last one of each", () => {
    const editorInput: VectorEditorGenerationInput = {
      seed: "plot-region",
      settings: { ...defaultGenerationSettings(), plotFabric: "burgage", population: defaultPopulationSettings(20000) },
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    };
    mount(createVectorDocument(), undefined, editorInput);
    const fabric = field("plotFabric") as unknown as HTMLSelectElement,
      offered = () => [...fabric.options].map(o => o.value),
      pick = (region: string) => {
        field("plotRegion").value = region;
        field("plotRegion").dispatchEvent(new Event("change", { bubbles: true }));
      };
    expect(field("plotRegion").value).toBe("europe");
    expect(offered()).toHaveLength(8);
    expect(offered().some(v => v.startsWith("jp-"))).toBe(false);

    pick("japan");
    expect(offered()).toEqual([
      "jp-clustered-village",
      "jp-moated-village",
      "jp-road-town",
      "jp-castle-town",
      "jp-strip-town",
      "jp-temple-town",
      "jp-enclosed-town",
      "jp-capital-town"
    ]);
    expect(editorInput.settings.plotFabric).toBe("jp-strip-town");
    expect(field("wall").disabled).toBe(true);
    expect(field("population").value).toBe("15000");

    pick("europe");
    expect(fabric.value).toBe("burgage");
    expect(editorInput.settings.plotFabric).toBe("burgage");
    expect(field("wall").disabled).toBe(false);
  });

  it("offers no wall to an FMG burg of a Japanese culture, on European plots too", () => {
    const descriptor = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
    for (const [tradition, off] of [
      ["japanese", true],
      ["latinWest", false]
    ] as const) {
      descriptor.civilization = { ...descriptor.civilization!, tradition };
      mount(createVectorDocument(), descriptor, {
        seed: "japanese-burg",
        settings: {
          ...defaultGenerationSettings(),
          settlementGroup: "city",
          plotFabric: "compact-medium",
          population: defaultPopulationSettings(5000),
          descriptor
        },
        frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
      });
      expect(field("wall").disabled, tradition).toBe(off);
      panel.replaceChildren();
    }
  });

  it("switches between Settlement and Terrain generation mode and generates a valid Terrain document (Phase T4)", async () => {
    const editorInput: VectorEditorGenerationInput = {
      seed: "ui-terrain-1",
      settings: {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(2000)
      },
      frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 }
    };
    mount(createVectorDocument(), undefined, editorInput);
    const change = (key: string, value: string) => {
      field(key).value = value;
      field(key).dispatchEvent(new Event("change", { bubbles: true }));
    };
    const primaryBtn = root.querySelector<HTMLButtonElement>('[data-generation-action="city"]')!;
    const skeletonBtn = root.querySelector<HTMLButtonElement>('[data-generation-action="generate"]')!;
    const developBtn = root.querySelector<HTMLButtonElement>('[data-generation-action="develop"]')!;

    expect(field("generationMode").value).toBe("settlement");
    expect(field("settlementGroup").parentElement!.hidden).toBe(false);
    expect(field("terrainType").parentElement!.hidden).toBe(true);
    expect(developBtn.disabled).toBe(false);

    change("generationMode", "terrain");
    expect(editorInput.settings.mode).toBe("terrain");
    expect(primaryBtn.dataset.generationMode).toBe("terrain");
    expect(primaryBtn.textContent).toBe("Generate terrain");
    expect(field("settlementGroup").parentElement!.hidden).toBe(true);
    expect(field("population").parentElement!.hidden).toBe(true);
    expect(field("plotFabric").parentElement!.hidden).toBe(true);
    expect(field("terrainType").parentElement!.hidden).toBe(false);
    expect(field("terrainReliefClass").parentElement!.hidden).toBe(false);
    expect(skeletonBtn.disabled).toBe(true);
    expect(developBtn.disabled).toBe(true);

    change("terrainType", "omega-meander");
    change("terrainReliefClass", "mountain");
    expect(editorInput.settings.terrainGeneration).toEqual({
      archetype: "omega-meander",
      reliefClass: "mountain"
    });

    fill("seed", "ui-terrain-omega");
    click("city");
    await vi.waitFor(() => expect(history.index).toBe(1), { timeout: 60000 });
    const doc = history.document;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.context.terrainSummary?.archetype).toBe("omega-meander");
    expect(doc.context.terrainSummary?.reliefClass).toBe("mountain");
    expect(doc.urban).toBeUndefined();
    expect(doc.site?.domain).toEqual([]);

    change("generationMode", "settlement");
    expect(editorInput.settings.mode).toBeUndefined();
    expect(primaryBtn.textContent).toBe("Generate city");
    expect(field("settlementGroup").parentElement!.hidden).toBe(false);
    expect(field("terrainType").parentElement!.hidden).toBe(true);
    expect(developBtn.disabled).toBe(false);
  }, 60000);
});
