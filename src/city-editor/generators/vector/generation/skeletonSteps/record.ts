import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { generationFingerprint } from "@/city-editor/generators/vector/generation/generationFingerprint";
import { unavailableRoadBearings } from "@/city-editor/generators/vector/generation/input";
import { joinedLand } from "@/city-editor/generators/vector/generation/joinedLand";
import { deriveVectorBlocks } from "@/city-editor/generators/vector/generation/landBlocks";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { SkeletonCastle, SkeletonTown, VectorGenerationResult } from "./run";

/** Validates the skeleton and writes its ledger, with a snapshot of each stage. */
export function recordSkeleton(
  { doc, settings, before, stages, diagnostics, timed }: SkeletonTown,
  castle: SkeletonCastle
): VectorGenerationResult {
  // Land the quays, the market or a mill took in may touch the town's own at a corner; land that does not stays as it is.
  doc.site!.domain = joinedLand(doc.site!.domain);
  doc.revision++;
  assertVectorDocument(doc);
  timed("connections-and-validation/validation");
  stages.push({ id: "skeleton", document: structuredClone(doc) });
  const blocks = deriveVectorBlocks(doc);
  for (const b of blocks)
    if (!b.reachable) diagnostics.push({ code: "land-without-frontage", entityId: b.id, severity: "warning" });
  timed("land-blocks");
  // A requested approach bearing no road of the town comes in from (out to sea, across a meander twice, or ended at a
  // river no bridge could span) is reported.
  for (const bearing of unavailableRoadBearings(doc))
    diagnostics.push({ code: "approach-bearing-unavailable", entityId: `bearing:${bearing}`, severity: "warning" });
  const owned = Object.values(doc.paths).filter(p => !before.has(p.id));
  doc.revision++;
  doc.generation = {
    algorithm: "vector-skeleton-v1",
    sourceRevision: doc.site!.revision,
    // Where the castle stood is kept with the settings, so its 3D is laid out again the same (C7).
    settings: structuredClone(
      settings.castle && doc.environment?.features[CASTLE_FEATURE_ID] && (castle.placement || castle.approach)
        ? {
            ...settings,
            castle: {
              ...settings.castle,
              ...(castle.placement ? { placement: castle.placement } : {}),
              ...(castle.approach ? { resolvedApproach: castle.approach } : {})
            }
          }
        : settings
    ),
    pathRevisions: Object.fromEntries(owned.map(p => [p.id, p.revision])),
    connectionFingerprint: generationFingerprint(doc, new Set(owned.map(p => p.id))),
    blocks,
    diagnostics,
    inputNodes: Object.values(structuredClone(stages[0].document.connections.nodes)),
    inputRevision: doc.revision
  };
  assertVectorDocument(doc);
  stages.push({ id: "regions", document: structuredClone(doc) });
  timed("ledger-validation-and-snapshots");
  return { document: doc, stages };
}
