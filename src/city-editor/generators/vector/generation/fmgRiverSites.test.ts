import { describe, expect, it } from "vitest";
import buchefenb from "../../../data/fixtures/buchefenb-river-fork-wall-20261205.json";
import champiervil from "../../../data/fixtures/champiervil-walled-coast-20261204.json";
import eigenesvog from "../../../data/fixtures/eigenesvog-open-sea-wall-20261130.json";
import hrafjorni from "../../../data/fixtures/hrafjorni-shore-corner-20261130.json";
import hrimaroWalled from "../../../data/fixtures/hrimaro-wall-at-river-20261204.json";
import hrimaro from "../../../data/fixtures/hrimaro-wide-river-bank-20261130.json";
import lempaamaa from "../../../data/fixtures/lempaamaa-village-castle-at-crossroads-20261205.json";
import marenay from "../../../data/fixtures/marenay-harbor-land-rounding-20261130.json";
import meyask from "../../../data/fixtures/meyask-bridge-at-edge-20261130.json";
import myolicea from "../../../data/fixtures/myolicea-town-edge-at-shore-20261130.json";
import porvioi from "../../../data/fixtures/porvioi-fort-by-river-20261205.json";
import tinay from "../../../data/fixtures/tinay-road-along-river-20261130.json";
import { meshlessHandoffRequest } from "../../../services/analysis/meshlessCityPerformance";
import { pathIsClosed } from "../geometry/curves";
import { regionsOverlap } from "../geometry/regions";
import { pathSurface } from "../geometry/surfaces";
import { allVectorWater } from "../geometry/water";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { generateVectorSkeleton } from "./pipeline";

/** The skeleton CE generates when the FMG city is handed over to the meshless editor. */
function skeleton(share: unknown) {
  const { source, task } = meshlessHandoffRequest(JSON.stringify(share));
  return generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true }).document;
}

describe("FMG river sites (ce:perf, docs/analytics/ce-meshless-fmg-20261130.md)", () => {
  it("draws a kilometre-wide river whose centreline lies beyond the window from its town-side bank", () => {
    // Hrimaro: river 173 is 2 km wide; only its bank, 114 m from the town, reaches the window. Its river port had
    // no water at all (harbor-no-sea).
    const doc = skeleton(hrimaro);
    expect(doc.site?.water.some(w => w.riverPathId?.startsWith("fmg-river:173:bank:"))).toBe(true);
    expect(doc.environment?.harbor).toBeDefined();
  });

  it("reaches a fixed bridge whose approach lies on the edge of the town's land along FMG's road", () => {
    // Meyask: FMG's road ends where the bridge's approach starts, at the edge of the town's land; the street
    // search could not reach that end of its own (fixed-port-unreachable).
    const doc = skeleton(meyask);
    expect(Object.keys(doc.connections.bridges).some(id => id.startsWith("fmg-bridge:"))).toBe(true);
  });

  it("ends a road FMG runs into a surveyed river with no crossing at the bank", () => {
    // Tinay: FMG's road runs on along the river's water with no crossing certified (unbridged-road).
    const doc = skeleton(tinay),
      road = doc.paths["fmg-road:4:4"];
    expect(road).toBeDefined();
    expect(regionsOverlap([pathSurface(road)], allVectorWater(doc), 1e-5)).toBe(false);
  });

  it("keeps a harbour whose shore land the polygon kernel rounds a hair past the navigation land", () => {
    // Marenay: a shore's land stood out of the navigation land by 2e-5 m² (harbor:land-and-access).
    const doc = skeleton(marenay);
    expect(doc.environment?.harbor).toBeDefined();
    expect(doc.generation?.diagnostics.map(d => d.code)).not.toContain("harbor-unplaced");
  });

  // The port quarter's last try (`raiseVectorPortLand` with `fallback`), where the first and the town's own shore
  // gave no harbour.
  it.each([
    // Myolicea: the town's edge runs 9 m short of the shore; a seam between them left no room for a quay.
    ["Myolicea", myolicea],
    // Eigenesvog: its wall stops at the shore, so it had no town outline for a port quarter.
    ["Eigenesvog", eigenesvog],
    // Hrafjorni: the shore turns toward the village; a quayside square to it touched the water at the point only.
    ["Hrafjorni", hrafjorni],
    // ce-meshless-fmg-20261204.md: walled towns. Champiervil: the nearest road outside its wall crosses the wall to
    // the quay and no street finds a water gate; a road farther along reaches the quay round the wall.
    ["Champiervil", champiervil],
    // Hrimaro (harbour-model map): its wall runs 20 m from the river; the harbour road through its water gate ended
    // at the wall, with the quays outside it.
    ["Hrimaro", hrimaroWalled]
  ])("gives %s's port a harbour on the port quarter's last try", (_, share) => {
    const doc = skeleton(share);
    expect(doc.environment?.harbor).toBeDefined();
    expect(doc.generation?.diagnostics.map(d => d.code)).not.toContain("harbor-unplaced");
  });

  // ce-meshless-fmg-20261205.md: a city in the fork of two rivers, bridged from its own bank over both. A closed wall
  // crossed both bridges at every turn and size (`bridge-wall`).
  it("opens a town wall in the fork of two rivers on both rivers", () => {
    const doc = skeleton(buchefenb);
    const wall = doc.paths["auto-wall"];
    expect(wall).toBeDefined();
    expect(pathIsClosed(wall)).toBe(false);
    expect(Object.keys(doc.connections.bridges)).toHaveLength(2);
  });

  it("opens an FMG fort as a fort town whose castle stands on its own bank (castle overhaul C2)", () => {
    // Porvioi (burg 497, 547 people): FMG's fort beside a river it never bridges. It opened as a roadside village and
    // its castle did not fit FMG's town radius; widened for its castle, the site took land across the river.
    const doc = skeleton(porvioi);
    expect(doc.generation!.settings.settlement).toBe("fort");
    expect(doc.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
    expect(regionsOverlap(doc.site!.domain, allVectorWater(doc), 1)).toBe(false);
    expect(Object.keys(doc.connections.bridges)).toHaveLength(0);
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("bridge-unavailable");
  });

  it("stands a village's castle beside its centre when its crossing roads leave the centre no room", () => {
    // Lempaamaa (burg 359, 864 people): FMG's village with a citadel where four roads meet. Its site is its small
    // centre and the tofts along the roads; no castle fitted inside it (`castle-unplaced: outside-site`).
    const doc = skeleton(lempaamaa),
      castle = doc.environment?.features[CASTLE_FEATURE_ID];
    expect(castle).toBeDefined();
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("castle-unplaced");
    const roads = Object.values(doc.paths)
      .filter(p => p.role === "road" && !p.id.startsWith(CASTLE_FEATURE_ID))
      .map(pathSurface);
    // Clear of the village's roads; only its own approach runs up to its gate.
    expect(regionsOverlap([castle!.boundary], roads, 1)).toBe(false);
  });
});
