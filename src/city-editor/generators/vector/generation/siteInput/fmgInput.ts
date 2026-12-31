import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { containsRegion, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorSite } from "@/city-editor/types/vector/generation";
import { FIXED_SITE_CROSSING_BUDGETS, validFixedBurgCrossings } from "@/services/fixedBurgCrossingContract";
import { bridgeSkewTierForPeriod, resolveBridgeSkewLimit } from "@/utils/bridgeSkewPolicy";
import { copy, siteDisk } from "./courses";

/** An FMG city's input under construction: the steps of `siteInput/` lay its waters, roads and bridges in `doc`. */
export interface DescriptorInput {
  doc: VectorCityDocument;
  d: BurgSiteDescriptor;
  fixed: BurgSiteDescriptor["fixedCrossings"];
  site: VectorSite;
  /** Where each certified crossing meets its river, by crossing. */
  witnesses: Map<string, CurveAnchor>;
}

/** The checked descriptor and its empty document. */
export function openDescriptorInput(descriptor: BurgSiteDescriptor): DescriptorInput {
  const d = structuredClone(descriptor),
    fixed = d.fixedCrossings;
  if (fixed && !validFixedBurgCrossings(fixed, FIXED_SITE_CROSSING_BUDGETS)) throw new Error("fixed-input-invalid");
  if (!(d.frame.extentMeters > 0 && d.frame.cityRadiusMeters > 0 && d.frame.metersPerMapUnit > 0))
    throw new Error("site-frame");
  if (d.regionalSurface?.unknown.some(r => containsRegion([{ outer: r, holes: [] }], [0, 0])))
    throw new Error("site-unknown");
  const doc = createVectorDocument(d.burg.seed, d.frame.extentMeters);
  doc.context.historicalPeriod = d.historicalPeriod ?? "highMedieval";
  doc.context.targetPopulation = Math.max(0, Math.round(d.burg.population));
  const allowance = resolveBridgeSkewLimit(doc.context.historicalPeriod, d.transport);
  doc.context.bridgeSkewTier = Math.max(
    bridgeSkewTierForPeriod(doc.context.historicalPeriod),
    allowance > 25 ? 2 : allowance > 20 ? 1 : 0
  ) as 0 | 1 | 2;
  // Exporters already recenter local geometry and originMapUnits; the historical offset is provenance.
  const center: Point = [0, 0],
    site: VectorSite = {
      kind: "fmg",
      id: `fmg-burg:${d.burg.id}`,
      revision: fixed?.revision ?? 0,
      transform: {
        originMapUnits: copy(d.frame.originMapUnits),
        metersPerMapUnit: d.frame.metersPerMapUnit,
        localAxes: "east-north"
      },
      center,
      domain: [siteDisk(center, d.frame.cityRadiusMeters)],
      water: [],
      fixedPaths: [],
      crossings: [],
      descriptor: d
    };
  if (d.regionalSurface?.unknown.length)
    site.domain = regionBoolean(
      site.domain,
      d.regionalSurface.unknown.map(r => ({ outer: r.map(copy), holes: [] })),
      "difference"
    );
  return { doc, d, fixed, site, witnesses: new Map() };
}
