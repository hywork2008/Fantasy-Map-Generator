/** Same-market, same-cycle paid textile processing. Materials are household-owned during the atomic job. */
export interface TextileCommissionJob {
  burgId: number;
  inputGoodId: number;
  inputUnits: number;
  productGoodId: number;
  productUnits: number;
  materialPayment: number;
  servicePayment: number;
  laborPoints: number;
  weavingLaborPoints?: number;
  tailoringLaborPoints?: number;
  clothGoodId?: number;
  clothUnits?: number;
  /** The dye a dyed cloth took (docs/plan/dyes-lead-pewter-1300.md §2.2). */
  dyeGoodId?: number;
  dyeUnits?: number;
  status: "delivered";
}
export interface TextileCommissionLedger {
  marketId: number;
  year: number;
  month: number;
  garments: number;
  blankets: number;
  garmentSpending: number;
  blanketSpending: number;
  materialSpending: number;
  serviceSpending: number;
  jobs: TextileCommissionJob[];
}
