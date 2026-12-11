import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoster } from "@/extensions/characters/roster/model";
import {
  type CountryGovernanceSummary,
  NOBILITY_TIER_ORDER,
  registerNobilityRosterBridge,
  type StateNobilityTiersSummary
} from "@/extensions/characters/roster/nobilityBridge";
import { putOrganization, putRole } from "@/extensions/characters/roster/runtime";
import type { WorldRoster } from "@/extensions/characters/roster/types";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { OrganizationRosterPanel } from "./OrganizationRosterPanel";

const dispatchCommand = vi.fn();
let currentRoster: WorldRoster;
let governanceMap = new Map<number, CountryGovernanceSummary>();
let tierSummaryMap = new Map<number, StateNobilityTiersSummary>();

vi.mock("@/extensions/characters/charactersContext", () => ({
  getCharacters: () => [],
  getViewApi: () => ({
    dispatchExtensionCommand: dispatchCommand,
    openDialog: vi.fn(),
    events: new EventTarget()
  }),
  getWorldContext: () => ({
    options: { year: 1000, historicalPeriod: "highMedieval" },
    pack: {
      states: [
        { i: 0 },
        { i: 1, name: "Albion", form: "Monarchy", formName: "Kingdom", culture: 1 },
        { i: 2, name: "Venice", form: "Republic", formName: "Republic", culture: 2 }
      ],
      cultures: [{ i: 0 }, { i: 1, name: "English" }, { i: 2, name: "Italian" }],
      burgs: []
    }
  })
}));

vi.mock("@/extensions/characters/roster/runtime", async importOriginal => {
  const actual = await importOriginal<typeof import("@/extensions/characters/roster/runtime")>();
  return {
    ...actual,
    readRoster: () => currentRoster,
    clockYear: () => 1000
  };
});

vi.mock("react-i18next", async importOriginal => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => {
      if (key === "roster.nobilityTiers.bulkCreateStep") return `step:${values?.step}:remaining:${values?.remaining}`;
      if (key === "roster.nobilityTiers.previewRemaining") return `after:${values?.remaining}`;
      if (key === "roster.formWithDetail") return `${values?.form} (${values?.formName})`;
      if (key === "roster.summary") return `seats:${values?.required}:undetailed:${values?.unmaterialized}`;
      return key;
    },
    i18n: { language: "en", resolvedLanguage: "en" }
  })
}));

vi.mock("@/i18n/generatedNames", () => ({
  getStateFormLabel: (v?: string) => v ?? "",
  getStateFormNameLabel: (v?: string) => v ?? ""
}));

vi.mock("./RosterPresetPanel", () => ({
  RosterPresetPanel: () => <div data-testid="preset-panel" />
}));

describe("OrganizationRosterPanel", () => {
  let unregisterBridge: (() => void) | undefined;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    dispatchCommand.mockReset();
    currentRoster = createRoster("ui-test", 1000);
    putOrganization(currentRoster, { id: "state:1", name: "Albion", stateId: 1, polity: "Monarchy" });
    putOrganization(currentRoster, { id: "state:2", name: "Venice", stateId: 2, polity: "Republic" });
    governanceMap = new Map([
      [
        1,
        {
          stateId: 1,
          form: "Monarchy",
          formName: "Kingdom",
          cultureName: "English",
          regime: "englishHonour",
          historicalPeriod: "highMedieval",
          isMedievalPeriod: true
        }
      ],
      [
        2,
        {
          stateId: 2,
          form: "Republic",
          formName: "Republic",
          cultureName: "Italian",
          regime: "italianCommunal",
          historicalPeriod: "renaissance",
          isMedievalPeriod: false
        }
      ]
    ]);
    tierSummaryMap = new Map();
    unregisterBridge = registerNobilityRosterBridge({
      getCountryGovernanceSummary: id => governanceMap.get(id) ?? null,
      summarizeStateNobilityTiers: (_roster, id) => tierSummaryMap.get(id) ?? null,
      syncHoldingsToRoster: vi.fn()
    });
    useCharactersUiState.setState({
      rosterNavigation: { organizationId: undefined, slotId: undefined, roleId: undefined, includeChildren: true }
    });
  });

  afterEach(() => {
    unregisterBridge?.();
    vi.unstubAllGlobals();
  });

  it("renders countries as a table with Form, Culture, Nobility regime and plain country buttons", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => root.render(<OrganizationRosterPanel />));
      const countrySection = container.querySelector('section[aria-label="roster.countries"]')!;
      expect(countrySection.querySelector("table")).not.toBeNull();
      const buttons = Array.from(countrySection.querySelectorAll("tbody button")).map(b => b.textContent);
      expect(buttons).toEqual(["Albion", "Venice"]);
      const text = countrySection.textContent ?? "";
      expect(text).toContain("Monarchy (Kingdom)");
      expect(text).toContain("English");
      expect(text).toContain("roster.regimes.englishHonour");
      expect(text).toContain("Republic");
      expect(text).toContain("Italian");
      expect(text).toContain("roster.regimes.italianCommunal");
    } finally {
      act(() => root.unmount());
    }
  });

  it("renders nobility tiers for hierarchical states, disables baron/knight, and previews top 50 roles in batches of 25", () => {
    const countRoleIds = Array.from({ length: 60 }, (_, i) => {
      const orgId = `holding:${i + 1}`;
      const roleId = `${orgId}:holder`;
      putOrganization(currentRoster, { id: orgId, name: `Earldom ${i + 1}`, stateId: 1, parentId: "state:1" });
      putRole(currentRoster, {
        id: roleId,
        organizationId: orgId,
        name: "Earl",
        count: 1,
        reason: "Government, population and territorial institutions",
        roleClass: "province_lord",
        primarySkill: "martial",
        entityType: "holding",
        entityId: i + 1,
        landed: true,
        hereditary: true
      });
      return roleId;
    });
    tierSummaryMap.set(1, {
      stateId: 1,
      regime: "englishHonour",
      hasHierarchy: true,
      rows: NOBILITY_TIER_ORDER.map(bucket =>
        bucket === "count"
          ? {
              bucket,
              total: 60,
              materialized: 0,
              unmaterialized: 60,
              bulkDisabled: false,
              orderedUnmaterializedRoleIds: countRoleIds
            }
          : bucket === "baron"
            ? {
                bucket,
                total: 12,
                materialized: 0,
                unmaterialized: 12,
                bulkDisabled: true,
                orderedUnmaterializedRoleIds: []
              }
            : bucket === "knight"
              ? {
                  bucket,
                  total: 0,
                  materialized: 0,
                  unmaterialized: 0,
                  bulkDisabled: true,
                  orderedUnmaterializedRoleIds: [],
                  knightDetails: { individualSeats: 0, knightFees: 200, estimatedGentryHouseholds: 1000 }
                }
              : {
                  bucket,
                  total: 0,
                  materialized: 0,
                  unmaterialized: 0,
                  bulkDisabled: false,
                  orderedUnmaterializedRoleIds: []
                }
      )
    });
    dispatchCommand.mockImplementation(({ payload }: { payload: { action: string } }) => {
      if (payload.action === "materialize") return [];
      return undefined;
    });

    useCharactersUiState.setState({
      rosterNavigation: { organizationId: "state:1", slotId: undefined, roleId: undefined, includeChildren: true }
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => root.render(<OrganizationRosterPanel />));
      const tiersSection = container.querySelector('section[aria-label="roster.nobilityTiers.title"]')!;
      expect(tiersSection).not.toBeNull();
      const stepButton = Array.from(tiersSection.querySelectorAll("button")).find(b =>
        b.textContent?.includes("step:50:remaining:10")
      )!;
      expect(stepButton).toBeDefined();
      const disabledButtons = Array.from(tiersSection.querySelectorAll("button")).filter(
        b => b.textContent === "roster.nobilityTiers.bulkCreateDisabled"
      );
      expect(disabledButtons).toHaveLength(2);
      expect(disabledButtons.every(b => b.disabled)).toBe(true);

      act(() => {
        stepButton.click();
      });
      expect(dispatchCommand).toHaveBeenCalledWith({
        extensionId: "characters",
        name: "roster",
        payload: { action: "syncHoldings", stateId: 1 }
      });
      expect(container.textContent).toContain("after:10");

      const generateButton = Array.from(container.querySelectorAll("button")).find(
        b => b.textContent === "roster.generate"
      )!;
      act(() => {
        generateButton.click();
      });
      expect(dispatchCommand).toHaveBeenCalledWith({
        extensionId: "characters",
        name: "roster",
        payload: {
          action: "materialize",
          selection: {
            profile: "household-funded-v1",
            organizationId: "state:1",
            roleIds: countRoleIds.slice(0, 50),
            descendants: true,
            mode: "memo",
            limit: 25
          }
        }
      });
    } finally {
      act(() => root.unmount());
    }
  });

  it("hides nobility tiers when hasHierarchy is false", () => {
    tierSummaryMap.set(2, {
      stateId: 2,
      regime: "italianCommunal",
      hasHierarchy: false,
      rows: []
    });
    useCharactersUiState.setState({
      rosterNavigation: { organizationId: "state:2", slotId: undefined, roleId: undefined, includeChildren: true }
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => root.render(<OrganizationRosterPanel />));
      expect(container.querySelector('section[aria-label="roster.nobilityTiers.title"]')).toBeNull();
    } finally {
      act(() => root.unmount());
    }
  });
});
