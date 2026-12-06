import { create } from "zustand";
import type { BalanceSnapshot } from "@/extensions/economy/generators/balanceSnapshot";
import type { GoodBalanceInterval, GoodFlowAttribution } from "@/extensions/economy/generators/goodsBalanceLedger";
import type { MonthlySettlementReport } from "@/extensions/economy/generators/settlementReport";

/** Settlement reports kept (ten years of months, about 115 KB each as JSON): the oldest are dropped. */
export const MAX_SETTLEMENT_REPORTS = 120;

/**
 * Session-scoped time series of `BalanceSnapshot`s for the Balance History dialog/CSV export
 * (`controllers/balance-history.ts`). Not persisted into the map save file or `localStorage` —
 * a fresh map (or a reload) starts an empty history, matching `useDebugSnapshotState`'s scope.
 */
interface BalanceHistoryState {
  snapshots: BalanceSnapshot[];
  intervals: GoodBalanceInterval[];
  attributions: GoodFlowAttribution[];
  /** The latest MAX_SETTLEMENT_REPORTS, one per economy settlement since the map became ready (generators/settlementReport.ts). */
  settlementReports: MonthlySettlementReport[];
  addSnapshot: (snapshot: BalanceSnapshot) => void;
  addGoodsBalance: (intervals: readonly GoodBalanceInterval[], attributions: readonly GoodFlowAttribution[]) => void;
  addSettlementReport: (report: MonthlySettlementReport) => void;
  clear: () => void;
}

export const useBalanceHistoryState = create<BalanceHistoryState>(set => ({
  snapshots: [],
  intervals: [],
  attributions: [],
  settlementReports: [],
  addSnapshot: snapshot => set(state => ({ snapshots: [...state.snapshots, snapshot] })),
  addGoodsBalance: (intervals, attributions) =>
    set(state => ({
      intervals: [...state.intervals, ...intervals],
      attributions: [...state.attributions, ...attributions]
    })),
  addSettlementReport: report =>
    set(state => ({ settlementReports: [...state.settlementReports, report].slice(-MAX_SETTLEMENT_REPORTS) })),
  clear: () => set({ snapshots: [], intervals: [], attributions: [], settlementReports: [] })
}));
