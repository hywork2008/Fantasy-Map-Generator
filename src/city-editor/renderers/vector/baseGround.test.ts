import { expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { baseGroundLayer } from "./baseGround";

const square = (half: number): Point[] => [
  [-half, -half],
  [half, -half],
  [half, half],
  [-half, half]
];

const draw = (doc: VectorCityDocument) => {
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs"),
    layer = baseGroundLayer(defs, 1, doc, {
      frame: { center: [0, 0], extent: 400 },
      paper: "#ece6d9",
      townGround: "url(#town)"
    });
  return { defs, fills: [...layer.children].map(e => e.getAttribute("fill")) };
};

it("covers the sheet of a sited town with turf, its built-up land with earth and a castle's surroundings with turf", () => {
  const doc = createVectorDocument();
  expect(draw(doc).fills).toEqual(["#ece6d9"]);
  const town = {
      ...doc,
      site: { center: [0, 0], domain: [{ outer: square(100), holes: [] }], water: [] },
      environment: { features: { c: { kind: "castle", boundary: { outer: square(20), holes: [] } } }, hidden: [] }
    } as unknown as VectorCityDocument,
    turf = "url(#ce-vector-ground-1-turf)",
    { defs, fills } = draw(town);
  expect(fills).toEqual(["#ece6d9", turf, "url(#town)", turf]);
  expect(defs.querySelector("#ce-vector-ground-1-turf")).not.toBeNull();
  // The ground does not change when the open land arrives or is hidden.
  const landUse = { landClass: "desert", zones: [] },
    dressed = { ...town, environment: { ...town.environment, landUse } } as unknown as VectorCityDocument;
  expect(draw(dressed).defs.innerHTML).toBe(defs.innerHTML);
});
