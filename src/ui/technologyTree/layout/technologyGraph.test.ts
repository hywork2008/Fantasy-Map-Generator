import { describe, expect, it } from "vitest";
import { TECHNOLOGY_DEFINITIONS } from "../../../generators/technologyDefinitions";
import { assignTechnologyRanks } from "./ranks";
import { buildTechnologyGraph, extractFocusSubgraph } from "./technologyGraph";

describe("assignTechnologyRanks", () => {
  it("keeps eras in separate blocks and steps same-era chains forward", () => {
    const ranks = assignTechnologyRanks({
      nodes: [
        { id: "a", era: 0 },
        { id: "b", era: 0 },
        { id: "c", era: 1 },
        { id: "d", era: 1 }
      ],
      edges: [
        { source: "a", target: "b" },
        { source: "a", target: "d" },
        { source: "c", target: "d" }
      ]
    });
    expect(Object.fromEntries(ranks)).toEqual({ a: 0, b: 1, c: 2, d: 3 });
  });

  it("rejects a prerequisite from a later era", () => {
    expect(() =>
      assignTechnologyRanks({
        nodes: [
          { id: "a", era: 1 },
          { id: "b", era: 0 }
        ],
        edges: [{ source: "a", target: "b" }]
      })
    ).toThrow(/later than/);
  });

  it("orders every real prerequisite edge forward in time", () => {
    const graph = buildTechnologyGraph(TECHNOLOGY_DEFINITIONS);
    const ranks = assignTechnologyRanks(graph);
    for (const edge of graph.edges) {
      expect(ranks.get(edge.target) as number).toBeGreaterThan(ranks.get(edge.source) as number);
    }
  });
});

describe("extractFocusSubgraph", () => {
  it("keeps the focus and its prerequisite chain but no unrelated siblings", () => {
    const focus = extractFocusSubgraph(buildTechnologyGraph(TECHNOLOGY_DEFINITIONS), "massFirearms", 3);
    const ids = new Set(focus.nodes.map(n => n.id));
    for (const id of ["massFirearms", "cornedPowder", "cannonFoundry", "commercialFinance", "blackPowder"]) {
      expect(ids.has(id)).toBe(true);
    }
    // gunpowderFortification shares blackPowder as an ancestor but is neither ancestor nor descendant.
    expect(ids.has("gunpowderFortification")).toBe(false);
  });
});

describe("buildTechnologyGraph supersessions", () => {
  it("keeps supersession links out of the prerequisite edges and marks erroneous nodes", () => {
    const graph = buildTechnologyGraph(TECHNOLOGY_DEFINITIONS);
    expect(graph.supersessions).toContainEqual({
      source: "numericalClinicalMethod",
      target: "therapeuticBloodletting"
    });
    expect(graph.edges).not.toContainEqual({ source: "numericalClinicalMethod", target: "therapeuticBloodletting" });
    expect(graph.nodes.find(n => n.id === "therapeuticBloodletting")?.validity).toBe("erroneous");
    expect(graph.nodes.find(n => n.id === "numericalClinicalMethod")?.validity).toBeUndefined();
  });
});
