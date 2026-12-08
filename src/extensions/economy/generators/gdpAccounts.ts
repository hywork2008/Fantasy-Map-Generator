import { getMarketSettings } from "@/simulation/marketSettings";

/** One step's money moved into (+) or out of (−) the purses, as the money flow recorder reports it. */
export interface PurseFlowRow {
  step: string;
  ruralHouseholds?: number;
  urbanHouseholds?: number;
  characters?: number;
  burgTreasury?: number;
}

const inflow = (value: number | undefined) => Math.max(0, Number(value ?? 0));

/**
 * Service income in a month's money flows (docs/plan/rent-and-services-1300.md §3): pay for work that
 * moves no goods, counted as the income of whoever did it. State and lordly wages into any purse;
 * farm families' stockless town spending into the town households (the market dues are a transfer);
 * town households' stockless spending, paid to the town as landlord and trades; the town's works
 * and market upkeep. Goods sales and workshop wages are in the goods' value added instead.
 */
export function getServiceIncome(rows: readonly PurseFlowRow[]): number {
  let total = 0;
  for (const row of rows) {
    const { step } = row;
    if (step.startsWith("taxes:") || step.startsWith("nobility:"))
      total += inflow(row.ruralHouseholds) + inflow(row.urbanHouseholds) + inflow(row.characters);
    else if (step === "production:ruralSpending") total += inflow(row.urbanHouseholds);
    else if (step === "production:householdSpending") total += inflow(-Number(row.urbanHouseholds ?? 0));
    else if (step === "production:townWorks" || step === "production:marketMaintenance")
      total += inflow(row.urbanHouseholds);
  }
  return total;
}

/** The tick step of the town building month (`ConstructionOperations.produceMonth`). */
export const CONSTRUCTION_STEP = "production:construction";

/**
 * Builders' labour in a month's money flows (docs/plan/construction-wages.md §7): the wages the town
 * treasury pays its masons and carpenters, the only treasury money the building step moves. Industry
 * (Broadberry counts building there), apart from the service income above: the landlords' rent the
 * treasury took is the house's service, the builders' work a separate product, as the town's works
 * are (docs/plan/rent-and-services-1300.md §3). The materials are in the goods' value added.
 */
export function getConstructionLabourIncome(rows: readonly PurseFlowRow[]): number {
  let total = 0;
  for (const row of rows) if (row.step === CONSTRUCTION_STEP) total += inflow(-Number(row.burgTreasury ?? 0));
  return total;
}

/**
 * Imputed rent of farm houses (§4): no money moves, as for owner-occupied housing in national
 * accounts. A share (`ruralImputedRent`) of the staple value eaten in the countryside.
 */
export function getRuralImputedRent(ruralStapleValue: number): number {
  return Math.max(0, ruralStapleValue) * getMarketSettings().ruralImputedRent;
}
