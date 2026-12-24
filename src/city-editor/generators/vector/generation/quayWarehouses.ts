import { polygonArea } from "@/city-editor/generators/geom";
import { placeQuayWarehouses, quayWarehouseSizes } from "@/city-editor/generators/quayWarehousePlacement";
import { validateVectorCommerce } from "@/city-editor/generators/vector/commerceWorks";
import { regionBoolean, regionsExceed } from "@/city-editor/generators/vector/geometry/regions";
import type { VectorQuayWarehouse } from "@/city-editor/types/vector/commerce";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import { vectorWorksSite } from "./guilds";
import { joinedLand } from "./joinedLand";

/**
 * The port warehouses of an FMG port's economy on its quays (port-freight-queue-and-warehouses.md §6, feature
 * parity P9g-2), by the mesh editor's rules (`placeQuayWarehouses`): a gabled row running back from the wharf, a
 * merchants' compound on the water, storehouses along the bank (on a cut led in from the water) or dock warehouses,
 * nearest the water and the town first, until the profile's ground area stands. The meshless land blocks stand for
 * the mesh editor's land cells; the harbour's quays and yards are reserved ground they keep behind. The site takes
 * in a warehouse standing beyond it.
 */
export function raiseVectorQuayWarehouses(
  doc: VectorCityDocument,
  blocks: VectorBlock[]
): { document: VectorCityDocument; wanted: boolean; placed: number } {
  const site = doc.site,
    profile = site?.descriptor?.economy?.portWarehouse;
  if (!site || !doc.environment?.harbor || !profile || profile.layout === "merchantHouses")
    return { document: doc, wanted: false, placed: 0 };
  const { view, town } = vectorWorksSite(doc, blocks),
    period = doc.context.historicalPeriod ?? "ageOfExploration";
  // A profile asking for less than half a warehouse keeps its goods without one, as in the mesh editor.
  if (!quayWarehouseSizes(profile, period, Math.abs(polygonArea(town))))
    return { document: doc, wanted: false, placed: 0 };
  const stores = placeQuayWarehouses(
    { ...view, wardsUnder: () => new Set(), quaySpots: () => blocks.map(b => b.outer) },
    profile,
    period,
    site.descriptor?.economy?.year ?? 0
  );
  if (!stores.length) return { document: doc, wanted: true, placed: 0 };
  const warehouses = stores.map(
      (w): VectorQuayWarehouse => ({
        ...w,
        id: `harbor:${w.id}`,
        footprint: polygonArea(w.footprint) < 0 ? [...w.footprint].reverse() : w.footprint
      })
    ),
    outside = warehouses
      .map((w): VectorPolygon => ({ outer: w.footprint, holes: [] }))
      .filter(r => regionsExceed([r], site.domain, 1e-3)),
    commerce = doc.environment.commerce ?? { yards: [] };
  const next: VectorCityDocument = {
    ...doc,
    site: outside.length ? { ...site, domain: joinedLand(regionBoolean(site.domain, outside, "union")) } : site,
    environment: { ...doc.environment, commerce: { ...commerce, warehouses } }
  };
  return validateVectorCommerce(next).length
    ? { document: doc, wanted: true, placed: 0 }
    : { document: next, wanted: true, placed: warehouses.length };
}
