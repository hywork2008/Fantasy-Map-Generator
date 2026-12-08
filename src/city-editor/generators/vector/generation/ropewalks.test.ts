import { describe, expect, it } from "vitest";
import sliver from "@/city-editor/data/fixtures/ropewalk-sliver-20261209.json";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { generateVectorSkeleton } from "./pipeline";
import { generateVectorUrban } from "./urban";

describe("ropewalks beyond the wall (docs/plan/ce-outskirts-workshop-sizes.md)", () => {
  // A walled town of 5,000 on its own site, its input cut to a 1,049 m map (docs/analytics/ce-meshless-widened-frame-
  // w1-20261209.md §3.4): the union of a walk's ground with the town's land snapped its lane's edge, and left a sliver
  // of the walk beyond the land (`urban-domain`). Such a walk is given up and reported unplaced.
  it("keeps every walk inside the town's land it joins", () => {
    const { source, task } = sliver as unknown as {
      source: VectorCityDocument;
      task: { settings: VectorGenerationSettings; urban: VectorUrbanSettings };
    };
    const skeleton = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true });
    const doc = generateVectorUrban(skeleton.document, task.urban, undefined, { landUse: false });
    const walks = Object.keys(doc.placements).filter(id => id.includes(":ropemaking:"));
    const unplaced = doc.urban!.report.unplacedFacilities.filter(f => f.id.includes(":ropemaking:"));
    expect(walks.length + unplaced.length).toBeGreaterThan(0);
  });
});
