import { afterEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import { generationRequestStore } from "@/state/generationRequestStore";
import { readStoredOption, removeStoredOption } from "@/state/optionLocks";
import { lock } from "@/ui/helpers/domUtils";
import { setConflictAutonomy, setRequestedMapSetting } from "./simulationSettings";

describe("live map fields and the request (docs/plan/options-three-sections.md §6 2., K5c)", () => {
  const initial = generationRequestStore.getInitialState();
  afterEach(() => {
    generationRequestStore.setState({
      warFrequency: initial.warFrequency,
      conflictAutonomy: initial.conflictAutonomy,
      emblemShape: initial.emblemShape
    });
    for (const key of ["warFrequency", "emblemShape"]) removeStoredOption(key);
  });

  it("writes an unlocked value to the map only", () => {
    setRequestedMapSetting("warFrequency", 2.5);
    setConflictAutonomy("peace");
    expect(worldContext.options.warFrequency).toBe(2.5);
    expect(worldContext.options.conflictAutonomy).toBe("peace");
    expect(generationRequestStore.getState().warFrequency).toBe(initial.warFrequency);
    expect(generationRequestStore.getState().conflictAutonomy).toBe(initial.conflictAutonomy);
    expect(readStoredOption("warFrequency")).toBeNull();
  });

  it("makes the request follow a value the field locks or finds locked", () => {
    setRequestedMapSetting("warFrequency", 3, true);
    expect(readStoredOption("warFrequency")).toBe("3");
    expect(generationRequestStore.getState().warFrequency).toBe(3);

    setRequestedMapSetting("warFrequency", 1.5);
    expect(readStoredOption("warFrequency")).toBe("1.5");
    expect(generationRequestStore.getState().warFrequency).toBe(1.5);
  });

  it("locks a map field at the shown value and the request takes it", () => {
    lock("emblemShape", "heater");
    expect(readStoredOption("emblemShape")).toBe("heater");
    expect(generationRequestStore.getState().emblemShape).toBe("heater");
  });
});
