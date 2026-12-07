import { describe, expect, it } from "vitest";
import {
  buildReverseAdjacency,
  computeAllNodeNextHops,
  computeShortestPathsToNode,
  evaluateCoverage
} from "./coverage";
import {
  buildEdgeClusteredShops,
  buildSpreadShops,
  cycleRoadEdgeOneWay,
  cycleRoadEdgeWidth,
  generateCityLayout,
  toggleRoadEdgeClosed
} from "./presets";
import { buildEdgeLookup, createSimulationState, stepSimulation } from "./simulation";
import { cloneShopSpecs, SHOP_SPECS } from "./types";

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

  it("reflects custom shop parameters in coverage results", () => {
    const layout = generateCityLayout("circle", 1, 320);
    const centerNode = layout.nodes.find(n => n.isCenter) ?? layout.nodes[0];
    const shops = [{ id: 1, type: "bakery" as const, x: centerNode.x, y: centerNode.y, roadNodeId: centerNode.id }];

    const narrowSpecs = cloneShopSpecs();
    narrowSpecs.bakery.serviceRadiusMeters = 80;
    narrowSpecs.bakery.capacityPeople = 120;

    const wideSpecs = cloneShopSpecs();
    wideSpecs.bakery.serviceRadiusMeters = 420;
    wideSpecs.bakery.capacityPeople = 1200;

    const narrowReport = evaluateCoverage(layout, shops, narrowSpecs);
    const wideReport = evaluateCoverage(layout, shops, wideSpecs);

    expect(wideReport.byType.bakery.coveredPeople).toBeGreaterThan(narrowReport.byType.bakery.coveredPeople);
    expect(wideReport.averageComfort).toBeGreaterThan(narrowReport.averageComfort);
  });

  it("respects closed and one-way road edges in directed shortest paths", () => {
    const layout = generateCityLayout("square", 1, 320);
    const edge = layout.edges[0];
    const baseline = computeShortestPathsToNode(layout.nodes.length, buildReverseAdjacency(layout), edge.b);
    expect(baseline.dist[edge.a]).toBeCloseTo(edge.lengthMeters, 3);

    // Block edge -> path from a to b must detour
    const blockedLayout = {
      ...layout,
      edges: layout.edges.map(e => (e.id === edge.id ? toggleRoadEdgeClosed(e) : e))
    };
    const blocked = computeShortestPathsToNode(
      blockedLayout.nodes.length,
      buildReverseAdjacency(blockedLayout),
      edge.b
    );
    expect(blocked.dist[edge.a]).toBeGreaterThan(edge.lengthMeters + 1);

    // One-way b -> a only (dir = -1): a -> b must detour while b -> a keeps direct length
    const oneWayBtoA = cycleRoadEdgeOneWay(cycleRoadEdgeOneWay(edge));
    expect(oneWayBtoA.oneWay).toBe(-1);
    const oneWayLayout = {
      ...layout,
      edges: layout.edges.map(e => (e.id === edge.id ? oneWayBtoA : e))
    };
    const revAdj = buildReverseAdjacency(oneWayLayout);
    const toB = computeShortestPathsToNode(oneWayLayout.nodes.length, revAdj, edge.b);
    const toA = computeShortestPathsToNode(oneWayLayout.nodes.length, revAdj, edge.a);
    expect(toB.dist[edge.a]).toBeGreaterThan(edge.lengthMeters + 1);
    expect(toA.dist[edge.b]).toBeCloseTo(edge.lengthMeters, 3);

    // Width cycle works across lane -> street -> arterial -> lane
    const w1 = cycleRoadEdgeWidth(edge);
    const w2 = cycleRoadEdgeWidth(w1);
    const w3 = cycleRoadEdgeWidth(w2);
    expect(w3.kind).toBe(edge.kind);
  });

  it("moves resident and supply cart dots along roads and accumulates flow and deliveries", () => {
    const layout = generateCityLayout("circle", 1, 320);
    const shops = buildSpreadShops(layout);
    const coverage = evaluateCoverage(layout, shops);
    const allNextHops = computeAllNodeNextHops(layout);
    const edgeLookup = buildEdgeLookup(layout);
    const sim = createSimulationState(layout, shops, coverage, 200, 40, 7);

    for (let i = 0; i < 160; i++) {
      stepSimulation(sim, layout, shops, coverage, allNextHops, edgeLookup, 0.1);
    }

    const totalFlow = sim.edgeFlow.reduce((sum, v) => sum + v, 0);
    expect(totalFlow).toBeGreaterThan(0);
    expect(sim.tripsCompleted).toBeGreaterThan(0);
    expect(sim.deliveriesCompleted).toBeGreaterThan(0);
  });

  it("lowers nearby comfort for tanneries and keeps non-public nuisance facilities free of resident foot traffic", () => {
    const layout = generateCityLayout("circle", 1, 320);
    const centerNode = layout.nodes.find(n => n.isCenter) ?? layout.nodes[0];
    const baseShops = [
      { id: 1, type: "bakery" as const, x: centerNode.x, y: centerNode.y, roadNodeId: centerNode.id },
      { id: 2, type: "well" as const, x: centerNode.x + 10, y: centerNode.y, roadNodeId: centerNode.id }
    ];
    const withTannery = [
      ...baseShops,
      { id: 3, type: "tannery" as const, x: centerNode.x, y: centerNode.y, roadNodeId: centerNode.id }
    ];

    const baseReport = evaluateCoverage(layout, baseShops);
    const tanneryReport = evaluateCoverage(layout, withTannery);

    expect(tanneryReport.averageComfort).toBeLessThan(baseReport.averageComfort);
    expect(tanneryReport.byType.tannery.affectedPeople).toBeGreaterThan(0);
    expect(tanneryReport.byType.tannery.coveredPeople).toBe(0);

    // Residents must never pick tannery as a destination even when only tannery + kiln exist
    const nuisanceOnly = [
      { id: 10, type: "tannery" as const, x: centerNode.x, y: centerNode.y, roadNodeId: centerNode.id },
      { id: 11, type: "kiln" as const, x: centerNode.x + 15, y: centerNode.y, roadNodeId: centerNode.id }
    ];
    const nuisanceCov = evaluateCoverage(layout, nuisanceOnly);
    const allNextHops = computeAllNodeNextHops(layout);
    const edgeLookup = buildEdgeLookup(layout);
    const sim = createSimulationState(layout, nuisanceOnly, nuisanceCov, 120, 24, 9);

    for (let i = 0; i < 80; i++) {
      stepSimulation(sim, layout, nuisanceOnly, nuisanceCov, allNextHops, edgeLookup, 0.1);
    }

    for (const agent of sim.agents) {
      expect(agent.targetShopId).toBeNull();
    }
    // Logistics carts still deliver to tanneries and kilns
    expect(sim.carts.some(c => c.targetShopId === 10 || c.targetShopId === 11)).toBe(true);
  });
});
