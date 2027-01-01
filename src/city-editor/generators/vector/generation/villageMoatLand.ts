import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { TOWN_MOAT_ID } from "./townMoatIds";

/** The ground a Japanese village's moat rings; undefined for any other town. */
export function villageMoatLand(doc: Pick<VectorCityDocument, "context" | "paths">): VectorPolygon | undefined {
  const moat = doc.paths[TOWN_MOAT_ID];
  if (doc.context.requestedSettings?.plotFabric !== "jp-moated-village" || !moat) return undefined;
  return {
    outer: samplePath(moat)
      .map(s => s.point)
      .slice(0, -1),
    holes: []
  };
}

/** The site's land the town stands on: a moated village stands within its moat, and the round site by it is fields. */
export function townSiteLand(doc: Pick<VectorCityDocument, "context" | "paths" | "site">): VectorPolygon[] {
  // A post town stands along its road alone: the round site at its middle is fields.
  if (doc.context.requestedSettings?.plotFabric === "jp-road-town") return [];
  const within = villageMoatLand(doc);
  return within ? [within] : (doc.site?.domain ?? []);
}
