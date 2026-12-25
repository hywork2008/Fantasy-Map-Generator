import { mapDocumentAnchors } from "@/city-editor/generators/vector/editing/anchors";
import { proposeSquareBridge } from "@/city-editor/generators/vector/editing/network";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { bridgeGeometry, distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater, vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { fortKeepsToItsBank } from "./castleChoice";
import { isFerryRiver } from "./ferries";
import { vectorSettlementGroupOf } from "./settlementGroup";
import { TOWN_MOAT_ID } from "./townMoat";

/** A town bridge over every river of the site that has none, as near the centre as one crosses squarely. `before`: the
 * paths the generation was given. */
export function bridgeRivers(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  before: ReadonlySet<string>,
  diagnostics: VectorGeneration["diagnostics"]
): VectorCityDocument {
  const center = doc.site!.center;
  let bridgeNumber = 0;
  for (const river of Object.values(doc.paths).filter(p => p.role === "river" && p.id !== TOWN_MOAT_ID)) {
    // A bastioned town's routes bridge the river out beyond the works (P9h-4): the town still needs its own bridge.
    const fortress = !!Object.keys(doc.environment?.defenses ?? {}).length;
    if (
      Object.values(doc.connections.bridges).some(
        b =>
          b.riverAnchor?.pathId === river.id &&
          (!fortress || containsRegion(doc.site!.domain, evaluateAnchor(river, b.riverAnchor)))
      )
    )
      continue;
    // A river FMG crosses by ferry has no bridge of the period; its roads end at ferry landings (P5b-4).
    if (isFerryRiver(doc, river)) continue;
    // A fort keeping to its own bank builds no bridge of its own (`fortKeepsToItsBank`).
    if (fortKeepsToItsBank(vectorSettlementGroupOf(settings) === "fort", doc.site)) continue;
    const samples = samplePath(river).filter(s => containsRegion(doc.site!.domain, s.point));
    const candidate = samples.sort((a, b) => distance(a.point, center) - distance(b.point, center))[0];
    // Linear paths need interior candidates too; samples intentionally do not densify straight source segments.
    let anchors = candidate ? [candidate.anchor] : [];
    if (river.source.kind === "curve") {
      const candidates = river.source.segments
        .flatMap(s => Array.from({ length: 17 }, (_, i) => ({ pathId: river.id, segmentId: s.id, t: i / 16 })))
        .filter(a => containsRegion(doc.site!.domain, evaluateAnchor(river, a)))
        .sort((a, b) => distance(evaluateAnchor(river, a), center) - distance(evaluateAnchor(river, b), center));
      if (candidates.length) anchors = candidates;
    }
    if (!anchors.length) continue;
    try {
      // Nearest the centre first; where a meander bends too tightly there for a square bridge, the next places
      // along it in turn (docs/plan/ce-outskirts-workshop-sizes.md §8.23).
      let failure: unknown;
      let bridged: VectorCityDocument | undefined;
      for (const anchor of anchors) {
        try {
          bridged = proposeSquareBridge(
            doc,
            anchor,
            settings.roadWidthMeters,
            settings.roadWidthMeters / 2 + settings.clearanceMeters + 2,
            "stone"
          );
          break;
        } catch (error) {
          failure ??= error;
        }
      }
      if (!bridged) throw failure;
      doc = bridged;
      const created = Object.values(doc.connections.bridges).find(
        b => !before.has(b.roadPathId) && !b.roadPathId.startsWith("auto-bridge-road:")
      );
      if (created) {
        const oldId = created.roadPathId;
        let newId = `auto-bridge-road:${bridgeNumber++}`;
        while (Object.hasOwn(doc.paths, newId)) newId = `auto-bridge-road:${bridgeNumber++}`;
        doc.paths[newId] = { ...doc.paths[oldId], id: newId };
        delete doc.paths[oldId];
        mapDocumentAnchors(doc, a => (a.pathId === oldId ? { ...a, pathId: newId } : a));
        for (const edge of Object.values(doc.connections.edges)) if (edge.pathId === oldId) edge.pathId = newId;
        created.roadPathId = newId;
      }
    } catch {
      diagnostics.push({ code: "bridge-unavailable", entityId: river.id, severity: "warning" });
    }
  }
  return doc;
}
/** Throws where a road enters water off a bridge's deck. */
export function assertRoadsBridged(doc: VectorCityDocument) {
  const waters = allVectorWater(doc),
    decks = Object.values(doc.connections.bridges).map(b => ({
      outer: bridgeGeometry(doc, b, vectorWaterSurfaces(doc)).deck,
      holes: []
    }));
  for (const road of Object.values(doc.paths).filter(p => p.role === "road")) {
    const inDomain = regionBoolean([pathSurface(road)], doc.site!.domain, "intersection");
    const exposed = regionBoolean(inDomain, decks, "difference");
    if (regionsOverlap(exposed, waters, 1e-5)) throw new Error(`unbridged-road:${road.id}`);
  }
}
