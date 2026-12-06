import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readStoredOption, writeStoredOption } from "@/state/optionLocks";
import { setTestSettings, testSettings } from "@/test-support/settings";
import { lock, unlock } from "@/ui/helpers/domUtils";
import { applyStoredOptions, changeCultureSet } from "./options";

describe("changeCultureSet options controller", () => {
  beforeEach(() => {
    localStorage.clear();
    setTestSettings({
      culturesSet: "world",
      maxWarDisparityRatio: 8,
      maxWarDisparityRatioEnabled: true
    });
  });

  afterEach(() => {
    localStorage.clear();
    unlock("maxWarDisparityRatio");
    unlock("maxWarDisparityRatioEnabled");
    unlock("dangerEnabled");
    setTestSettings({
      culturesSet: "world",
      maxWarDisparityRatio: 8,
      maxWarDisparityRatioEnabled: true,
      dangerEnabled: false
    });
  });

  it("disables maxWarDisparityRatioEnabled when switching to highFantasy while keeping ratio at 8", () => {
    setTestSettings({ culturesSet: "highFantasy" });
    changeCultureSet();
    expect(testSettings().maxWarDisparityRatioEnabled).toBe(false);
    expect(testSettings().maxWarDisparityRatio).toBe(8);
  });

  it("disables maxWarDisparityRatioEnabled when switching to darkFantasy while keeping ratio at 8", () => {
    setTestSettings({ culturesSet: "darkFantasy" });
    changeCultureSet();
    expect(testSettings().maxWarDisparityRatioEnabled).toBe(false);
    expect(testSettings().maxWarDisparityRatio).toBe(8);
  });

  it("re-enables maxWarDisparityRatioEnabled when switching back to world from fantasy if unlocked", () => {
    setTestSettings({ culturesSet: "highFantasy" });
    changeCultureSet();
    expect(testSettings().maxWarDisparityRatioEnabled).toBe(false);

    setTestSettings({ culturesSet: "world" });
    changeCultureSet();
    expect(testSettings().maxWarDisparityRatioEnabled).toBe(true);
    expect(testSettings().maxWarDisparityRatio).toBe(8);
  });

  it("does not overwrite maxWarDisparityRatioEnabled if locked by user", () => {
    setTestSettings({ maxWarDisparityRatioEnabled: true });
    lock("maxWarDisparityRatioEnabled");

    setTestSettings({ culturesSet: "highFantasy" });
    changeCultureSet();
    expect(testSettings().maxWarDisparityRatioEnabled).toBe(true);

    setTestSettings({ maxWarDisparityRatioEnabled: false });
    lock("maxWarDisparityRatioEnabled");
    setTestSettings({ culturesSet: "world" });
    changeCultureSet();
    expect(testSettings().maxWarDisparityRatioEnabled).toBe(false);
  });

  it("turns danger on for highFantasy when the checkbox is unlocked", () => {
    setTestSettings({ dangerEnabled: false, culturesSet: "highFantasy" });
    changeCultureSet();
    expect(testSettings().dangerEnabled).toBe(true);
    expect(readStoredOption("dangerEnabled")).toBeNull();
  });

  it("keeps a locked dangerEnabled choice when switching to highFantasy", () => {
    setTestSettings({ dangerEnabled: false, culturesSet: "highFantasy" });
    lock("dangerEnabled");
    changeCultureSet();
    expect(testSettings().dangerEnabled).toBe(false);
    expect(readStoredOption("dangerEnabled")).toBe("false");
  });
});

describe("applyStoredOptions dangerEnabled", () => {
  beforeEach(() => {
    localStorage.clear();
    setTestSettings({ dangerEnabled: false });
  });

  afterEach(() => {
    localStorage.clear();
    unlock("dangerEnabled");
    setTestSettings({ dangerEnabled: false });
  });

  it("restores a locked checkbox after reload", () => {
    writeStoredOption("dangerEnabled", "true");
    applyStoredOptions();
    expect(testSettings().dangerEnabled).toBe(true);
  });

  it("restores a locked-off checkbox as false", () => {
    writeStoredOption("dangerEnabled", "false");
    setTestSettings({ dangerEnabled: true });
    applyStoredOptions();
    expect(testSettings().dangerEnabled).toBe(false);
  });
});
