import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExtensionState } from "@/store/extensionState";
import { resetDistanceSession, setMapContextMenuState } from "@/store/mapContextMenuState";

const { triggerOpenRegionRosterBulkCreate } = vi.hoisted(() => ({
  triggerOpenRegionRosterBulkCreate: vi.fn()
}));

vi.mock("@/controllers/mapContextMenu", () => ({
  handleMapContextMenu: vi.fn(),
  setDistanceFromHere: vi.fn(),
  setDistanceToHere: vi.fn(),
  triggerOpenCampaignView: vi.fn(),
  triggerOpenCityEditor: vi.fn(),
  triggerOpenProvincesEditor: vi.fn(),
  triggerOpenRegionEditor: vi.fn(),
  triggerOpenRegionRosterBulkCreate
}));

vi.mock("react-i18next", async importOriginal => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key)
  })
}));

import { MapContextMenu } from "./MapContextMenu";

describe("MapContextMenu", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    triggerOpenRegionRosterBulkCreate.mockReset();
    resetDistanceSession();
    useExtensionState.setState({ enabledExtensions: { characters: true } });
  });

  afterEach(() => {
    resetDistanceSession();
    vi.unstubAllGlobals();
  });

  it("shows land border bulk create menu item when characters is enabled and fires trigger on click", () => {
    setMapContextMenuState({
      isOpen: true,
      clientX: 100,
      clientY: 100,
      mapX: 50,
      mapY: 50,
      targetCellId: 1,
      targetStateId: 1,
      targetStateName: "Kingdom A",
      targetTerritoryOrgId: "holding:11",
      targetTerritoryName: "Count Border",
      borderKind: "land",
      borderNeighborStates: [
        { stateId: 2, name: "Duchy B", relation: "Enemy", borderKind: "land", counterpartOrgIds: ["holding:12"] }
      ],
      coHolderHoldingIds: []
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => root.render(<MapContextMenu />));
      const button = Array.from(container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("mapContextMenu.bulkCreateRegionCharactersBorder")
      );
      expect(button).toBeDefined();
      expect(button!.textContent).toContain("Count Border");
      expect(button!.textContent).toContain("Duchy B");
      expect(button!.title).toContain("roster.regionContext.relations.Enemy");
      act(() => {
        button!.click();
      });
      expect(triggerOpenRegionRosterBulkCreate).toHaveBeenCalledTimes(1);
    } finally {
      act(() => root.unmount());
    }
  });

  it("shows inland bulk create item when no land border exists", () => {
    setMapContextMenuState({
      isOpen: true,
      targetCellId: 4,
      targetStateId: 3,
      targetStateName: "Island C",
      targetTerritoryOrgId: "province:3",
      targetTerritoryName: "Heartland",
      borderKind: null,
      borderNeighborStates: [],
      coHolderHoldingIds: []
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => root.render(<MapContextMenu />));
      const button = Array.from(container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("mapContextMenu.bulkCreateRegionCharacters:")
      );
      expect(button).toBeDefined();
      expect(button!.textContent).toContain("Heartland");
    } finally {
      act(() => root.unmount());
    }
  });

  it("hides region bulk create item when characters is disabled or location has no state", () => {
    useExtensionState.setState({ enabledExtensions: { characters: false } });
    setMapContextMenuState({
      isOpen: true,
      targetCellId: 1,
      targetStateId: 1,
      targetStateName: "Kingdom A",
      targetTerritoryOrgId: "holding:11",
      targetTerritoryName: "Count Border",
      borderKind: "land",
      borderNeighborStates: []
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => root.render(<MapContextMenu />));
      expect(container.textContent).not.toContain("bulkCreateRegionCharacters");

      act(() => {
        useExtensionState.setState({ enabledExtensions: { characters: true } });
        setMapContextMenuState({ targetStateId: null, targetTerritoryOrgId: null, targetCellId: null });
      });
      act(() => root.render(<MapContextMenu />));
      expect(container.textContent).not.toContain("bulkCreateRegionCharacters");
    } finally {
      act(() => root.unmount());
    }
  });
});
