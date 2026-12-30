/** The castle precinct's reservation while the streets are laid (P4e). A leaf module: the wall and bastion steps read
 * it without importing the castle's generator. */
export const CASTLE_SITE_ID = "castle-site";
/** The generated castle's feature. */
export const CASTLE_FEATURE_ID = "feature:castle";
/** The dry bridge over the ditch before a fort's gate. */
export const FORT_GATE_BRIDGE_ID = `${CASTLE_FEATURE_ID}:gate-span`;
/** The footway from the postern of a castle on the town wall to the nearest road outside. */
export const CASTLE_POSTERN_ID = `${CASTLE_FEATURE_ID}:postern`;
/** Whether a gate is that postern, not a way into the town. */
export const isCastlePostern = (
  doc: Pick<import("@/city-editor/types/vector/document").VectorCityDocument, "connections">,
  gate: { nodeId: string }
): boolean => !!doc.connections.nodes[gate.nodeId]?.anchors.some(a => a.pathId === CASTLE_POSTERN_ID);
