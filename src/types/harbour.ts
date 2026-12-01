/**
 * Harbour model (docs/plan/fmg-harbour-model.md §4). A harbour is the one place a town meets
 * one body of water: its quay on the drawn shore (or the physical river bank), the water it
 * faces and the vessels it receives. Stage H1 derives harbours read-only from the legacy port
 * flags (`burg.port`, `waterAccess.port.*`) and town positions; from H3 they become the source.
 */

export type HarbourKind = "sea" | "lake" | "river" | "estuary";
export type HarbourVessel = "sea" | "river";
export type HarbourFrontageKind = "sea" | "lake" | "river";

/** Why a frontage (and so its harbour) does not satisfy H2/H3. */
export type HarbourInvalidReason =
  /** No drawn shore near the town (waterfront check `shore-missing`). */
  | "shore-missing"
  /** The drawn shore lies beyond the quay strip of the town edge (`shore-distance`). */
  | "shore-distance"
  /** The river site is not placed (`river-unresolved`). */
  | "river-unresolved"
  /** The placed bank lies beyond the dry gap of the town edge (`bank-distance`). */
  | "bank-distance"
  /** No quay point could be located on the shore or bank. */
  | "quay-missing"
  /** The quay lies outside the map's `harbourQuayScope` (H2). */
  | "quay-outside-scope";

/** One water frontage behind a harbour (an estuary harbour has a sea and a river frontage). */
export interface HarbourFrontage {
  kind: HarbourFrontageKind;
  /** Map units; null when no quay could be located. */
  quay: [number, number] | null;
  /** Pack cell holding the quay; null when unknown. */
  quayCell: number | null;
  status: "valid" | "invalid";
  reason?: HarbourInvalidReason;
  /** Town edge to shore/bank beyond the allowed gap, for distance failures. */
  excessMeters?: number;
}

export interface Harbour {
  /** Index in the harbour list. */
  i: number;
  burg: number;
  kind: HarbourKind;
  /** Ocean or lake feature id (sea, lake, estuary); null for a river harbour. */
  waterFeature: number | null;
  /** River id (river, estuary). */
  riverId?: number;
  /** The town's cell (H1: the town stands on it; H2: the quay lies in it or an adjacent water cell). */
  cell: number;
  /** Map units, on the drawn shore or physical bank; null when no frontage has a quay. */
  quay: [number, number] | null;
  /** Unit vector from the quay into the water; null with no quay. */
  normal: [number, number] | null;
  /** sea: sea-going ships; river: river craft; estuary: both (cargo is transshipped). */
  vessels: HarbourVessel[];
  status: "valid" | "invalid";
  /** The first failing frontage's reason. */
  reason?: HarbourInvalidReason;
  frontages: HarbourFrontage[];
  /** H1: derived from legacy port flags. */
  source: "port-flags";
}
