import { stateFiscalReportStore } from "@/extensions/economy/state/stateFiscalReportStore";
import { bindStore } from "@/store/bindStore";

export * from "@/extensions/economy/state/stateFiscalReportStore";

/** React binding of the simulation-core store (docs/plan/simulation-core-separation.md S4). */
export const useStateFiscalReportState = bindStore(stateFiscalReportStore);
