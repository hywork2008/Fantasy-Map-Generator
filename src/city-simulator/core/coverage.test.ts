import { describe, expect, it } from "vitest";
import { computeAllNodeNextHops, evaluateCoverage } from "./coverage";
import { buildEdgeClusteredShops, buildSpreadShops, generateCityLayout } from "./presets";
import { buildEdgeLookup, createSimulationState, stepSimulation } from "./simulation";
import { SHOP_SPECS } from "./types";

describe("City Simulator core", () => {
  it("generates connected road graphs and houses for circle, square, and star presets", () => {
    for (const preset of ["circle", "square", "star"] as const) {
      const layout = generateCityLayout(preset, 1, 320);
      expect(layout.wallPolygon.length).toBeGreaterThanOrEqual(4);
      expect(layout.nodes.length).toBeGreaterThan(10);
      expect(layout.edges.length).toBeGreaterThan(10);
      expect(layout.houses.length).toBeGreaterThan(50);
      expect(layout.totalPopulation).toBeGreaterThan(200);
    }
  });

  it("scores spread shops significantly higher in comfort than edge-clustered shops of the same count", () => {
    const layout = generateCityLayout("circle", 1, 320);
    const clustered = buildEdgeClusteredShops(layout);
    const spread = buildSpreadShops(layout);

    expect(clustered.length).toBe(spread.length);

    const clusteredReport = evaluateCoverage(layout, clustered);
    const spreadReport = evaluateCoverage(layout, spread);

    expect(spreadReport.averageComfort).toBeGreaterThan(clusteredReport.averageComfort + 0.15);
    expect(spreadReport.byType.bakery.coverageRatio).toBeGreaterThan(clusteredReport.byType.bakery.coverageRatio);
  });

  it("enforces per-shop population capacity limits", () => {
    const layout = generateCityLayout("square", 2, 320);
    const centerNode = layout.nodes.find(n => n.isCenter) ?? layout.nodes[0];
    const report = evaluateCoverage(layout, [
      { id: 1, type: "bakery", x: centerNode.x, y: centerNode.y, roadNodeId: centerNode.id }
    ]);

    expect(report.shops).toHaveLength(1);
    expect(report.shops[0].servedPeople).toBeLessThanOrEqual(SHOP_SPECS.bakery.capacityPeople);
    expect(report.shops[0].servedPeople).toBeGreaterThan(0);
  });

  it("moves resident dots along roads and accumulates edge flow", () => {
    const layout = generateCityLayout("circle", 1, 320);
    const shops = buildSpreadShops(layout);
    const coverage = evaluateCoverage(layout, shops);
    const allNextHops = computeAllNodeNextHops(layout);
    const edgeLookup = buildEdgeLookup(layout);
    const sim = createSimulationState(layout, shops, coverage, 200, 7);

    for (let i = 0; i < 120; i++) {
      stepSimulation(sim, layout, shops, coverage, allNextHops, edgeLookup, 0.1);
    }

    const totalFlow = sim.edgeFlow.reduce((sum, v) => sum + v, 0);
    expect(totalFlow).toBeGreaterThan(0);
    expect(sim.tripsCompleted).toBeGreaterThan(0);
  });
});
