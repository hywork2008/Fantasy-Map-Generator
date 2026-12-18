import type React from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { getWorldContext } from "@/extensions/economy/context/economyApi";
import { downloadGoodsAnnualBalanceCsv } from "@/extensions/economy/controllers/goods-annual-balance";
import {
  type GoodsAnnualBalanceRow,
  type GoodsBalanceGroup,
  getGoodsAnnualBalance,
  SUPPLY_GROUPS,
  USE_GROUPS
} from "@/extensions/economy/generators/goodsAnnualBalance";
import { closeDialog, Dialog, useDialogState } from "@/extensions/hostUi";
import "./goodsAnnualBalanceDialog.css";

export const GOODS_ANNUAL_BALANCE_DIALOG_ID = "goodsAnnualBalance";

const GROUP_COLORS: Record<GoodsBalanceGroup, string> = {
  harvested: "#6a994e",
  made: "#386641",
  fromOffMap: "#a7c957",
  unsold: "#d62828",
  usedAsIs: "#277da1",
  processed: "#577590",
  toOffMap: "#90be6d",
  lost: "#8d99ae",
  tradeIn: "#bbb",
  tradeOut: "#bbb",
  other: "#ccc"
};

type Measure = "value" | "units";
type Sorting = "unused" | "supply" | "name";

function format(n: number): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: Math.abs(n) < 10 ? 2 : 0 });
}

const Bar: React.FC<{
  row: GoodsAnnualBalanceRow;
  groups: readonly GoodsBalanceGroup[];
  index: 0 | 1;
  scale: number;
  label: (group: GoodsBalanceGroup) => string;
}> = ({ row, groups, index, scale, label }) => (
  <div className="fmg-goods-balance__bar">
    {groups.map(group => {
      const amount = row.groups[group][index];
      if (!(amount > 0) || !(scale > 0)) return null;
      return (
        <span
          key={group}
          style={{ width: `${(amount / scale) * 100}%`, background: GROUP_COLORS[group] }}
          data-tip={`${label(group)}: ${format(amount)}`}
        />
      );
    })}
  </div>
);

/**
 * Supply and uses of every good over the last twelve complete months, for the world or a state
 * (docs/plan/goods-annual-balance.md). Two bars per good: supply (harvested, made, from off the map,
 * left unsold at the farms) and uses (used as they are, processed, sent off the map, lost). In value
 * every good shares one axis; in units each good is drawn on its own scale.
 */
export const GoodsAnnualBalanceDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has(GOODS_ANNUAL_BALANCE_DIALOG_ID));
  const [scope, setScope] = useState<"world" | number>("world");
  const [measure, setMeasure] = useState<Measure>("value");
  const [sorting, setSorting] = useState<Sorting>("unused");
  const [selected, setSelected] = useState<number | null>(null);
  const [refresh, setRefresh] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh and isOpen re-read the ledger on demand
  const view = useMemo(() => (isOpen ? getGoodsAnnualBalance({ scope }) : null), [isOpen, scope, refresh]);
  const states = isOpen
    ? ((getWorldContext().pack?.states ?? []) as { i: number; name?: string; removed?: boolean }[]).filter(
        state => state?.i && !state.removed
      )
    : [];
  const index: 0 | 1 = measure === "value" ? 1 : 0;
  const label = (group: GoodsBalanceGroup) => t(`extensions.goodsAnnualBalance.groups.${group}`);

  const rows = useMemo(() => {
    const list = [...(view?.rows ?? [])].filter(row => row.supply[index] > 0 || row.uses[index] > 0);
    const share = (row: GoodsAnnualBalanceRow) => (row.supply[index] > 0 ? row.unused[index] / row.supply[index] : 0);
    if (sorting === "name") list.sort((a, b) => a.goodName.localeCompare(b.goodName));
    else if (sorting === "supply") list.sort((a, b) => b.supply[index] - a.supply[index]);
    else list.sort((a, b) => share(b) - share(a) || b.unused[index] - a.unused[index]);
    return list;
  }, [view, sorting, index]);
  const globalScale = Math.max(0, ...rows.map(row => Math.max(row.supply[1], row.uses[1])));
  const detail = rows.find(row => row.goodId === selected) ?? null;

  return (
    <Dialog
      isOpen={isOpen}
      title={t("extensions.titles.goodsAnnualBalance")}
      onClose={() => closeDialog(GOODS_ANNUAL_BALANCE_DIALOG_ID)}
      className="fmg-dialog--table"
      buttons={[
        { label: t("extensions.goodsAnnualBalance.refresh"), onClick: () => setRefresh(n => n + 1) },
        {
          label: t("extensions.goodsAnnualBalance.downloadCsv"),
          onClick: () => downloadGoodsAnnualBalanceCsv(scope),
          disabled: !view?.rows.length
        }
      ]}
    >
      <div className="fmg-goods-balance">
        <div className="d-flex fmg-goods-balance__controls">
          <label className="d-flex">
            {t("extensions.goodsAnnualBalance.scope")}
            <select
              value={String(scope)}
              onChange={e => setScope(e.target.value === "world" ? "world" : Number(e.target.value))}
            >
              <option value="world">{t("extensions.goodsAnnualBalance.world")}</option>
              {states.map(state => (
                <option key={state.i} value={state.i}>
                  {state.name ?? state.i}
                </option>
              ))}
            </select>
          </label>
          <label className="d-flex" data-tip={t("extensions.goodsAnnualBalance.measureTip")}>
            {t("extensions.goodsAnnualBalance.measure")}
            <select value={measure} onChange={e => setMeasure(e.target.value as Measure)}>
              <option value="value">{t("extensions.goodsAnnualBalance.value")}</option>
              <option value="units">{t("extensions.goodsAnnualBalance.units")}</option>
            </select>
          </label>
          <label className="d-flex">
            {t("extensions.goodsAnnualBalance.sorting")}
            <select value={sorting} onChange={e => setSorting(e.target.value as Sorting)}>
              <option value="unused">{t("extensions.goodsAnnualBalance.sortUnused")}</option>
              <option value="supply">{t("extensions.goodsAnnualBalance.sortSupply")}</option>
              <option value="name">{t("extensions.goodsAnnualBalance.sortName")}</option>
            </select>
          </label>
          <span className="dim">{t("extensions.goodsAnnualBalance.months", { count: view?.months.length ?? 0 })}</span>
        </div>
        <div className="d-flex fmg-goods-balance__legend">
          {[...SUPPLY_GROUPS, ...USE_GROUPS].map(group => (
            <span key={group}>
              <i style={{ background: GROUP_COLORS[group] }} />
              {label(group)}
            </span>
          ))}
          <span>
            <i className="fmg-goods-balance__demand-key" />
            {t("extensions.goodsAnnualBalance.demand")}
          </span>
        </div>
        {!rows.length ? (
          <i>{t("extensions.goodsAnnualBalance.empty")}</i>
        ) : (
          <div className="fmg-goods-balance__rows">
            {rows.map(row => {
              const scale = index === 1 ? globalScale : Math.max(row.supply[0], row.uses[0], row.demand ?? 0);
              const unusedShare = row.supply[index] > 0 ? row.unused[index] / row.supply[index] : 0;
              return (
                <div
                  key={row.goodId}
                  className={`fmg-goods-balance__row${row.goodId === selected ? " selected" : ""}`}
                  onClick={() => setSelected(row.goodId === selected ? null : row.goodId)}
                  onKeyDown={e => e.key === "Enter" && setSelected(row.goodId === selected ? null : row.goodId)}
                >
                  <span className="fmg-goods-balance__name">{row.goodName}</span>
                  <div className="fmg-goods-balance__bars">
                    <Bar row={row} groups={SUPPLY_GROUPS} index={index} scale={scale} label={label} />
                    <Bar row={row} groups={USE_GROUPS} index={index} scale={scale} label={label} />
                    {index === 0 && row.demand !== null && scale > 0 ? (
                      <span
                        className="fmg-goods-balance__demand"
                        style={{ left: `${Math.min(100, (row.demand / scale) * 100)}%` }}
                        data-tip={`${t("extensions.goodsAnnualBalance.demand")}: ${format(row.demand)}`}
                      />
                    ) : null}
                  </div>
                  <span
                    className="fmg-goods-balance__unused"
                    data-tip={t("extensions.goodsAnnualBalance.unusedTip")}
                  >{`${(unusedShare * 100).toFixed(0)}%`}</span>
                </div>
              );
            })}
          </div>
        )}
        {detail ? (
          <table className="fmg-table fmg-goods-balance__detail">
            <thead>
              <tr>
                <th>{detail.goodName}</th>
                <th>{t("extensions.goodsAnnualBalance.units")}</th>
                <th>{t("extensions.goodsAnnualBalance.value")}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(detail.entries)
                .sort((a, b) => b[1][1] - a[1][1])
                .map(([key, [units, value]]) => (
                  <tr key={key}>
                    <td>{key}</td>
                    <td>{format(units)}</td>
                    <td>{format(value)}</td>
                  </tr>
                ))}
              <tr>
                <td>{t("extensions.goodsAnnualBalance.stockChange")}</td>
                <td>{detail.stockChange === null ? "—" : format(detail.stockChange)}</td>
                <td />
              </tr>
              <tr data-tip={t("extensions.goodsAnnualBalance.unrecordedTip")}>
                <td>{t("extensions.goodsAnnualBalance.unrecorded")}</td>
                <td>{detail.unrecorded === null ? "—" : format(detail.unrecorded)}</td>
                <td />
              </tr>
              <tr>
                <td>{t("extensions.goodsAnnualBalance.demand")}</td>
                <td>{detail.demand === null ? "—" : format(detail.demand)}</td>
                <td />
              </tr>
              {detail.homeDemand === null ? null : (
                <tr data-tip={t("extensions.goodsAnnualBalance.homeDemandTip")}>
                  <td>{t("extensions.goodsAnnualBalance.homeDemand")}</td>
                  <td>{format(detail.homeDemand)}</td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        ) : null}
      </div>
    </Dialog>
  );
};
