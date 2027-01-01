import { describe, expect, it } from "vitest";
import fixture from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { vectorTerrainRequest } from "@/city-editor/generators/vector/generation/editorCity";
import type { VectorEditorGenerationInput } from "@/city-editor/generators/vector/generation/editorInput";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { vectorLandscapeClimate } from "@/city-editor/generators/vector/generation/forest";
import { vectorHousingCulture } from "@/city-editor/generators/vector/generation/housingCulture";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { VectorDocumentHistory } from "@/city-editor/generators/vector/history";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { settingText } from "./citySettings/settingFields";
import { type SettingTabs, TERRAIN_KEYS, WALL_CASTLE_KEYS } from "./citySettings/settingTabs";
import { createVectorCitySettingsPanel } from "./VectorCitySettingsPanel";

const mount = (descriptor?: BurgSiteDescriptor, tabs?: SettingTabs) => {
  const root = document.createElement("div"),
    panel = document.createElement("div");
  root.append(panel);
  document.body.append(root);
  const input: VectorEditorGenerationInput = {
      seed: "settings",
      settings: {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(3000),
        ...(descriptor ? { descriptor } : {})
      },
      frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 }
    },
    history = new VectorDocumentHistory(createVectorDocument()),
    scope = new EditorLifetime(root);
  let changes = 0;
  const panelApi = createVectorCitySettingsPanel(
    scope,
    panel,
    input,
    () => history.document,
    (doc, label) => history.commit(doc, label),
    () => changes++,
    { tabs }
  );
  const field = <T extends HTMLElement>(key: string) => panel.querySelector<T>(`[data-city-setting="${key}"]`)!;
  const pick = (key: string, value: string) => {
    const element = field<HTMLSelectElement | HTMLInputElement>(key);
    if (element instanceof HTMLInputElement && element.type === "checkbox") element.checked = value === "true";
    else element.value = value;
    element.dispatchEvent(new Event("change"));
  };
  return {
    panel,
    input,
    history,
    field,
    pick,
    refresh: () => panelApi.refresh(),
    changes: () => changes,
    dispose: () => scope.dispose()
  };
};

describe("meshless city settings without the mesh editor", () => {
  it("sets the coast, port and walls on the generation input that Generate city reads", () => {
    const ui = mount();
    try {
      ui.pick("coast", "bay");
      ui.pick("portCoast", "true");
      ui.pick("walls", "true");
      ui.pick("wallShape", "round");
      ui.pick("historicalPeriod", "lateMedieval");
      ui.pick("landCover", "natural");
      expect(ui.input.settings.config.coast).toBe("bay");
      expect(ui.input.settings.config.features.port).toBe(true);
      expect(ui.input.settings.config.features.walls).toBe(true);
      expect(ui.input.settings.wallShape).toBe("round");
      expect(ui.input.settings.landCover).toEqual({ version: 1, kind: "natural" });
      expect(ui.changes()).toBe(6);
      const doc = vectorInputFromEditor(ui.input);
      expect(doc.context.historicalPeriod).toBe("lateMedieval");
      expect(doc.context.requestedSettings?.config.coast).toBe("bay");
      expect(doc.site?.water.length).toBeGreaterThan(0);
    } finally {
      ui.dispose();
    }
  });

  it("toggles the port of the coast and of each river apart", () => {
    const ui = mount();
    try {
      ui.pick("coast", "straight");
      ui.pick("river1", "");
      ui.pick("portCoast", "true");
      expect(ui.input.settings.config.ports?.coast).toBe(true);
      expect(ui.input.settings.config.features.port).toBe(true);
      // A river's port is set once the river is there.
      expect(ui.field<HTMLInputElement>("portRiver1").disabled).toBe(true);
      ui.pick("river1", "toCoast");
      ui.pick("portRiver1", "true");
      ui.pick("portCoast", "false");
      expect(ui.input.settings.config.ports).toEqual({ coast: false, rivers: [true, false] });
      expect(ui.input.settings.config.features.port).toBe(true);
      expect(vectorInputFromEditor(ui.input).site?.descriptor?.burg.portWaters).toEqual({ sea: false, riverIds: [1] });
      // The toggle of a water that is gone keeps its choice, but the town has no port.
      ui.pick("river1", "");
      expect(ui.input.settings.config.ports?.rivers[0]).toBe(true);
      expect(ui.input.settings.config.features.port).toBe(false);
    } finally {
      ui.dispose();
    }
  });

  it("applies the housing culture to the open city and keeps it for the next one", () => {
    const ui = mount();
    try {
      ui.pick("housingCulture", "stone-upland");
      expect(vectorHousingCulture(ui.history.document)).toBe("stone-upland");
      expect(vectorHousingCulture(vectorInputFromEditor(ui.input))).toBe("stone-upland");
      ui.pick("housingCulture", "");
      expect(vectorHousingCulture(ui.history.document)).toBeUndefined();
    } finally {
      ui.dispose();
    }
  });

  it("redraws the open city's trees in the chosen regional flora and keeps it for the next one", () => {
    const ui = mount();
    try {
      ui.pick("vegetation", "japanScenic");
      expect(vectorLandscapeClimate(ui.history.document).vegetation).toBe("japanScenic");
      expect(vectorLandscapeClimate(vectorInputFromEditor(ui.input)).vegetation).toBe("japanScenic");
      const { source } = vectorTerrainRequest(ui.input, { seed: "flora" });
      expect(vectorLandscapeClimate(source).vegetation).toBe("japanScenic");
      ui.pick("vegetation", "");
      expect(vectorLandscapeClimate(ui.history.document)).not.toHaveProperty("vegetation");
    } finally {
      ui.dispose();
    }
  });

  it("draws the generated houses in the chosen culture", () => {
    const ui = mount();
    try {
      for (const culture of ["stone-upland", "mediterranean"]) {
        ui.pick("housingCulture", culture);
        const doc = generateVectorUrban(
            generateVectorSkeleton(vectorInputFromEditor(ui.input), { ...DEFAULT_VECTOR_GENERATION, seed: "settings" })
              .document,
            { ...DEFAULT_VECTOR_URBAN, population: 3000 }
          ),
          houses = vectorRenderData(doc, "housing").surfaces.find(s => s.houses?.appearance)!.houses!;
        expect(new Set(houses.appearance!.map(a => a?.profileId))).toEqual(new Set([culture]));
      }
    } finally {
      ui.dispose();
    }
  });

  it("restyles a generated city's houses in place, without regenerating it", () => {
    const ui = mount();
    try {
      const city = generateVectorUrban(
        generateVectorSkeleton(vectorInputFromEditor(ui.input), { ...DEFAULT_VECTOR_GENERATION, seed: "settings" })
          .document,
        { ...DEFAULT_VECTOR_URBAN, population: 3000 }
      );
      ui.history.commit(city, "generate");
      for (const culture of ["stone-upland", "mediterranean"]) {
        // Committing validates the city: the culture is not part of what the generation owns.
        ui.pick("housingCulture", culture);
        const doc = ui.history.document;
        expect(doc.fabric).toEqual(city.fabric);
        const houses = vectorRenderData(doc, "housing").surfaces.find(s => s.houses?.appearance)!.houses!;
        expect(new Set(houses.appearance!.map(a => a?.profileId))).toEqual(new Set([culture]));
      }
    } finally {
      ui.dispose();
    }
  });

  it("sets the mesh editor's housing climate, wall finish, biome and building heights (P9j-3)", () => {
    const ui = mount();
    try {
      const city = generateVectorUrban(
        generateVectorSkeleton(vectorInputFromEditor(ui.input), { ...DEFAULT_VECTOR_GENERATION, seed: "settings" })
          .document,
        { ...DEFAULT_VECTOR_URBAN, population: 3000 }
      );
      ui.history.commit(city, "generate");
      // The wall finish restyles the open city's houses at once, as the housing culture does.
      ui.pick("buildingWallFinish", "brick");
      const houses = vectorRenderData(ui.history.document, "housing").surfaces.find(s => s.houses?.appearance)!.houses!;
      expect(new Set(houses.appearance!.map(a => a?.wallFinish))).toEqual(new Set(["brick"]));
      expect(ui.history.document.fabric).toEqual(city.fabric);
      ui.pick("buildingAppearanceClimate", "arid");
      expect(ui.history.document.context.requestedSettings?.buildingAppearanceClimate).toBe("arid");
      // The biome and the heights are read on the next generation.
      ui.pick("biome", "hotDesert");
      expect(ui.input.settings.biomeKey).toBe("hotDesert");
      ui.pick("buildingHeights", "uniform");
      expect(ui.input.settings.buildingHeightPolicy).toBeUndefined();
      ui.pick("buildingHeights", "varied");
      expect(ui.input.settings.buildingHeightPolicy).toBeDefined();
      const storeys = ui
        .field<HTMLFieldSetElement>("buildingHeights")
        .ownerDocument.querySelector<HTMLInputElement>(".ce-city-height-storeys")!;
      storeys.value = "3";
      storeys.dispatchEvent(new Event("change"));
      expect(ui.input.settings.buildingHeightLimit).toEqual({ maxStoreys: 3 });
    } finally {
      ui.dispose();
    }
  });

  it("sets the castle's siting for Generate city and restyles the open castle at once (P9h-1)", () => {
    const ui = mount();
    try {
      expect(ui.field<HTMLSelectElement>("castlePlacementMode").disabled).toBe(true);
      expect(ui.field<HTMLSelectElement>("castleSiteTerrain").disabled).toBe(true);
      expect(ui.field<HTMLSelectElement>("castleApproachMode").disabled).toBe(true);
      ui.pick("citadel", "true");
      ui.pick("walls", "true");
      ui.pick("castlePlacementMode", "detached");
      ui.pick("castleSiteTerrain", "cliff-crag");
      ui.pick("castleApproachMode", "crag-viaduct");
      ui.pick("castleSize", "small");
      ui.pick("castleMoat", "true");
      expect(ui.input.settings.castle).toMatchObject({
        placementMode: "detached",
        siteTerrain: "cliff-crag",
        approachMode: "crag-viaduct",
        size: "small"
      });
      expect(ui.input.settings.moats?.castle).toBe(true);
      // An approach the site terrain cannot carry is not offered (fort approach consistency §5.1, §12 decision 2).
      const offered = () =>
        [...ui.field<HTMLSelectElement>("castleApproachMode").options].filter(o => !o.disabled).map(o => o.value);
      expect(offered()).not.toContain("barbican-flat");
      ui.pick("castleSiteTerrain", "natural");
      expect(offered()).not.toContain("crag-viaduct");
      expect(offered()).not.toContain("graded-ramp");
      ui.pick("castleMoat", "false");
      expect(offered()).toContain("barbican-flat");
      ui.pick("castlePlacementMode", "auto");
      ui.pick("castleSiteTerrain", "auto");
      ui.pick("castleApproachMode", "auto");
      ui.pick("castleMoat", "false");
      const skeleton = generateVectorSkeleton(vectorInputFromEditor(ui.input), {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "k2",
        wall: "ellipse",
        castle: { position: "auto", size: "auto" }
      }).document;
      ui.history.commit(skeleton, "generate");
      ui.pick("castleStyle", "motte-bailey");
      expect(ui.input.settings.castle?.style).toBe("motte-bailey");
      expect(ui.history.document.generation!.settings.castle!.style).toBe("motte-bailey");
      expect(ui.history.document.environment!.relief!.earthworks.some(w => w.kind === "mound")).toBe(true);
    } finally {
      ui.dispose();
    }
  });

  it("keeps the wall settings' hints while they are in use, and says why when they are not", () => {
    const ui = mount();
    try {
      const hint = (key: string) => ui.field<HTMLElement>(key).title,
        keys = ["walls", "walledAreaShare", "wallTowerSpacing"];
      const inUse = keys.map(hint);
      expect(inUse.every(Boolean)).toBe(true);
      ui.pick("settlementGroup", "hamlet");
      expect(new Set(keys.map(hint)).size).toBe(1);
      ui.pick("settlementGroup", "city");
      expect(keys.map(hint)).toEqual(inUse);
    } finally {
      ui.dispose();
    }
  });

  it("chooses the settlement group and turns off what the group does not use (burg-group plan §4.3)", () => {
    const ui = mount();
    try {
      ui.pick("walls", "true");
      expect(ui.field<HTMLSelectElement>("settlementGroup").value).toBe("auto");
      expect(ui.field<HTMLInputElement>("wallShape").disabled).toBe(false);
      ui.pick("settlementGroup", "trading_post");
      expect(ui.input.settings.settlementGroup).toBe("trading_post");
      expect(ui.field<HTMLInputElement>("walls").disabled).toBe(true);
      expect(ui.field<HTMLInputElement>("wallShape").disabled).toBe(true);
      // A trading post's own engine lays no plaza, parish church or shanty (G4).
      for (const key of ["plaza", "temple", "shanty"]) expect(ui.field<HTMLInputElement>(key).disabled).toBe(true);
      // A fort is its castle: the castle settings are read, the citadel flag is not.
      ui.pick("citadel", "false");
      ui.pick("settlementGroup", "fort");
      expect(ui.field<HTMLSelectElement>("castlePlacementMode").disabled).toBe(false);
      expect(ui.field<HTMLInputElement>("citadel").disabled).toBe(true);
      expect(ui.field<HTMLInputElement>("wallShape").disabled).toBe(true);
      ui.pick("settlementGroup", "town");
      expect(ui.field<HTMLSelectElement>("castlePlacementMode").disabled).toBe(true);
      expect(ui.field<HTMLInputElement>("citadel").disabled).toBe(false);
      expect(ui.field<HTMLInputElement>("wallShape").disabled).toBe(false);
      ui.pick("settlementGroup", "auto");
      expect(ui.input.settings.settlementGroup).toBeUndefined();
    } finally {
      ui.dispose();
    }
  });

  it("enables fortTerrain and Relief scale only for fort settlements and supports FMG-linked forts (Phase T5)", () => {
    const ui = mount();
    try {
      const fortSelect = ui.field<HTMLSelectElement>("fortTerrain");
      const reliefInput = ui.field<HTMLInputElement>("elevationRelief");
      expect(fortSelect.options).toHaveLength(14);
      expect(fortSelect.disabled).toBe(true);
      expect(fortSelect.value).toBe("auto");
      expect(reliefInput.disabled).toBe(true);

      // Selecting `fort` unlocks `fortTerrain` and `elevationRelief` even when `elevationPreset === "flat"`.
      ui.pick("settlementGroup", "fort");
      expect(fortSelect.disabled).toBe(false);
      expect(reliefInput.disabled).toBe(false);

      ui.pick("fortTerrain", "spur-fort");
      expect(ui.input.settings.fortTerrain).toBe("spur-fort");

      ui.pick("elevationRelief", "3");
      expect(ui.input.settings.elevationRelief).toBe(3);

      // The stronghold's relief class (steep-stronghold §13) goes with the stronghold terrain, and the rise the last
      // generation built is shown under `Relief scale`, with the cap where it held.
      const reliefClass = ui.field<HTMLSelectElement>("fortRelief");
      expect(reliefClass.disabled).toBe(false);
      ui.pick("fortRelief", "mountain");
      expect(ui.input.settings.fortRelief).toBe("mountain");
      // Natural ground is taken as it lies: no landform or platform is raised for the castle.
      const unused = ["castleSiteTerrain", "castleGround", "castleGroundRise"].map(key =>
        ui.field<HTMLSelectElement>(key)
      );
      expect(unused.map(c => c.disabled && !!c.title)).toEqual([true, true, true]);
      expect(ui.field<HTMLSelectElement>("castleApproachMode").disabled).toBe(false);
      const built = structuredClone(ui.history.document);
      built.context.fortStronghold = {
        reliefClass: "mountain",
        archetype: "spur-fort",
        castleRiseMeters: 320,
        askedRiseMeters: 690.4
      };
      ui.history.commit(built, "generate");
      ui.pick("fortRelief", "auto");
      expect(ui.input.settings.fortRelief).toBeUndefined();
      const note = reliefInput.parentElement!.querySelector<HTMLElement>("[data-fort-relief-rise]")!;
      expect(note.hidden).toBe(false);
      expect(note.textContent).toContain("320");
      expect(note.textContent).toContain("690");

      // `fortTerrain: "off"` with flat preset disables `elevationRelief`.
      ui.pick("fortTerrain", "off");
      expect(ui.input.settings.fortTerrain).toBe("off");
      expect(unused.map(c => c.disabled || !!c.title)).toEqual([false, false, false]);
      expect(reliefInput.disabled).toBe(true);
      expect(reliefClass.disabled).toBe(true);

      // Explicit landform template overrides `fortTerrain: "auto"`, disabling `elevationRelief`, while explicit archetype re-enables it.
      ui.pick("fortTerrain", "auto");
      expect(ui.input.settings.fortTerrain).toBeUndefined();
      expect(reliefInput.disabled).toBe(false);
      ui.pick("landform", "crag");
      expect(reliefInput.disabled).toBe(true);
      ui.pick("fortTerrain", "ridge-crest");
      expect(reliefInput.disabled).toBe(false);
    } finally {
      ui.dispose();
    }

    // FMG-linked fort keeps `elevationPreset`/`landform` disabled while keeping `fortTerrain` and `elevationRelief` active.
    const linkedDescriptor = {
      ...(fixture.descriptor as unknown as BurgSiteDescriptor),
      burg: { ...(fixture.descriptor as unknown as BurgSiteDescriptor).burg, group: "fort" }
    };
    const linkedUi = mount(linkedDescriptor);
    try {
      expect(linkedUi.field<HTMLSelectElement>("elevationPreset").disabled).toBe(true);
      expect(linkedUi.field<HTMLSelectElement>("landform").disabled).toBe(true);
      expect(linkedUi.field<HTMLSelectElement>("fortTerrain").disabled).toBe(false);
      expect(linkedUi.field<HTMLInputElement>("elevationRelief").disabled).toBe(false);
      // The map's own heights are not drawn by a relief class.
      expect(linkedUi.field<HTMLSelectElement>("fortRelief").disabled).toBe(true);
    } finally {
      linkedUi.dispose();
    }
  });

  it("shares the land by a slider and a pattern, and takes the older forest modes along", () => {
    const ui = mount(),
      shown = (key: string) => !ui.field<HTMLElement>(key).closest("label")!.hidden;
    try {
      ui.input.settings.forestSettings = { version: 1, mode: "surroundings", density: "sparse" };
      ui.refresh();
      expect(ui.field<HTMLSelectElement>("landCover").value).toBe("mixed");
      expect(ui.field<HTMLInputElement>("farmland").value).toBe("0");
      ui.pick("farmland", "70");
      expect(ui.input.settings.landCover).toEqual({ version: 1, kind: "mixed", farmland: 70 });
      expect(ui.input.settings.forestSettings).toBeUndefined();
      expect(ui.input.settings.forestDensity).toBe("sparse");
      expect(ui.field<HTMLInputElement>("farmlandAuto").checked).toBe(false);
      ui.pick("farmlandAuto", "true");
      expect(ui.input.settings.landCover).toEqual({ version: 1, kind: "mixed" });
      ui.panel.querySelector<HTMLButtonElement>('[data-land-cover-end="100"]')!.click();
      expect(ui.input.settings.landCover?.farmland).toBe(100);
      expect(shown("woodRiver")).toBe(false);
      ui.pick("woodPattern", "riverside");
      ui.pick("woodPattern", "custom");
      expect(shown("woodRiver")).toBe(true);
      // One's own pattern starts from the one before it.
      expect(ui.field<HTMLInputElement>("woodRiver").value).toBe("75");
      ui.pick("woodRiver", "20");
      expect(ui.input.settings.landCover).toMatchObject({ farmland: 100, pattern: "custom", weights: { river: 20 } });
      ui.pick("landCover", "natural");
      expect([shown("farmland"), shown("woodPattern"), shown("woodRiver")]).toEqual([false, false, false]);
      ui.pick("landCover", "auto");
      expect(ui.input.settings.landCover).toBeUndefined();
    } finally {
      ui.dispose();
    }
  });

  it("leaves a fort its natural woods until the land is asked for", () => {
    const ui = mount();
    try {
      ui.pick("settlementGroup", "fort");
      ui.pick("forestDensity", "dense");
      expect(ui.input.settings.forestDensity).toBe("dense");
      const forestOf = () => vectorTerrainRequest(ui.input, { seed: "fort" }).task.settings.forestSettings;
      expect(forestOf()).toEqual({ density: "dense" });
      ui.pick("farmland", "60");
      expect(forestOf()).toEqual({ version: 1, mode: "legacy", density: "dense" });
    } finally {
      ui.dispose();
    }
  });

  it("enables 7 Terrain-mode controls, Relief scale, and forest in Terrain mode, hiding Settlement terrain controls (Phase T4)", () => {
    const ui = mount();
    try {
      const archetype = ui.field<HTMLSelectElement>("terrainArchetype");
      const reliefClass = ui.field<HTMLSelectElement>("terrainReliefClass");
      const waterPreset = ui.field<HTMLSelectElement>("terrainWaterPreset");
      const meander = ui.field<HTMLInputElement>("terrainMeanderStrength");
      const riverWidth = ui.field<HTMLInputElement>("terrainRiverWidthScale");
      const erosion = ui.field<HTMLInputElement>("terrainErosionStrength");
      const rotation = ui.field<HTMLInputElement>("terrainRotation");
      const reliefScale = ui.field<HTMLInputElement>("elevationRelief");
      const coast = ui.field<HTMLSelectElement>("coast");
      const elevationPreset = ui.field<HTMLSelectElement>("elevationPreset");
      const walls = ui.field<HTMLInputElement>("walls");
      const landCover = ui.field<HTMLSelectElement>("landCover");

      expect(archetype.disabled).toBe(true);
      expect(archetype.parentElement!.hidden).toBe(true);
      expect(coast.parentElement!.hidden).toBe(false);

      ui.input.settings.mode = "terrain";
      ui.refresh();

      for (const el of [
        archetype,
        reliefClass,
        waterPreset,
        meander,
        riverWidth,
        erosion,
        rotation,
        reliefScale,
        landCover
      ]) {
        expect(el.disabled).toBe(false);
      }
      expect(archetype.parentElement!.hidden).toBe(false);
      expect(coast.parentElement!.hidden).toBe(true);
      expect(coast.disabled).toBe(true);
      expect(elevationPreset.parentElement!.hidden).toBe(true);
      expect(walls.disabled).toBe(true);
      expect(landCover.value).toBe("auto");
      expect(ui.field<HTMLElement>("farmland").closest("label")!.hidden).toBe(true);

      ui.pick("terrainArchetype", "coastal-pass");
      ui.pick("terrainReliefClass", "upland");
      ui.pick("terrainWaterPreset", "coast");
      ui.pick("terrainMeanderStrength", "0.8");
      ui.pick("terrainRiverWidthScale", "1.4");
      ui.pick("terrainErosionStrength", "0.7");
      ui.pick("terrainRotation", "90");

      expect(ui.input.settings.terrainGeneration).toEqual({
        archetype: "coastal-pass",
        reliefClass: "upland",
        waterPreset: "coast",
        meanderStrength: 0.8,
        riverWidthScale: 1.4,
        erosionStrength: 0.7,
        rotationDegrees: 90
      });

      delete ui.input.settings.mode;
      ui.refresh();
      expect(archetype.disabled).toBe(true);
      expect(archetype.parentElement!.hidden).toBe(true);
      expect(coast.parentElement!.hidden).toBe(false);
      expect(coast.disabled).toBe(false);
      expect(walls.disabled).toBe(false);
    } finally {
      ui.dispose();
    }
  });

  it("puts every castle and wall setting in the Walls tab, and names only settings that exist", () => {
    const tabs: SettingTabs = {
      basic: document.createElement("div"),
      terrain: document.createElement("div"),
      walls: document.createElement("div")
    };
    const ui = mount(undefined, tabs);
    try {
      const keysOf = (tab: HTMLElement) =>
        [...tab.querySelectorAll<HTMLElement>("[data-city-setting]")].map(element => element.dataset.citySetting!);
      expect(keysOf(tabs.walls).sort()).toEqual([...WALL_CASTLE_KEYS].sort());
      expect(keysOf(tabs.terrain).sort()).toEqual([...TERRAIN_KEYS].sort());
      expect(keysOf(tabs.basic).filter(key => /^(castle|wall|citadel)/.test(key))).toEqual([]);
    } finally {
      ui.dispose();
    }
  });

  it("gives every setting its own hint back when Terrain mode is left", () => {
    const linked = fixture.descriptor as unknown as BurgSiteDescriptor;
    for (const descriptor of [undefined, linked]) {
      const ui = mount(descriptor);
      try {
        const states = () =>
          [...ui.panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")].map(element => [
            element.dataset.citySetting ?? element.className,
            element.title,
            element.disabled
          ]);
        const before = states(),
          bearings = ui.field("approachBearings").title,
          commerce = ui.field("approachCommerce").title;
        // The first sync already keeps the hints the controls were made with.
        expect(bearings).toBe(settingText("approachBearingsHint"));
        expect(commerce).toBe(settingText("approachCommerceHint"));
        ui.input.settings.mode = "terrain";
        ui.refresh();
        expect(ui.field("coast").title).toBe(settingText("terrainModeUnused"));
        expect(ui.field("terrainRotation").title).toBe(settingText("terrainRotationHint"));
        delete ui.input.settings.mode;
        ui.refresh();
        expect(states()).toEqual(before);
      } finally {
        ui.dispose();
      }
    }
  });
});
