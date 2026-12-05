import { describe, expect, it } from "vitest";
import { TECHNOLOGY_DEFINITIONS } from "../../../generators/technologyDefinitions";
import { TECHNOLOGY_DOMAINS } from "../../../generators/technologyTypes";
import { buildTechnologyGraph } from "./technologyGraph";
import { buildTechTree3dLayout, createDomainForce } from "./tree3dLayout";

const graph = buildTechnologyGraph(TECHNOLOGY_DEFINITIONS);

describe("technology domains", () => {
  it("every shipped definition names a known domain", () => {
    const known = new Set<string>(TECHNOLOGY_DOMAINS);
    const missing = TECHNOLOGY_DEFINITIONS.filter(d => !d.domain || !known.has(d.domain)).map(d => d.id);
    expect(missing).toEqual([]);
  });
});

describe("buildTechTree3dLayout", () => {
  const layout = buildTechTree3dLayout(graph, TECHNOLOGY_DOMAINS);
  const byId = new Map(layout.nodes.map(n => [n.id, n]));

  it("is deterministic for the same graph", () => {
    expect(buildTechTree3dLayout(graph, TECHNOLOGY_DOMAINS)).toEqual(layout);
  });

  it("pins every prerequisite before its dependent on the time axis", () => {
    for (const edge of graph.edges) {
      expect(byId.get(edge.target)?.fx as number).toBeGreaterThan(byId.get(edge.source)?.fx as number);
    }
  });

  it("keeps era bands in order without overlap", () => {
    for (let i = 1; i < layout.eraBands.length; i++) {
      expect(layout.eraBands[i].xStart).toBeGreaterThan(layout.eraBands[i - 1].xEnd);
    }
  });

  it("gives each domain its own target point", () => {
    const targets = new Map<string, string>();
    for (const node of graph.nodes) {
      const seed = byId.get(node.id);
      targets.set(node.domain as string, `${seed?.targetY.toFixed(3)},${seed?.targetZ.toFixed(3)}`);
    }
    expect(new Set(targets.values()).size).toBe(targets.size);
  });
});

describe("createDomainForce", () => {
  it("accelerates a node toward its target and ignores nodes without one", () => {
    const pulled = { y: 0, z: 0, vy: 0, vz: 0, targetY: 10, targetZ: -10 };
    const free = { y: 5, z: 5, vy: 0, vz: 0 };
    const force = createDomainForce(0.1);
    force.initialize([pulled, free]);
    force(1);
    expect(pulled.vy).toBeCloseTo(1);
    expect(pulled.vz).toBeCloseTo(-1);
    expect(free).toEqual({ y: 5, z: 5, vy: 0, vz: 0 });
  });
});
