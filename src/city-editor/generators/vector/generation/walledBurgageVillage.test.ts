import { describe, expect, it } from "vitest";
import moury from "../../../data/fixtures/moury-walled-burgage-village-20261205.json";
import { meshlessHandoffRequest } from "../../../services/analysis/meshlessCityPerformance";
import { generateVectorSkeleton } from "./pipeline";
import { generateVectorUrban } from "./urban";

/** The city CE generates when the FMG city is handed over to the meshless editor (ce:perf). */
function generate(share: unknown, overrides = {}) {
  const { source, task, editorInput } = meshlessHandoffRequest(JSON.stringify(share), overrides);
  const skeleton = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true });
  return { doc: generateVectorUrban(skeleton.document, task.urban), settings: editorInput.settings };
}

describe("FMG walled burgage villages (docs/analytics/ce-meshless-fmg-20261204.md)", () => {
  // Moury (harbour-model map, burg 188): a walled village of 1,686 people with a castle inside its wall. Its wall holds
  // 205 of its 375 dwellings. The roadside beyond its gates was sized as if burgage plots were compact lots (the wall
  // held twice that), and the descriptor's 390 m map stopped it 50 m past the glacis: 611 people went unhoused.
  it("houses on the roadside beyond its gates the people a walled burgage village's wall does not", () => {
    const { doc, settings } = generate(moury);
    const report = doc.urban!.report;
    expect(settings.plotFabric).toBe("burgage");
    expect(doc.frame.extentMeters).toBeGreaterThan(600);
    expect(report.capacityInside).toBeLessThan(report.requiredDwellings * 0.7);
    expect(report.capacityOutside).toBeGreaterThanOrEqual(report.requiredDwellings - report.capacityInside);
    expect(report.unplacedPopulation).toBe(0);
  });

  it("opens a walled village on dense burgage plots on the descriptor's map when asked", () => {
    const { doc, settings } = generate(moury, { walledVillagePlots: "burgage-dense" });
    expect(settings.plotFabric).toBe("burgage-dense");
    expect(doc.frame.extentMeters).toBe(390);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
  });
});
