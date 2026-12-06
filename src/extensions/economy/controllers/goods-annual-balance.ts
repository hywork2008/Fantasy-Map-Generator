/** CSV export of the goods annual balance (docs/plan/goods-annual-balance.md). */

import {
  type GoodsBalanceGroup,
  getGoodsAnnualBalance,
  SUPPLY_GROUPS,
  USE_GROUPS
} from "@/extensions/economy/generators/goodsAnnualBalance";
import { downloadFile, getFileName } from "@/extensions/hostUi";
import { csvDocument } from "./economyCsv";

const CSV_GROUPS: readonly GoodsBalanceGroup[] = [...SUPPLY_GROUPS, ...USE_GROUPS, "tradeIn", "tradeOut", "other"];

/** One row per good: groups, supply, uses, unused and demand, in units and in value, then every entry. */
export function downloadGoodsAnnualBalanceCsv(scope: "world" | number): void {
  const view = getGoodsAnnualBalance({ scope });
  const entryKeys = [...new Set(view.rows.flatMap(row => Object.keys(row.entries)))].sort((a, b) => a.localeCompare(b));
  const headers = [
    "Good",
    "Months",
    ...CSV_GROUPS.flatMap(group => [`${group} units`, `${group} value`]),
    "supply units",
    "supply value",
    "uses units",
    "uses value",
    "unused units",
    "unused value",
    "stock change units",
    "unrecorded units",
    "demand units",
    ...entryKeys.flatMap(key => [`${key} units`, `${key} value`])
  ];
  const rows = view.rows
    .sort((a, b) => a.goodName.localeCompare(b.goodName))
    .map(row => [
      row.goodName,
      view.months.length,
      ...CSV_GROUPS.flatMap(group => row.groups[group]),
      ...row.supply,
      ...row.uses,
      ...row.unused,
      row.stockChange,
      row.unrecorded,
      row.demand,
      ...entryKeys.flatMap(key => row.entries[key] ?? [0, 0])
    ]);
  const name = scope === "world" ? "GoodsAnnualBalance" : `GoodsAnnualBalance-state${scope}`;
  downloadFile(csvDocument(headers, rows), `${getFileName(name)}.csv`);
}
