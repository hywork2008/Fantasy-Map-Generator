import { describe, expect, it } from "vitest";
import andiete from "@/city-editor/data/fixtures/andiete-open-town-harbor-road-past-square-20261205.json";
import aytayla from "@/city-editor/data/fixtures/aytayla-fairground-taken-20261205.json";
import buchefenb from "@/city-editor/data/fixtures/buchefenb-river-fork-wall-20261205.json";
import champiervil from "@/city-editor/data/fixtures/champiervil-walled-coast-20261204.json";
import chechevsk from "@/city-editor/data/fixtures/chechevsk-quay-rounding-20261205.json";
import cifuen from "@/city-editor/data/fixtures/cifuen-abbey-beside-village-20261205.json";
import eigenesvog from "@/city-editor/data/fixtures/eigenesvog-open-sea-wall-20261130.json";
import escueganes from "@/city-editor/data/fixtures/escueganes-harbor-market-behind-shore-road-20261205.json";
import grandate from "@/city-editor/data/fixtures/grandate-castle-no-town-wall-20261205.json";
import hrafjorni from "@/city-editor/data/fixtures/hrafjorni-shore-corner-20261130.json";
import hrimaroWalled from "@/city-editor/data/fixtures/hrimaro-wall-at-river-20261204.json";
import hrimaro from "@/city-editor/data/fixtures/hrimaro-wide-river-bank-20261130.json";
import kolyn from "@/city-editor/data/fixtures/kolyn-harbor-market-past-village-land-20261205.json";
import lempaamaa from "@/city-editor/data/fixtures/lempaamaa-village-castle-at-crossroads-20261205.json";
import marenay from "@/city-editor/data/fixtures/marenay-harbor-land-rounding-20261130.json";
import meyask from "@/city-editor/data/fixtures/meyask-bridge-at-edge-20261130.json";
import mtsen from "@/city-editor/data/fixtures/mtsen-quay-under-bank-quay-20261205.json";
import myolicea from "@/city-editor/data/fixtures/myolicea-town-edge-at-shore-20261130.json";
import porvioi from "@/city-editor/data/fixtures/porvioi-fort-by-river-20261205.json";
import seras from "@/city-editor/data/fixtures/seras-port-without-land-road-20261205.json";
import skipleford from "@/city-editor/data/fixtures/skipleford-stream-off-its-water-20261205.json";
import tinay from "@/city-editor/data/fixtures/tinay-road-along-river-20261130.json";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { isRiverBridge } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionsExceed, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { dispatchVectorGeneration } from "./dispatch";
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

  it.each([
    // Marenay: a shore's land stood out of the navigation land by 2e-5 m² (harbor:land-and-access).
    ["Marenay", marenay],
    // ce-meshless-fmg-20261205.md: Chechevsk (burg 122), a quay along its land's edge stood out of the land by
    // 8.5e-5 m² (harbor:land-and-access).
    ["Chechevsk", chechevsk]
  ])("keeps %s's harbour where the polygon kernel rounds a hair past its land", (_, share) => {
    const doc = skeleton(share);
    expect(doc.environment?.harbor).toBeDefined();
    expect(doc.generation?.diagnostics.map(d => d.code)).not.toContain("harbor-unplaced");
  });

  it("lays a river port's quay where the bank quay already holds its strip", () => {
    // ce-meshless-fmg-20261205.md: Mtsen (burg 305), a village on a wide river. The bank quay took each shore's whole
    // strip, its middle on the land's convex cut or in a road's gap, so no shore had a quay (harbor-road-access).
    const doc = skeleton(mtsen);
    expect(doc.environment?.harbor?.accesses.length).toBeGreaterThan(0);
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
    ["Hrimaro", hrimaroWalled],
    // ce-meshless-fmg-20261205.md: Andiete (burg 128), an open town whose nearest road lies across its square from
    // the river: the harbour road to the quay crossed the square.
    ["Andiete", andiete]
  ])("gives %s's port a harbour on the port quarter's last try", (_, share) => {
    const doc = skeleton(share);
    expect(doc.environment?.harbor).toBeDefined();
    expect(doc.generation?.diagnostics.map(d => d.code)).not.toContain("harbor-unplaced");
  });

  it("lays a road from a port no land road reaches down to its shore, through a gate, to its harbour", () => {
    // ce-meshless-fmg-20261205.md (M): Seras (burg 13), a walled capital FMG reaches only by sea. It had no road, so
    // its wall had no gate and it had no harbour, castle or civic centre.
    const doc = skeleton(seras),
      roads = Object.values(doc.paths).filter(p => p.id.startsWith("fmg-shore-road:"));
    expect(roads).toHaveLength(1);
    expect(Object.keys(doc.connections.gates).length).toBeGreaterThan(0);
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
    // Its land is laid with its castle (natural fort terrain §3), so the whole request is generated.
    const { source, task } = meshlessHandoffRequest(JSON.stringify(porvioi)),
      doc = dispatchVectorGeneration(source, task).document;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.generation!.settings.settlement).toBe("fort");
    expect(doc.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
    expect(regionsOverlap(doc.site!.domain, allVectorWater(doc), 1)).toBe(false);
    expect(Object.values(doc.connections.bridges).filter(isRiverBridge)).toEqual([]);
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

  it("runs a river with no crossing in the town along its surveyed water, too small a brook to mill", () => {
    // Skipleford (burg 203): FMG's 2 m stream ran through its cells' centres, a median 125 m off its water, and its
    // mills found no bank (`watermill-unplaced: bank`). Its course is now the middle of its surveyed banks. Its water
    // is a 0.7 m headwater brook, which turns no wheel (docs/plan/watermill-stream-capacity.md).
    const doc = skeleton(skipleford),
      water = doc.site!.water.find(w => w.riverPathId === "fmg-river:104:segment:0")!,
      half = doc.frame.extentMeters / 2,
      points = samplePath(doc.paths[water.riverPathId!])
        .map(s => s.point)
        .filter(p => Math.abs(p[0]) < half && Math.abs(p[1]) < half);
    expect(points.length).toBeGreaterThan(1);
    const along = points
      .slice(1)
      .flatMap((b, i) =>
        Array.from({ length: 10 }, (_, k): [number, number] => [
          points[i][0] + ((b[0] - points[i][0]) * k) / 10,
          points[i][1] + ((b[1] - points[i][1]) * k) / 10
        ])
      );
    // Off the water, how far from its bank: nearly all of it on its 2 m channel (it was a median 125 m off).
    const banks = water.polygons.flatMap(w => [w.outer, ...w.holes]),
      off = along.map(p =>
        containsRegion(water.polygons, p)
          ? 0
          : Math.min(...banks.map(ring => nearestOnPolyline(p, [...ring, ring[0]]).dist))
      );
    expect(off.filter(d => d <= 3).length / off.length).toBeGreaterThan(0.95);
    expect(doc.environment?.watermills ?? []).toEqual([]);
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("watermill-unplaced");
  });

  it("keeps a town's religious house out of its castle: the curtain is not the town's wall", () => {
    // Grandate (burg 73), an unwalled town with a castle: its friary sought the castle's curtain as the town's wall,
    // found no land block in a castle's yard, and was left out (`monastery-unplaced`).
    const doc = skeleton(grandate),
      castle = doc.environment!.features["feature:castle"],
      houses = Object.values(doc.environment?.monasteries ?? {});
    expect(castle).toBeDefined();
    expect(houses.length).toBeGreaterThan(0);
    for (const m of houses)
      expect(regionsOverlap([castle.boundary], [{ outer: m.precinct, holes: [] }], 1)).toBe(false);
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("monastery-unplaced");
  });

  it("finds its harbour market ground behind a shore road close to the quay", () => {
    // Escueganes (burg 52), a trading post whose shore road runs close behind its quay: every one of the mesh editor's
    // twenty grounds behind each quay met the road (`harbor-market-unplaced`).
    const doc = skeleton(escueganes),
      market = doc.environment!.features["feature:harbor-market"];
    expect(market?.kind).toBe("market");
    expect(market.placementIds.length).toBeGreaterThan(0);
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("harbor-market-unplaced");
  });

  it("takes in a harbour market's ground that stands a little past a village's land", () => {
    // Kolyn (burg 444), a village whose land ends a few metres behind its quay yards: every clear ground reached from
    // a street stood partly beyond it (harbor-market-unplaced).
    const doc = skeleton(kolyn),
      market = doc.environment!.features["feature:harbor-market"];
    expect(market?.placementIds.length).toBeGreaterThan(0);
    expect(regionsExceed([market.boundary], doc.site!.domain, 1e-3)).toBe(false);
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("harbor-market-unplaced");
  });

  it("lays a town's fair beside another approach where its planned ground is taken", () => {
    // Aytayla (burg 51), a city that holds a fair: the growth plan's fairground beside its heaviest approach lies on
    // reserved ground, and the fair was left out (`fair-unplaced`).
    const doc = skeleton(aytayla),
      fair = doc.environment!.features["feature:growth-fair"];
    expect(fair?.kind).toBe("market");
    expect(regionsOverlap([fair.boundary], allVectorWater(doc), 1e-5)).toBe(false);
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("fair-unplaced");
  });

  it("lays an unwalled village's abbey beside it on an approach road when no land in it takes the precinct", () => {
    // Cifuen (burg 84), an unwalled village of some 1,800 on a 26,000 m² site: no block took its abbey's precinct, and
    // the abbey was left out (`monastery-unplaced`). It stands beside the village, and the site grows to take it.
    const doc = skeleton(cifuen),
      houses = Object.values(doc.environment?.monasteries ?? {});
    expect(houses.map(m => m.kind)).toEqual(["abbey"]);
    expect(regionsExceed([{ outer: houses[0].precinct, holes: [] }], doc.site!.domain, 1)).toBe(false);
    expect(doc.generation!.diagnostics.map(d => d.code)).not.toContain("monastery-unplaced");
  });
});
