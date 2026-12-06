export type ProcurementOrderStatus = "open" | "assigned" | "inTransit" | "fulfilled" | "blocked" | "cancelled";
/**
 * `noRiverBarge`: the route has a river leg and the dispatching market had no free barge.
 * `belowRiverCargoMinimum`: before steam a barge is broken up downstream, so its freight must at
 * least pay the wrights who build it; the request is smaller than that.
 */
export type ProcurementOrderBlockedReason =
  | "noDomesticSupply"
  | "foreignPolicy"
  | "noRoute"
  | "noRiverBarge"
  | "belowRiverCargoMinimum"
  | "insufficientTreasury";
/** The demand system that owns this state-funded material movement. */
/** `debug`: a debug command's order (docs/plan/simulation-debug-commands.md §5.6). */
export type ProcurementOrderPurpose = "shipbuilding" | "metallurg" | "debug";

export interface ProcurementOrder {
  id: number;
  stateId: number;
  destinationMarketId: number;
  goodId: number;
  requestedUnits: number;
  fulfilledUnits: number;
  maxLandedUnitPrice: number;
  status: ProcurementOrderStatus;
  sourceMarketId?: number;
  caravanId?: number;
  blockedReason?: ProcurementOrderBlockedReason;
  /** Demand signals received while the order remains unfulfilled. */
  priorityCycles?: number;
  /** Omitted on older saves; those orders are shipbuilding orders. */
  purpose?: ProcurementOrderPurpose;
}
