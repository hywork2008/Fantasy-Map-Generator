import type React from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { getTradeSecurityLedgers, getWorldContext } from "@/extensions/economy/economyContext";
import { setStateCash } from "@/extensions/economy/generators/accounts";
import { TradeSecurity } from "@/extensions/economy/generators/tradeSecurity";
import {
  clampDepartmentBudgetMultiplier,
  DEPARTMENT_BUDGET_MULTIPLIER_MAX,
  DEPARTMENT_BUDGET_MULTIPLIER_MIN,
  type NonMarshalcyDepartmentKey
} from "@/extensions/economy/generators/treasuryAllocation";
import type { State } from "@/extensions/hostTypes";
import { formatPrice, rn } from "@/extensions/hostUtils";
import { getStateFormLabel, getStateFormNameLabel } from "@/i18n/generatedNames";

/** PR-17f — maps each adjustable department to its council budget-cut line. */
function SortHeader({
  field,
  label,
  tip,
  sortBy,
  sortOrder,
  handleSort
}: {
  field: string;
  label: string;
  tip: string;
  sortBy: string;
  sortOrder: "asc" | "desc";
  handleSort: (field: string) => void;
}) {
  const { t } = useTranslation();
  const isActive = sortBy === field;
  const directionIcon = sortOrder === "asc" ? "icon-sort-number-up" : "icon-sort-number-down";
  return (
    <th
      data-tip={t("extensions.statesEditorTreasuryTab.clickSort", { tip })}
      className={`sortable ${isActive ? "sort-active" : ""}`}
      onClick={() => handleSort(field)}
    >
      {label}
      {isActive && <span className={directionIcon} />}
    </th>
  );
}

const COUNCIL_CUT_LINE_BY_DEPARTMENT: Record<NonMarshalcyDepartmentKey, keyof NonNullable<State["councilApprovals"]>> =
  {
    chancery: "cutChancery",
    stewardship: "cutStewardship",
    spymastery: "cutSpymastery",
    ecclesiastica: "cutEcclesiastica",
    publicWorks: "cutPublicWorks"
  };

/**
 * PR-17c (docs/plan/department-budget-spending-effects.md §4) — one editable department-budget
 * multiplier cell. Below 100% is a deliberate cut: the freed share is not redistributed to other
 * departments (applyDepartmentBudgetOverride), so it stays in the treasury as real savings —
 * traded for a lower departmentServiceLevel (PR-17b) next cycle.
 *
 * PR-17f: a cut (below 100%) additionally needs its council budget line approved — an
 * unapproved cut is silently reverted to baseline inside applyDepartmentBudgetOverride() each
 * cycle, so this cell shows "(blocked)" rather than leaving that invisible to the player.
 */
const DepartmentBudgetCell: React.FC<{
  state: State;
  department: NonMarshalcyDepartmentKey;
  label: string;
  onChange: () => void;
}> = ({ state, department, label, onChange }) => {
  const { t } = useTranslation();
  const current = state.departmentBudgetMultiplier?.[department] ?? 1;
  const isCut = current < 1;
  const cutLine = COUNCIL_CUT_LINE_BY_DEPARTMENT[department];
  // Undefined councilApprovals (no tax cycle run yet) is treated as permissive elsewhere
  // (isDepartmentCutApproved), so it is not flagged as blocked here either.
  const isBlocked = isCut && state.councilApprovals !== undefined && !state.councilApprovals[cutLine];
  return (
    <td>
      <input
        type="number"
        min={DEPARTMENT_BUDGET_MULTIPLIER_MIN * 100}
        max={DEPARTMENT_BUDGET_MULTIPLIER_MAX * 100}
        step="5"
        data-tip={
          isBlocked
            ? t("extensions.statesEditorTreasuryTab.cutBlockedAssemblyHas", { label })
            : t("extensions.statesEditorTreasuryTab.budgetStateSGovernance", { label, labelLower: label.toLowerCase() })
        }
        style={{ width: "4.5em", ...(isBlocked ? { borderColor: "#b33", color: "#b33" } : undefined) }}
        value={rn(current * 100, 0)}
        onChange={e => {
          const pct = Number(e.target.value);
          if (!Number.isFinite(pct)) return;
          state.departmentBudgetMultiplier = {
            ...state.departmentBudgetMultiplier,
            [department]: clampDepartmentBudgetMultiplier(pct / 100)
          };
          onChange();
        }}
      />{" "}
      %{isBlocked && <span style={{ color: "#b33" }}> {t("extensions.statesEditorTreasuryTab.blocked")}</span>}
    </td>
  );
};

export const StatesEditorTreasuryTab: React.FC = () => {
  const { t } = useTranslation();
  const worldContext = getWorldContext();
  const pack = worldContext.pack;
  const states = pack.states.filter(s => s.i && !s.removed);
  const tradeSecurityLedgers = getTradeSecurityLedgers();

  const [sortBy, setSortBy] = useState("treasury");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [, setRenderTick] = useState(0);
  const rerender = () => setRenderTick(tick => tick + 1);

  const sortedStates = useMemo(() => {
    return [...states].sort((a, b) => {
      const valA = a[sortBy as keyof typeof a];
      const valB = b[sortBy as keyof typeof b];
      if (typeof valA === "string" && typeof valB === "string") {
        return sortOrder === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      const numA = Number(valA) || 0;
      const numB = Number(valB) || 0;
      return sortOrder === "asc" ? numA - numB : numB - numA;
    });
  }, [states, sortBy, sortOrder]);
  const tradeSecurityByState = useMemo(
    () => new Map(tradeSecurityLedgers.map(ledger => [ledger.stateId, ledger])),
    [tradeSecurityLedgers]
  );

  const handleSort = (field: string) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setSortOrder("desc");
    }
  };

  const totalTreasury = states.reduce((sum, s) => sum + (s.treasury || 0), 0);

  return (
    <div className="table" style={{ overflow: "auto" }}>
      <table className="fmg-table">
        <thead>
          <tr>
            <th
              data-tip={t("extensions.statesEditorTreasuryTab.clickSortName")}
              className={`sortable alphabetically ${sortBy === "name" ? "sort-active" : ""}`}
              onClick={() => handleSort("name")}
            >
              {t("extensions.statesEditorTreasuryTab.state")}
              {sortBy === "name" && (
                <span className={sortOrder === "asc" ? "icon-sort-name-up" : "icon-sort-name-down"} />
              )}
            </th>
            <th
              data-tip={t("extensions.statesEditorTreasuryTab.clickSortForm")}
              className={`sortable alphabetically ${sortBy === "formName" ? "sort-active" : ""}`}
              onClick={() => handleSort("formName")}
            >
              {t("extensions.statesEditorTreasuryTab.form")}
              {sortBy === "formName" && (
                <span className={sortOrder === "asc" ? "icon-sort-name-up" : "icon-sort-name-down"} />
              )}
            </th>
            <SortHeader
              sortBy={sortBy}
              sortOrder={sortOrder}
              handleSort={handleSort}
              field="salesTax"
              label={t("extensions.statesEditorTreasuryTab.salesTax")}
              tip={t("extensions.statesEditorTreasuryTab.salesTaxRate")}
            />
            <SortHeader
              sortBy={sortBy}
              sortOrder={sortOrder}
              handleSort={handleSort}
              field="pollTax"
              label={t("extensions.statesEditorTreasuryTab.pollTax")}
              tip={t("extensions.statesEditorTreasuryTab.pollTaxRate")}
            />
            <SortHeader
              sortBy={sortBy}
              sortOrder={sortOrder}
              handleSort={handleSort}
              field="treasury"
              label={t("extensions.statesEditorTreasuryTab.treasury")}
              tip={t("extensions.statesEditorTreasuryTab.stateTreasury")}
            />
            <th data-tip={t("extensions.statesEditorTreasuryTab.shareTotalTreasuryHeld")}>{t("common.share")}</th>
            <th data-tip={t("extensions.statesEditorTreasuryTab.stateFundedRoadCaravan")}>
              {t("extensions.statesEditorTreasuryTab.tradeSecurity")}
            </th>
            <th data-tip={t("extensions.statesEditorTreasuryTab.securityUpkeepPaidDuring")}>
              {t("extensions.statesEditorTreasuryTab.upkeep")}
            </th>
            <th data-tip={t("extensions.statesEditorTreasuryTab.caravansLostWhileTravelling")}>
              {t("extensions.statesEditorTreasuryTab.lost")}
            </th>
            <th data-tip={t("extensions.statesEditorTreasuryTab.chanceryDiplomacyLawBudget")}>
              {t("extensions.statesEditorTreasuryTab.chancery")}
            </th>
            <th data-tip={t("extensions.statesEditorTreasuryTab.stewardshipAdministrationTaxCollection")}>
              {t("extensions.statesEditorTreasuryTab.stewardship")}
            </th>
            <th data-tip={t("extensions.statesEditorTreasuryTab.spymasteryIntelligenceBudgetBaseline")}>
              {t("extensions.statesEditorTreasuryTab.spymastery")}
            </th>
            <th data-tip={t("extensions.statesEditorTreasuryTab.ecclesiasticaReligiousPatronageBudget")}>
              {t("extensions.statesEditorTreasuryTab.ecclesiastica")}
            </th>
            <th data-tip={t("extensions.statesEditorTreasuryTab.publicWorksRoadsHarbours")}>
              {t("extensions.statesEditorTreasuryTab.publicWorks")}
            </th>
          </tr>
        </thead>
        <tbody>
          {sortedStates.length === 0 ? (
            <tr>
              <td colSpan={14}>{t("extensions.statesEditorTreasuryTab.noStatesFound")}</td>
            </tr>
          ) : (
            sortedStates.map(s => {
              const tradeSecurity = tradeSecurityByState.get(s.i);
              return (
                <tr key={s.i} className="states">
                  <td>{s.name}</td>
                  <td>{s.formName ? getStateFormNameLabel(s.formName) : getStateFormLabel(s.form)}</td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      data-tip={t("extensions.statesEditorTreasuryTab.salesTaxRateCharged")}
                      style={{ width: "4.5em" }}
                      value={rn((s.salesTax || 0) * 100, 1)}
                      onChange={e => {
                        s.salesTax = rn(Math.max(0, Number(e.target.value)) / 100, 4);
                        rerender();
                      }}
                    />{" "}
                    %
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      data-tip={t("extensions.statesEditorTreasuryTab.pollTaxRateFlat")}
                      style={{ width: "4.5em" }}
                      value={rn((s.pollTax || 0) * 100, 1)}
                      onChange={e => {
                        s.pollTax = rn(Math.max(0, Number(e.target.value)) / 100, 4);
                        rerender();
                      }}
                    />{" "}
                    %
                  </td>
                  <td>
                    <input
                      type="number"
                      step="1"
                      data-tip={t("extensions.statesEditorTreasuryTab.accumulatedTreasuryRecomputedSales")}
                      style={{ width: "6em" }}
                      value={rn(s.treasury || 0, 2)}
                      onChange={e => {
                        setStateCash(s, rn(Number(e.target.value), 2), "ui.statesEditor");
                        rerender();
                      }}
                    />
                  </td>
                  <td>{totalTreasury ? `${rn(((s.treasury || 0) / totalTreasury) * 100, 1)}%` : "0%"}</td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      data-tip={t("extensions.statesEditorTreasuryTab.investmentReducesCaravanBandit")}
                      style={{ width: "4.5em" }}
                      value={rn((tradeSecurity?.investmentLevel ?? 0) * 100, 1)}
                      onChange={e => {
                        const ledger = TradeSecurity.getLedger(s.i);
                        if (!ledger) return;
                        ledger.investmentLevel = Math.max(0, Math.min(1, Number(e.target.value) / 100));
                        rerender();
                      }}
                    />{" "}
                    %
                  </td>
                  <td>{formatPrice(tradeSecurity?.monthlyUpkeepPaid ?? 0)}</td>
                  <td>{tradeSecurity?.lastCaravansLost ?? 0}</td>
                  <DepartmentBudgetCell
                    state={s}
                    department="chancery"
                    label={t("extensions.statesEditorTreasuryTab.chancery")}
                    onChange={rerender}
                  />
                  <DepartmentBudgetCell
                    state={s}
                    department="stewardship"
                    label={t("extensions.statesEditorTreasuryTab.stewardship")}
                    onChange={rerender}
                  />
                  <DepartmentBudgetCell
                    state={s}
                    department="spymastery"
                    label={t("extensions.statesEditorTreasuryTab.spymastery")}
                    onChange={rerender}
                  />
                  <DepartmentBudgetCell
                    state={s}
                    department="ecclesiastica"
                    label={t("extensions.statesEditorTreasuryTab.ecclesiastica")}
                    onChange={rerender}
                  />
                  <DepartmentBudgetCell
                    state={s}
                    department="publicWorks"
                    label={t("extensions.statesEditorTreasuryTab.publicWorks2")}
                    onChange={rerender}
                  />
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      <div className="totalLine">
        <div data-tip={t("extensions.statesEditorTreasuryTab.combinedTreasuryAllStates")}>
          {t("extensions.statesEditorTreasuryTab.totalTreasury")}
          <span>{formatPrice(totalTreasury)}</span>
        </div>
      </div>
    </div>
  );
};
