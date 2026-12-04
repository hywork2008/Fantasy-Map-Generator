import { describe, expect, it } from "vitest";
import { findFeatureUnderCoastline } from "./svgHitPriority";

function buildMap(): Document {
  document.body.innerHTML = `
    <svg><g id="viewbox">
      <g id="rivers"><path id="river3"></path></g>
      <g id="coastline"><g id="sea_island"><use class="coastline-hit" data-f="1"></use></g></g>
      <g id="routes"><g id="roads"><path id="route7"></path></g></g>
    </g></svg>`;
  return document;
}

function stubHits(doc: Document, ids: string[]): void {
  doc.elementsFromPoint = () => ids.map(sel => doc.querySelector(sel)!).filter(Boolean);
}

describe("findFeatureUnderCoastline", () => {
  it("prefers a river beneath the coastline hit stroke", () => {
    const doc = buildMap();
    stubHits(doc, [".coastline-hit", "#river3", "#viewbox"]);
    const hit = findFeatureUnderCoastline(doc.querySelector(".coastline-hit"), 0, 0, doc);
    expect(hit?.kind).toBe("river");
    expect(hit?.el.id).toBe("river3");
  });

  it("prefers a route over a river when both lie beneath the coastline", () => {
    const doc = buildMap();
    stubHits(doc, [".coastline-hit", "#river3", "#route7"]);
    const hit = findFeatureUnderCoastline(doc.querySelector(".coastline-hit"), 0, 0, doc);
    expect(hit?.kind).toBe("route");
    expect(hit?.el.id).toBe("route7");
  });

  it("keeps the coastline when nothing smaller is under the pointer", () => {
    const doc = buildMap();
    stubHits(doc, [".coastline-hit", "#viewbox"]);
    expect(findFeatureUnderCoastline(doc.querySelector(".coastline-hit"), 0, 0, doc)).toBeNull();
  });

  it("ignores targets outside the coastline", () => {
    const doc = buildMap();
    stubHits(doc, ["#river3"]);
    expect(findFeatureUnderCoastline(doc.querySelector("#river3"), 0, 0, doc)).toBeNull();
  });
});
