import { describe, expect, it } from "vitest";
import champiervil from "@/city-editor/data/fixtures/champiervil-open-coast-citadel-20261205.json";
import eshervilleaux from "@/city-editor/data/fixtures/eshervilleaux-citadel-esplanade-20261205.json";
import moury from "@/city-editor/data/fixtures/moury-walled-burgage-village-20261205.json";
import rorysameizi from "@/city-editor/data/fixtures/rorysameizi-gate-stub-20261205.json";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import { vectorCastleGlacis } from "./castleGlacis";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { generateVectorSkeleton } from "./pipeline";
import { generateVectorUrban } from "./urban";

/** The city CE generates when the FMG city is handed over to the meshless editor (ce:perf). */
function generate(share: unknown, overrides = {}) {
  const { source, task, editorInput } = meshlessHandoffRequest(JSON.stringify(share), overrides);
  const skeleton = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true });
  return { doc: generateVectorUrban(skeleton.document, task.urban), settings: editorInput.settings };
}

describe("FMG walled burgage villages (docs/analytics/ce-meshless-fmg-20261204.md)", () => {
  // Moury (harbour-model map, burg 188): a walled village of 1,686 people with a castle inside its wall. Its wall held
  // 205 of its 375 dwellings. The roadside beyond its gates was sized as if burgage plots were compact lots (the wall
  // held twice that), and the descriptor's 390 m map stopped it 50 m past the glacis: 611 people went unhoused.
  it("houses on the roadside beyond its gates the people a walled burgage village's wall does not", () => {
    const { doc, settings } = generate(moury);
    const report = doc.urban!.report;
    expect(settings.plotFabric).toBe("burgage");
    expect(doc.frame.extentMeters).toBeGreaterThan(600);
    expect(report.capacityOutside).toBeGreaterThanOrEqual(report.requiredDwellings - report.capacityInside);
    expect(report.unplacedPopulation).toBe(0);
  });

  // Rorysameizi (11-30 map, burg 74): a walled village on the coast. The way out of its south gate ends 41 m on, where
  // FMG's road south starts; the growth plan gives that way the largest share, and its ribbon held 11 m of it. The
  // ribbon runs on along the road the way joins.
  it("runs a ribbon on along the road a short way from the gate joins", () => {
    const { doc } = generate(rorysameizi);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    expect(doc.generation?.diagnostics.map(d => d.code)).not.toContain("ribbon-extent");
  });

  it("opens a walled village on dense burgage plots on the descriptor's map when asked", () => {
    const { doc, settings } = generate(moury, { walledVillagePlots: "burgage-dense" });
    expect(settings.plotFabric).toBe("burgage-dense");
    expect(doc.frame.extentMeters).toBe(390);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
  });
});

describe("FMG walled towns with a castle (docs/analytics/ce-meshless-fmg-20261204.md)", () => {
  // Eshervilleaux (harbour-model map, burg 211): a walled town of 2,917 people whose castle is a bastioned citadel.
  // Its esplanade, 47 m wide, took 28% of the land inside the wall, which was sized for the houses alone: 688 people
  // went unhoused. The wall is sized for the castle's precinct and esplanade too, as a synthesized site's is.
  it("sizes a walled town's wall for its castle and the open ground before it", () => {
    const { doc, settings } = generate(eshervilleaux);
    expect(settings.plotFabric).toBe("compact-medium");
    expect(doc.frame.extentMeters).toBe(390);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
  });

  // Champiervil (11-30 map, burg 6): a walled sea town of 1,331 people whose wall stands open on the waterfront. Its
  // wall was sized for a bastioned citadel and its esplanade, but no castle was set on an open sea wall: the castle
  // stood inside it as a medieval castle, and the wall held land no one built on. The wall is carried round it.
  it("carries an open sea wall round the castle its wall was sized for", () => {
    const { doc } = generate(champiervil),
      curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
    expect(pathIsClosed(doc.paths["auto-wall"])).toBe(false);
    expect(pathIsClosed(curtain)).toBe(false);
    expect(doc.generation?.diagnostics.map(d => d.code)).not.toContain("castle-bastion-inner");
    expect(vectorCastleGlacis(doc).length).toBeGreaterThan(0);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
  });
});
