import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { getMapContextMenuState, resetDistanceSession, setMapContextMenuState } from "@/store/mapContextMenuState";
import * as cityHandshake from "./city-editor-handshake";
import {
  isMapContextMenuTarget,
  resolveBurgAtTargetOrPoint,
  resolveBurgFromElement,
  resolveProvinceAtMapPoint,
  resolveTerritoryAtCell,
  triggerOpenCityEditor,
  triggerOpenProvincesEditor,
  triggerOpenRegionEditor,
  triggerOpenRegionRosterBulkCreate
} from "./mapContextMenu";
import { editProvinces } from "./provinces-editor";
import * as regionHandshake from "./region-editor-handshake";

vi.mock("./provinces-editor", () => ({ editProvinces: vi.fn() }));

describe("isMapContextMenuTarget", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("accepts events from the map svg", () => {
    const map = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    map.id = "map";
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    map.append(circle);
    document.body.append(map);

    expect(isMapContextMenuTarget(circle)).toBe(true);
  });

  it("rejects form fields even when they sit on the map", () => {
    const map = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    map.id = "map";
    const input = document.createElement("input");
    map.append(input);
    document.body.append(map);

    expect(isMapContextMenuTarget(input)).toBe(false);
  });

  it("rejects clicks outside the map", () => {
    const button = document.createElement("button");
    document.body.append(button);

    expect(isMapContextMenuTarget(button)).toBe(false);
  });
});

describe("resolveBurgFromElement & resolveBurgAtTargetOrPoint", () => {
  beforeEach(() => {
    document.body.replaceChildren();
    worldContext.pack = {
      burgs: [
        undefined as any,
        { i: 1, name: "City A", x: 100, y: 100, removed: false, cell: 10 } as any,
        { i: 2, name: "Town B", x: 200, y: 200, removed: false, cell: 20 } as any,
        { i: 3, name: "Removed C", x: 300, y: 300, removed: true, cell: 30 } as any
      ]
    } as any;
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  it("resolves burg when target is inside #burgIcons", () => {
    const iconsGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    iconsGroup.id = "burgIcons";
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("data-id", "1");
    iconsGroup.append(circle);
    document.body.append(iconsGroup);

    expect(resolveBurgFromElement(circle)).toEqual({ id: 1, name: "City A" });
    expect(resolveBurgAtTargetOrPoint(circle, 0, 0)).toEqual({ id: 1, name: "City A" });
  });

  it("resolves burg when target is inside #burgLabels", () => {
    const labelsGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    labelsGroup.id = "burgLabels";
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("data-id", "2");
    labelsGroup.append(text);
    document.body.append(labelsGroup);

    expect(resolveBurgFromElement(text)).toEqual({ id: 2, name: "Town B" });
    expect(resolveBurgAtTargetOrPoint(text, 0, 0)).toEqual({ id: 2, name: "Town B" });
  });

  it("returns null for removed burgs or unrelated elements", () => {
    const iconsGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    iconsGroup.id = "burgIcons";
    const removedCircle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    removedCircle.setAttribute("data-id", "3");
    iconsGroup.append(removedCircle);
    document.body.append(iconsGroup);

    expect(resolveBurgFromElement(removedCircle)).toBeNull();

    const otherDiv = document.createElement("div");
    document.body.append(otherDiv);
    expect(resolveBurgFromElement(otherDiv)).toBeNull();
  });
});

describe("resolveProvinceAtMapPoint", () => {
  beforeEach(() => {
    worldContext.pack = {
      cells: {
        p: [
          [50, 50],
          [100, 100],
          [200, 200]
        ],
        province: [0, 1, 0]
      },
      burgs: [
        undefined as any,
        { i: 1, name: "City A", x: 100, y: 100, removed: false, cell: 1 } as any,
        { i: 2, name: "Port B", x: 200, y: 200, removed: false, cell: 1 } as any
      ],
      provinces: [undefined as any, { i: 1, name: "North Province", removed: false } as any]
    } as any;
  });

  it("resolves province for land cell that has a province", () => {
    // Cell 1 has province 1
    const result = resolveProvinceAtMapPoint(100, 100);
    expect(result).toEqual({ id: 1, name: "North Province" });
  });

  it("falls back to burg cell province when target coordinate has no province", () => {
    // Cell 2 has province 0, but burg 2 has cell 1 which has province 1
    const result = resolveProvinceAtMapPoint(200, 200, 2);
    expect(result).toEqual({ id: 1, name: "North Province" });
  });

  it("returns null when no province is present", () => {
    const result = resolveProvinceAtMapPoint(200, 200, null);
    expect(result).toBeNull();
  });
});

describe("triggerOpenCityEditor & triggerOpenRegionEditor", () => {
  beforeEach(() => {
    setMapContextMenuState({ isOpen: true });
  });

  it("triggerOpenCityEditor closes context menu and calls openCityEditorForBurg", () => {
    const openCitySpy = vi.spyOn(cityHandshake, "openCityEditorForBurg").mockReturnValue(true);
    triggerOpenCityEditor(1);

    expect(getMapContextMenuState().isOpen).toBe(false);
    expect(openCitySpy).toHaveBeenCalledWith(1);
    openCitySpy.mockRestore();
  });

  it("opens Provinces Editor with the target province selected and closes the menu", () => {
    triggerOpenProvincesEditor(2);
    expect(getMapContextMenuState().isOpen).toBe(false);
    expect(editProvinces).toHaveBeenCalledWith(2);
  });

  it("triggerOpenRegionEditor closes context menu and calls openRegionEditor", () => {
    const openRegionSpy = vi.spyOn(regionHandshake, "openRegionEditor").mockImplementation(() => {});
    triggerOpenRegionEditor(2);

    expect(getMapContextMenuState().isOpen).toBe(false);
    expect(openRegionSpy).toHaveBeenCalledWith(2);
    openRegionSpy.mockRestore();
  });
});

describe("resolveTerritoryAtCell & triggerOpenRegionRosterBulkCreate", () => {
  const prevNobility = simulationContext.extensions.nobility;

  beforeEach(() => {
    resetDistanceSession();
    worldContext.pack = {
      states: [
        { i: 0, name: "Neutrals" },
        { i: 1, name: "Kingdom A", diplomacy: [undefined, "x", "Enemy", "Neutral"] },
        { i: 2, name: "Duchy B", diplomacy: [undefined, "Enemy", "x", "Neutral"] },
        { i: 3, name: "Island C", diplomacy: [undefined, "Neutral", "Neutral", "x"] },
        { i: 4, name: "CityState D", diplomacy: [] }
      ],
      provinces: [
        undefined,
        { i: 1, name: "Border Shire", state: 1, removed: false },
        { i: 2, name: "East March", state: 2, removed: false },
        { i: 3, name: "Heartland", state: 3, removed: false }
      ],
      burgs: [undefined, { i: 1, name: "Coastal Town", cell: 1, removed: false }],
      cells: {
        i: [0, 1, 2, 3, 4, 5],
        // 0: sea, 1: state 1 land (adjacent to 0 sea, 2 land state 2), 2: state 2 land,
        // 3: state 1 inland land (shares cell with 1? No, only adjacent to 1 and 4? let's isolate 4 to state 3),
        // 4: state 3 land (only adjacent to sea 0), 5: state 4 land (no province, only adjacent to sea 0)
        c: [[1, 4, 5], [0, 2, 3], [1], [1], [0], [0]],
        h: [10, 30, 30, 30, 30, 30],
        state: [0, 1, 2, 1, 3, 4],
        province: [0, 1, 2, 1, 3, 0]
      }
    } as never;
    simulationContext.extensions.nobility = {
      holdings: [
        {
          id: 10,
          stateId: 1,
          holderKind: "crown",
          dignity: null,
          seatName: "Royal Demesne",
          cellIds: [1],
          shares: []
        },
        {
          id: 11,
          stateId: 1,
          holderKind: "character",
          dignity: "count",
          seatName: "Count Border",
          cellIds: [1],
          shares: []
        },
        {
          id: 12,
          stateId: 2,
          holderKind: "character",
          dignity: "duke",
          seatName: "Duke East",
          cellIds: [2],
          shares: []
        },
        {
          id: 13,
          stateId: 1,
          holderKind: "character",
          dignity: "baron",
          seatName: "Baron Share",
          cellIds: [],
          shares: [{ cellId: 3, basisPoints: 2000 }]
        },
        {
          id: 14,
          stateId: 1,
          holderKind: "character",
          dignity: "earl",
          seatName: "Earl Share",
          cellIds: [],
          shares: [{ cellId: 3, basisPoints: 4500 }]
        }
      ]
    };
  });

  afterEach(() => {
    simulationContext.extensions.nobility = prevNobility;
    resetDistanceSession();
  });

  it("prefers non-crown contiguous holding and collects land borders with counterpartOrgIds", () => {
    const snapshot = resolveTerritoryAtCell(1);
    expect(snapshot).toEqual({
      targetCellId: 1,
      targetStateId: 1,
      targetStateName: "Kingdom A",
      targetTerritoryOrgId: "holding:11",
      targetTerritoryName: "Count Border",
      borderKind: "land",
      borderNeighborStates: [
        {
          stateId: 2,
          name: "Duchy B",
          relation: "Enemy",
          borderKind: "land",
          counterpartOrgIds: ["holding:12"]
        }
      ],
      coHolderHoldingIds: []
    });
  });

  it("selects highest basisPoints co-holder on shared cells and tracks coHolderHoldingIds", () => {
    const snapshot = resolveTerritoryAtCell(3);
    expect(snapshot.targetTerritoryOrgId).toBe("holding:14");
    expect(snapshot.targetTerritoryName).toBe("Earl Share");
    expect(snapshot.coHolderHoldingIds).toEqual(["holding:13"]);
    expect(snapshot.borderKind).toBeNull();
    expect(snapshot.borderNeighborStates).toEqual([]);
  });

  it("falls back to province and micro-state on inland cells, ignores sea neighbors, and returns empty on sea", () => {
    const provinceFallback = resolveTerritoryAtCell(4);
    expect(provinceFallback).toMatchObject({
      targetStateId: 3,
      targetTerritoryOrgId: "province:3",
      targetTerritoryName: "Heartland",
      borderKind: null,
      borderNeighborStates: []
    });

    const stateFallback = resolveTerritoryAtCell(5);
    expect(stateFallback).toMatchObject({
      targetStateId: 4,
      targetTerritoryOrgId: "state:4",
      targetTerritoryName: "CityState D",
      borderKind: null
    });

    expect(resolveTerritoryAtCell(0).targetTerritoryOrgId).toBeNull();
    expect(resolveTerritoryAtCell(0, 1).targetTerritoryOrgId).toBe("holding:11");
  });

  it("dispatches fmg:open-region-roster-bulk-create and closes menu", () => {
    const snapshot = resolveTerritoryAtCell(1);
    setMapContextMenuState({ isOpen: true, ...snapshot });
    const received: CustomEvent[] = [];
    const listener = (e: Event) => received.push(e as CustomEvent);
    document.addEventListener("fmg:open-region-roster-bulk-create", listener);
    try {
      triggerOpenRegionRosterBulkCreate();
      expect(getMapContextMenuState().isOpen).toBe(false);
      expect(received).toHaveLength(1);
      expect(received[0].detail).toMatchObject({
        organizationId: "holding:11",
        stateId: 1,
        cellId: 1,
        borderKind: "land"
      });
    } finally {
      document.removeEventListener("fmg:open-region-roster-bulk-create", listener);
    }
  });
});
