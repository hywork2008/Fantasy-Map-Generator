import { afterEach, describe, expect, it } from "vitest";
import i18n, { CATALOG_FILES, changeLanguage, LANGUAGE_STORAGE_KEY } from "./index";

afterEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("en");
  document.documentElement.lang = "en";
});

describe("internationalization", () => {
  it("switches to Japanese and persists the selection", async () => {
    await changeLanguage("ja");

    expect(i18n.language).toBe("ja");
    expect(document.documentElement.lang).toBe("ja");
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("ja");
    expect(i18n.t("uiSettings.language")).toBe("言語");
    expect(i18n.t("characters.dialogTitle", { name: "Ari" })).toBe("人物詳細：Ari");
    expect(i18n.t("economy.goods.names.Wood")).toBe("木材");
    expect(i18n.t("mapContextMenu.distanceFromHere")).toBe("ここからの距離");
    expect(i18n.t("campaignView.viewBattle")).toBe("この戦闘を3Dで見る");
    expect(i18n.t("mapContextMenu.distanceToHere")).toBe("ここまでの距離");
    expect(i18n.t("menu.layers")).toBe("レイヤー");
    expect(i18n.t("sticked.newMap")).toBe("新しい地図");
    expect(i18n.t("generation.settlementPattern")).toBe("集落パターン");
    expect(i18n.t("generationProgress.generateEntireMap")).toBe("地図をすべて生成");
    expect(i18n.t("generationProgress.stages.landscape.title")).toBe("地形の輪郭");
    expect(i18n.t("layersTab.names.toggleBiomes")).toBe("生物群系");
    expect(i18n.t("tools.edit")).toBe("編集");
    expect(i18n.t("dialogs.titles.advanceTime")).toBe("時間を進める");
    expect(i18n.t("dialogs.titles.cellInfo")).toBe("セル情報");
    expect(i18n.t("dialogs.chrome.closeAll")).toBe("すべてのダイアログを閉じる");
    expect(i18n.t("dialogs.regenerate.title", { feature: "国家" })).toBe("国家 を再生成");
    expect(i18n.t("extensions.titles.charactersOverview")).toBe("人物概要");
    expect(i18n.t("extensions.actions.economy-edit-goods.label")).toBe("産物");
    expect(i18n.t("extensions.titles.cropClimate")).toBe("作物気候案内");
  });

  it("keeps English and Japanese catalogs on the same keys", () => {
    const flatten = (value: unknown, prefix = ""): string[] => {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) =>
          flatten(nested, prefix ? `${prefix}.${key}` : key)
        );
      }
      return [prefix];
    };

    const englishKeys = flatten(i18n.getResourceBundle("en", "translation")).sort();
    const japaneseKeys = flatten(i18n.getResourceBundle("ja", "translation")).sort();
    expect(japaneseKeys).toEqual(englishKeys);
  });

  it("translates every English word of the FMG catalog into Japanese", () => {
    // Identifiers and syntax examples the user types as written, and author names, so Japanese keeps them in English.
    const typedAsWritten = new Set([
      "styleTab.controls.kiwiroo",
      "extensions.greatLibrary.knowledgeTip",
      "extensions.goodsDistribution.tagsPlaceholder",
      "extensions.goodsDistribution.paramTags",
      "extensions.goodsDistribution.paramShore",
      "extensions.goodsDistribution.paramType",
      "extensions.goodsDistribution.paramHabitats",
      "extensions.goodsDistribution.paramValue"
    ]);
    const flatten = (value: unknown, prefix = ""): [string, unknown][] =>
      value && typeof value === "object"
        ? Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) =>
            flatten(nested, prefix ? `${prefix}.${key}` : key)
          )
        : [[prefix, value]];
    const japanese = new Map(
      flatten({ ...CATALOG_FILES.ja.fmg, ...CATALOG_FILES.ja.dialogs, ...CATALOG_FILES.ja.messages })
    );
    const untranslated = flatten({ ...CATALOG_FILES.en.fmg, ...CATALOG_FILES.en.dialogs, ...CATALOG_FILES.en.messages })
      .filter(([key, value]) => typeof value === "string" && japanese.get(key) === value && !typedAsWritten.has(key))
      .filter(([, value]) => /[A-Za-z]{4,}/.test((value as string).replace(/\{\{[^}]*\}\}/g, "")))
      .map(([key]) => key);
    expect(untranslated).toEqual([]);
  });

  it("keeps each top-level section in one catalog file", () => {
    for (const files of Object.values(CATALOG_FILES)) {
      const sections = Object.values(files).flatMap(file => Object.keys(file));
      expect(sections.filter((section, index) => sections.indexOf(section) !== index)).toEqual([]);
    }
  });

  it("uses the requested default value for an untranslated key", () => {
    expect(i18n.t("missing.translation.key", { defaultValue: "English fallback" })).toBe("English fallback");
  });
});
