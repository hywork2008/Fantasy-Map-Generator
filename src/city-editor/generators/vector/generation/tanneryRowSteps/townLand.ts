import { isSimplePolygon } from "@/city-editor/generators/geom";
import { regionBoolean, regionsExceed } from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

const allSimple = (regions: VectorPolygon[]) =>
  regions.every(p => [p.outer, ...p.holes].every(ring => simpleContour(ring, true) && isSimplePolygon(ring, 1e-12)));

/**
 * Joins the row's ground to the town's land: a yard beyond the site disk or the wall's clipped domain is still the town.
 * A yard whose ground cannot join it leaves the document and `placed`.
 */
export function joinTownLand(doc: VectorCityDocument, placed: string[]): void {
  if (!placed.length) return;
  const { domain } = doc.site!,
    groundOf = (id: string) => doc.placements[id].building!.reserved;
  let grown = regionBoolean([...domain, ...placed.flatMap(groundOf)], [], "union");
  // A union that will not stay simple is grown yard by yard: a yard whose ground cannot join the town's land stays
  // only if it already stands inside it.
  if (!allSimple(grown)) {
    grown = domain;
    for (const id of placed.splice(0)) {
      const ground = groundOf(id),
        next = regionBoolean([...grown, ...ground], [], "union");
      if (allSimple(next)) {
        grown = next;
        placed.push(id);
      } else if (!regionsExceed(ground, grown, 1e-6)) placed.push(id);
      else delete doc.placements[id];
    }
  }
  // In place: the urban pass keeps the same array as its recorded domain.
  domain.splice(0, domain.length, ...grown);
}
