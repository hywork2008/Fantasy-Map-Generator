import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { matchesVectorUrbanFingerprint } from "@/city-editor/generators/vector/generation/urbanState";
import { vectorWallChoice } from "@/city-editor/generators/vector/generation/wallShape";
import { addVectorMarketArea, removeVectorMarketArea, setVectorMarketAreaActivity } from "./marketAreas";
import { addVectorShip, removeVectorShip, setVectorShip } from "./ships";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };
function bayTown() {
  const seed = "w1",
    settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
  settings.config = {
    ...settings.config,
    coast: "bay",
    rivers: [],
    features: { ...settings.config.features, port: true, walls: false }
  };
  const skeleton = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
    ...DEFAULT_VECTOR_GENERATION,
    seed,
    ...vectorWallChoice(settings, seed, "ageOfExploration")
  }).document;
  return generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
}
type Doc = ReturnType<typeof bayTown>;
/** The generated city is kept: its houses unchanged and its ledger current. */
const keepsCity = (before: Doc, after: Doc) => {
  expect(after.urban!.inputRevision).toBe(after.revision);
  expect(matchesVectorUrbanFingerprint(after, after.urban!.adoptedFingerprint)).toBe(true);
  expect(after.fabric).toEqual(before.fabric);
  expect(after.urban!.report.unplacedPopulation).toBe(before.urban!.report.unplacedPopulation);
};

describe("market areas and ships of the meshless editor (feature parity P9k-2)", () => {
  const city = bayTown();

  it("lays a street market on free ground by a road with the mesh editor's stalls, and opens and closes it", () => {
    // Along the south-western approach, 20 m off it, outside the town's houses.
    const { document, featureId, stalls } = addVectorMarketArea(city, {
        setting: "street",
        center: [-221.43, -248.92],
        widthMeters: 30,
        depthMeters: 24,
        rotationDegrees: -135.1
      }),
      market = document.environment!.features[featureId];
    expect(market.kind).toBe("market");
    expect(stalls).toBeGreaterThan(0);
    expect(market.pieces.some(p => p.role === "stall")).toBe(false);
    expect(market.placementIds.every(id => document.placements[id].modelId.startsWith("market-"))).toBe(true);
    keepsCity(city, document);
    const closed = setVectorMarketAreaActivity(document, featureId, "closed");
    expect(market.placementIds.every(id => closed.placements[id].appearance?.activity === "closed")).toBe(true);
    keepsCity(city, closed);
    const removed = removeVectorMarketArea(closed, featureId);
    expect(removed.environment!.features[featureId]).toBeUndefined();
    expect(market.placementIds.some(id => removed.placements[id])).toBe(false);
    keepsCity(city, removed);
    // The town's houses, the existing market and a hall that is not there refuse an area.
    expect(() =>
      addVectorMarketArea(document, {
        setting: "street",
        center: [-221.43, -248.92],
        widthMeters: 30,
        depthMeters: 24,
        rotationDegrees: -135.1
      })
    ).toThrow("market-area-existing");
    expect(() =>
      addVectorMarketArea(city, {
        setting: "hall-front",
        center: [-221.43, -248.92],
        widthMeters: 30,
        depthMeters: 24,
        rotationDegrees: -135.1,
        hallId: "missing"
      })
    ).toThrow("market-area-hall");
  });

  it("moves, restyles, removes and places the harbour's ships on its water", () => {
    const plan = city.environment!.harbor!,
      ship = plan.ships[0];
    const moved = setVectorShip(city, ship.id, {
        point: [ship.point[0] + 5, ship.point[1]],
        state: { sails: "set", gunports: "open" }
      }),
      after = moved.environment!.harbor!.ships[0];
    expect(after.point).toEqual([ship.point[0] + 5, ship.point[1]]);
    expect(after.state).toEqual({ sails: "set", gunports: "open" });
    expect(after.cargo).toBeUndefined();
    keepsCity(city, moved);
    // Onto the land it refuses.
    const land = city.placements[Object.keys(city.placements)[0]].position;
    expect(() => setVectorShip(city, ship.id, { point: land })).toThrow("ship-water");
    const removed = removeVectorShip(city, ship.id);
    expect(removed.environment!.harbor!.ships.some(s => s.id === ship.id)).toBe(false);
    const { document, shipId } = addVectorShip(removed, {
      type: ship.type,
      point: ship.point,
      rotation: ship.rotation,
      length: ship.length
    });
    const placed = document.environment!.harbor!.ships.find(s => s.id === shipId)!;
    expect(placed.waterId).toBe(ship.waterId);
    expect(placed.state).toEqual({ sails: "set", gunports: "closed" });
    keepsCity(city, document);
  });
});
