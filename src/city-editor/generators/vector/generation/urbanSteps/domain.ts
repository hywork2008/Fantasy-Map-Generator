import { burgageLandFactor } from "@/city-editor/generators/burgage/profiles";
import { vectorHousingCulture } from "@/city-editor/generators/vector/generation/housingCulture";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import type { UrbanProgramme } from "./programme";
import type { VectorUrbanContinuation } from "./run";
import type { UrbanSource } from "./source";

/** The land the town may take, widened by suburbs where a synthetic site is too small for its programme. */
export function urbanDomain(
  { doc, site }: UrbanSource,
  { required, requests }: UrbanProgramme,
  settings: VectorUrbanSettings,
  continuation: VectorUrbanContinuation | undefined
): { domain: VectorPolygon[]; expanded: boolean } {
  const domain = structuredClone(continuation?.domain ?? site.domain);
  // Expansion is a suburb within the synthetic input's known frame; source geometry is never stretched.
  // A roadside village grows along its roads, not by widening a round site (ce-meshless-roadside-burgage-village.md).
  if (
    continuation ||
    isVillageFabric(settings.plotFabric) ||
    !settings.allowExpansion ||
    site.kind !== "synthetic" ||
    site.id !== "synthetic-site" ||
    Object.values(doc.paths).some(p => p.role === "wall" && (p.origin !== "automatic" || p.editPolicy === "fixed"))
  )
    return { domain, expanded: false };
  const area = domain.reduce((n, p) => n + regionArea(p), 0),
    needed =
      required *
        95 *
        burgageLandFactor({
          plotFabric: settings.plotFabric,
          buildingAppearanceProfile: vectorHousingCulture(doc),
          historicalPeriod: doc.context.historicalPeriod
        }) +
      requests.reduce(
        (n, r) => n + r.asset.minimumSite.reduce((n, p) => n + regionArea({ outer: p.outer, holes: [] }), 0) * 1.5,
        0
      ),
    scale = Math.min(
      1.4,
      Math.max(1, Math.sqrt(needed / Math.max(area, 1))),
      ...domain
        .flatMap(p => p.outer)
        .map(p =>
          Math.min(
            Math.abs(p[0] - site.center[0]) > 1e-9
              ? (doc.frame.extentMeters / 2 - 2) / Math.abs(p[0] - site.center[0])
              : Infinity,
            Math.abs(p[1] - site.center[1]) > 1e-9
              ? (doc.frame.extentMeters / 2 - 2) / Math.abs(p[1] - site.center[1])
              : Infinity
          )
        )
    );
  if (scale <= 1) return { domain, expanded: false };
  for (const polygon of domain)
    for (const ring of [polygon.outer, ...polygon.holes])
      for (const p of ring) {
        p[0] = site.center[0] + (p[0] - site.center[0]) * scale;
        p[1] = site.center[1] + (p[1] - site.center[1]) * scale;
      }
  return { domain, expanded: true };
}
