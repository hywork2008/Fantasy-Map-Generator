import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { buildLandCellGeometry } from "../adapters/deckDataAdapters";
import type { FlatLandTopology } from "../flatLandTopology";
import { inProcessLandTopologyProjectionAdapter } from "../landTopologyProjectionAdapter";

const landTopologyCache: { signature: string; topology: FlatLandTopology | null } = { signature: "", topology: null };

const pendingLandTopologySignatures = new Set<string>();

const emptyLandTopology: FlatLandTopology = {
  cellIds: new Uint32Array(),
  polygonOffsets: new Uint32Array([0]),
  coordinates: new Float32Array(),
  isFringe: new Uint8Array()
};

/** Lets an asynchronous projection adapter prevent the synchronous fallback from blocking a frame. */
export function markLandTopologyProjectionPending(signature: string): void {
  pendingLandTopologySignatures.add(signature);
}

/** Publishes a revision-fixed topology returned by an asynchronous projection adapter. */
export function primeLandTopologyCache(signature: string, topology: FlatLandTopology): void {
  landTopologyCache.signature = signature;
  landTopologyCache.topology = topology;
  pendingLandTopologySignatures.delete(signature);
}

/** Restores the synchronous fallback after a worker projection failure. */
export function clearPendingLandTopologyProjection(signature: string): void {
  pendingLandTopologySignatures.delete(signature);
}

export function clearLandTopologyCache(): void {
  landTopologyCache.signature = "";
  landTopologyCache.topology = null;
  pendingLandTopologySignatures.clear();
}

export function estimateLandTopologyBytes(): number {
  const topology = landTopologyCache.topology;
  return topology
    ? topology.cellIds.byteLength + topology.polygonOffsets.byteLength + topology.coordinates.byteLength
    : 0;
}

/**
 * The land topology for this frame, and the suffix that the signature of every layer made from it must
 * carry: empty, or a tag while the projection for the signature is still being computed.
 */
export function resolveLandTopology(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  signature: string
): { landCells: FlatLandTopology; landTopologySuffix: string } {
  // Shared land topology is renderer-derived CSR data: all land overlays share a single flat
  // coordinate buffer, then materialize only their own semantic/color projection. Precipitation
  // intentionally uses grid-cell circles instead of this mesh, matching the SVG renderer.
  // Checked before the call below: while pending, getCachedLandTopology() returns the last
  // resolved topology (stale-while-revalidate) rather than blocking the frame or going blank —
  // that data is intentionally NOT the same as this signature's eventual resolved result, so it
  // must never be cached under the same signature every land-derived layer will use once the
  // projection actually resolves. Revision-based signatures don't change between "still pending"
  // and "resolved" for the same commit, so without this tag the stale-topology render would
  // poison getCachedDeckData()'s cache for that signature permanently: every later render, even
  // long after the real topology arrives, would keep hitting the stale cached entry.
  const isLandTopologyPending = pendingLandTopologySignatures.has(signature);
  const landCells = getCachedLandTopology(signature, () =>
    inProcessLandTopologyProjectionAdapter.project(buildLandCellGeometry(worldContext, viewContext.focusScope))
  );
  const landTopologySuffix = isLandTopologyPending ? "|topo:pending" : "";
  return { landCells, landTopologySuffix };
}

function getCachedLandTopology(signature: string, build: () => FlatLandTopology): FlatLandTopology {
  if (landTopologyCache.signature !== signature || !landTopologyCache.topology) {
    // A fresh projection for this signature is still in flight (e.g. every frame of a vertex
    // drag). Keep showing the last resolved topology instead of an empty placeholder so
    // land-derived layers don't flash to bare ocean/lake color on every intermediate frame —
    // only the very first render before anything has ever resolved has nothing to fall back to.
    if (pendingLandTopologySignatures.has(signature)) return landTopologyCache.topology ?? emptyLandTopology;
    landTopologyCache.signature = signature;
    landTopologyCache.topology = build();
  }
  return landTopologyCache.topology;
}
