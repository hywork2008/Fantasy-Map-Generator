import { describe, expect, it } from "vitest";
import type { MilitaryUnit } from "../types/models";
import { Military } from "./military-generator";
import { TECHNOLOGY_DEFINITION_BY_ID } from "./technologyDefinitions";
import {
  AVIATION_TECHNOLOGY_GATES,
  listMilitaryTechnologyUnlocks,
  listTechnologyUnlocks,
  registerTechnologyUnlockProvider
} from "./technologyUnlocks";

const defaults = Military.getDefaultOptions();

describe("listMilitaryTechnologyUnlocks", () => {
  const unlocks = listMilitaryTechnologyUnlocks(defaults);

  it("shows firearms unlocked by mass firearm production", () => {
    expect(unlocks).toContainEqual(
      expect.objectContaining({ technologyId: "massFirearms", minimum: "demonstrated", label: "musketeers" })
    );
  });

  it("lists aviation under every composite gate", () => {
    const aviation = unlocks.filter(unlock => unlock.label === "aviation");
    expect(aviation.map(({ technologyId, minimum }) => ({ id: technologyId, minimum }))).toEqual(
      AVIATION_TECHNOLOGY_GATES
    );
  });

  it("names only defined technologies", () => {
    expect(unlocks.filter(unlock => !TECHNOLOGY_DEFINITION_BY_ID.has(unlock.technologyId))).toEqual([]);
  });

  it("skips disabled units", () => {
    const disabled = defaults.map((unit): MilitaryUnit => ({ ...unit, enabled: false }));
    expect(listMilitaryTechnologyUnlocks(disabled)).toEqual([]);
  });
});

describe("registerTechnologyUnlockProvider", () => {
  it("adds a provider's rows until it is unregistered", () => {
    const row = { technologyId: "distillation", minimum: "known", kind: "good", label: "Liquor" } as const;
    const unregister = registerTechnologyUnlockProvider(() => [row]);
    expect(listTechnologyUnlocks([])).toEqual([row]);
    unregister();
    expect(listTechnologyUnlocks([])).toEqual([]);
  });
});
