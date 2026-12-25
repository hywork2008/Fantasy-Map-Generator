import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { contourFaults, deriveVectorBlocks } from "./landBlocks";
import { HARBOR_MARKET_ID, raiseVectorHarborMarket } from "./market";
import { raiseVectorPortLand } from "./portLand";
import { raiseVectorQuayWarehouses } from "./quayWarehouses";
import { GENERATED_HARBOR_ID, raiseVectorHarbor } from "./seaHarbor";

/** Free stretches of shore, 20 m apart, an unwalled town in uneven blocks tries for its harbour. */
const PORT_STRETCHES = 12;
/** The harbour comes last: its quays link to the laid streets and keep off the walls and precincts (P5b). */
export function raisePortHarbor(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  patches: boolean,
  diagnostics: VectorGeneration["diagnostics"]
): VectorCityDocument {
  // The land blocks are cut round the harbour next. Where the polygon kernel cannot cut them round it, or a block's
  // outline would touch itself, the shores at the fault are left out and the harbour is raised again.
  let outcome = "";
  // A port whose water lies beyond its land takes a port quarter on the shore, reached by a harbour road (P9g-1).
  // Where no harbour can be raised with it, the town's own shore is tried without it.
  const landward = doc,
    port = raiseVectorPortLand(doc),
    tries: (() => { document: VectorCityDocument; reachMeters?: number } | undefined)[] =
      port.document === landward ? [() => port] : [() => port, () => ({ document: landward })];
  // Last, a port quarter laid as a fallback (`raiseVectorPortLand`): where the town's edge runs too near the shore,
  // its wall stops at the shore, or the shore turns before a village.
  tries.push(() => {
    const fallback = raiseVectorPortLand(landward, true);
    return fallback.document === landward ? undefined : fallback;
  });
  // An unwalled town in uneven blocks then looks along the shore.
  if (patches)
    for (let stretch = 1; stretch <= PORT_STRETCHES; stretch++)
      tries.push(() => {
        const along = raiseVectorPortLand(landward, true, stretch);
        return along.document === landward ? undefined : along;
      });
  for (const next of tries) {
    const tried = next();
    if (!tried) continue;
    const avoid: Point[] = [];
    let failure = "harbor-geometry";
    doc = tried.document;
    for (let attempt = 0; attempt < 4; attempt++) {
      const harbor = raiseVectorHarbor(doc, settings, avoid, tried.reachMeters);
      if (!("document" in harbor)) {
        failure = attempt ? "harbor-geometry" : harbor.failure;
        break;
      }
      let faults: Point[];
      try {
        faults = deriveVectorBlocks(harbor.document).flatMap(b => [b.outer, ...b.holes].flatMap(contourFaults));
      } catch (error) {
        faults = [...String(error).matchAll(/\[(-?[\d.]+),\s*(-?[\d.]+)\]/g)].map(m => [Number(m[1]), Number(m[2])]);
        if (!faults.length) break;
      }
      if (!faults.length) {
        doc = harbor.document;
        failure = "";
        break;
      }
      avoid.push(...faults);
    }
    if (!failure) {
      outcome = "";
      break;
    }
    // The first try's failure is the one reported: the port quarter is the harbour's own ground.
    outcome ||= failure;
  }
  if (outcome) {
    // No harbour: the port quarter laid for it goes too.
    doc = landward;
    diagnostics.push({ code: "harbor-unplaced", entityId: outcome, severity: "warning" });
  }
  return doc.environment?.harbor ? raiseHarborTrade(doc, diagnostics) : doc;
}
/** What trades on a raised harbour: its fish market and its warehouses. */
function raiseHarborTrade(doc: VectorCityDocument, diagnostics: VectorGeneration["diagnostics"]): VectorCityDocument {
  // A port's fish market behind its quays (P9f-3), unless the land blocks cannot be cut round it.
  const before = structuredClone(doc),
    known = new Set(validateVectorDocument(doc));
  let marketReason: string | undefined;
  let placed = raiseVectorHarborMarket(doc, reason => {
    marketReason = reason;
  });
  if (placed)
    try {
      if (
        deriveVectorBlocks(doc).some(b => [b.outer, ...b.holes].some(r => contourFaults(r).length)) ||
        validateVectorDocument(doc).some(e => !known.has(e))
      ) {
        placed = false;
        marketReason = "invalid";
      }
    } catch {
      placed = false;
      marketReason = "invalid";
    }
  if (!placed) {
    doc = before;
    diagnostics.push({
      code: "harbor-market-unplaced",
      entityId: HARBOR_MARKET_ID,
      severity: "warning",
      ...(marketReason ? { reason: marketReason } : {})
    });
  }
  // The port's warehouses on its quays, by its economy's port profile (P9g-2).
  const stored = raiseVectorQuayWarehouses(doc, deriveVectorBlocks(doc));
  doc = stored.document;
  if (stored.wanted && !stored.placed)
    diagnostics.push({ code: "warehouse-unplaced", entityId: GENERATED_HARBOR_ID, severity: "warning" });
  return doc;
}
