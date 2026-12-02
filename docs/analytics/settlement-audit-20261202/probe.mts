/**
 * Two suspected double settlements (docs/plan/economy/advance-time-economy-pipeline.md §2.4).
 *
 *   mode "load":    B. after load, deliver `fmg:map-layers-reinitialized` (what a browser load does) twice and
 *                   record what each `Taxes.collectTaxes()` inside it adds to state treasuries and lords' purses,
 *                   next to the saved deals' tax.
 *   mode "advance": A. advance month by month; record every `production:settle` (date, whether it ran the
 *                   off-calendar branch = ran `production:foodConsumption`), every settlement promotion, and the
 *                   money/stock each settle moved.
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
 *     npx tsx docs/analytics/settlement-audit-20261202/probe.mts <load|advance> <map.fmg> <out.json> [months=25]
 *
 * Read-only apart from the observer and the Taxes.collectTaxes wrapper.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getDeals, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getLordPurses } from "../../../src/extensions/economy/generators/rightsOwnership";
import { Taxes } from "../../../src/extensions/economy/generators/taxes-generator";
import { Caravans } from "../../../src/extensions/economy/generators/caravans";
import { Goods } from "../../../src/extensions/economy/generators/goods-generator";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { MetallurgWork } from "../../../src/extensions/economy/generators/metallurgWork";
import { MilitaryResources } from "../../../src/extensions/economy/generators/militaryResources";
import { MineOperations } from "../../../src/extensions/economy/generators/mineOperations";
import { Minting } from "../../../src/extensions/economy/generators/minting";
import { OverseasRelations } from "../../../src/extensions/economy/generators/overseasRelations";
import { Production } from "../../../src/extensions/economy/generators/production-generator";
import { SmelterOperations } from "../../../src/extensions/economy/generators/smelterOperations";
import { TradeSecurity } from "../../../src/extensions/economy/generators/tradeSecurity";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { simEvents } from "../../../src/simulation/events";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [mode, input, output, monthsArg = "25"] = process.argv.slice(2);
if ((mode !== "load" && mode !== "advance") || !input || !output)
  throw new Error("Usage: probe.mts <load|advance> <map.fmg> <out.json> [months]");
const months = Number(monthsArg);
const r2 = (v: number) => Math.round(v * 100) / 100;

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
applyConflictAutonomyFromEnv();
if (process.env.FMG_CARAVAN_RAIDS === "off") {
  const sim = host.simulation as { worldSettings?: Record<string, string> };
  sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
}
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const sim = host.simulation as unknown as { currentYear: number; currentMonth: number; currentDay: number };
const date = () => `${sim.currentYear}-${String(sim.currentMonth).padStart(2, "0")}-${String(sim.currentDay).padStart(2, "0")}`;

function totals() {
  const { pack } = getWorldContext();
  let state = 0;
  for (const s of pack.states) if (s?.i && !s.removed) state += s.treasury || 0;
  let burg = 0;
  for (const b of pack.burgs) if (b?.i && !b.removed) burg += b.treasury || 0;
  let market = 0;
  let stock = 0;
  for (const m of getMarkets()) {
    market += m.marketTreasury?.balance ?? 0;
    for (const g of Object.values(m.goods)) stock += g?.stock ?? 0;
  }
  let lords = 0;
  for (const v of Object.values(getLordPurses())) lords += v;
  return { state: r2(state), burg: r2(burg), market: r2(market), lords: r2(lords), stock: r2(stock) };
}
type Totals = ReturnType<typeof totals>;
const diff = (a: Totals, b: Totals) =>
  Object.fromEntries(Object.keys(a).map(k => [k, r2(b[k as keyof Totals] - a[k as keyof Totals])])) as Totals;

function dealTax() {
  let tax = 0;
  let importTax = 0;
  const deals = getDeals();
  for (const d of deals) {
    tax += d.tax || 0;
    importTax += d.importTax || 0;
  }
  return { deals: deals.length, tax: r2(tax), importTax: r2(importTax) };
}

if (mode === "load") {
  // Per top-level call inside the reinit handler: what each moved (nested calls are attributed to the outer one).
  const breakdown: { round: number; call: string; moved: Totals }[] = [];
  let round = 0;
  let depth = 0;
  const wrapped: [Record<string, unknown>, string, unknown][] = [];
  const modules: Record<string, Record<string, unknown>> = {
    Goods,
    Markets,
    Caravans,
    MineOperations,
    SmelterOperations,
    MetallurgWork,
    Minting,
    MilitaryResources,
    TradeSecurity,
    OverseasRelations,
    Production,
    Taxes
  } as unknown as Record<string, Record<string, unknown>>;
  const methods: Record<string, string[]> = {
    Goods: ["sync", "generate"],
    Markets: ["sync", "generate", "initializeMarketPrices"],
    Caravans: ["discardFreshCargo", "refreshLoadingPolicies"],
    MineOperations: ["reanchorOperations"],
    SmelterOperations: ["generate"],
    MetallurgWork: ["generate", "settleMonthly", "refreshMaterialForecasts"],
    Minting: ["generate"],
    MilitaryResources: ["generate"],
    TradeSecurity: ["generate"],
    OverseasRelations: ["generate"],
    Production: ["produce"],
    Taxes: ["defineTaxRates", "collectTaxes"]
  };
  for (const [name, list] of Object.entries(methods))
    for (const method of list) {
      const target = modules[name];
      const fn = target[method] as (...args: unknown[]) => unknown;
      wrapped.push([target, method, fn]);
      target[method] = (...args: unknown[]) => {
        if (!round || depth > 0) return fn.apply(target, args);
        depth++;
        const before = totals();
        try {
          return fn.apply(target, args);
        } finally {
          depth--;
          breakdown.push({ round, call: `${name}.${method}`, moved: diff(before, totals()) });
        }
      };
    }
  const collects: unknown[] = [];
  const original = Taxes.collectTaxes.bind(Taxes);
  Taxes.collectTaxes = () => {
    const before = totals();
    const deals = dealTax();
    original();
    collects.push({ deals, moved: diff(before, totals()) });
  };
  const rounds: unknown[] = [];
  const gunpowderEraEnabled = getWorldContext().options.gunpowderEraEnabled;
  for (let i = 1; i <= 2; i++) {
    const before = totals();
    round = i;
    simEvents.deliverFromHost("fmg:map-layers-reinitialized", undefined);
    round = 0;
    rounds.push({ round: i, date: date(), moved: diff(before, totals()) });
  }
  Taxes.collectTaxes = original;
  for (const [target, method, fn] of wrapped) if (method !== "collectTaxes" || target !== Taxes) target[method] = fn;
  // For scale: one ordinary month's `production:taxes` step.
  let monthTaxes: Totals | null = null;
  let taxesBefore: Totals | null = null;
  setTickStepObserver({
    enter(label) {
      if (label === "production:taxes") taxesBefore = totals();
    },
    exit(label) {
      if (label === "production:taxes" && taxesBefore && !monthTaxes) monthTaxes = diff(taxesBefore, totals());
    }
  });
  await advanceWorld(host, { months: 1 });
  writeFileSync(output, `${JSON.stringify({ mode, input, gunpowderEraEnabled, rounds, breakdown, collects, firstMonthTaxesStep: monthTaxes }, null, 1)}\n`);
  process.exit(0);
}

// mode === "advance"
const promotions: { date: string; burgId?: number }[] = [];
simEvents.addEventListener("fmg:settlement-promoted", event => {
  const detail = (event as CustomEvent).detail as { burgId?: number } | undefined;
  promotions.push({ date: date(), burgId: detail?.burgId });
});

type Settle = {
  date: string;
  offCalendar: boolean;
  calendarFoodBeforeIt: boolean;
  steps: string[];
  moved: Totals;
  taxes?: Totals;
};
const settles: Settle[] = [];
const calendarFood: string[] = [];
let current: { start: Totals; steps: Set<string>; taxesStart?: Totals; taxes?: Totals } | null = null;
setTickStepObserver({
  enter(label) {
    if (label === "food:consumption") calendarFood.push(date());
    if (label === "production:settle") current = { start: totals(), steps: new Set() };
    else if (current && label.startsWith("production:")) {
      current.steps.add(label);
      if (label === "production:taxes") current.taxesStart = totals();
    }
  },
  exit(label) {
    if (!current) return;
    if (label === "production:taxes" && current.taxesStart) current.taxes = diff(current.taxesStart, totals());
    if (label === "production:settle") {
      const d = date();
      settles.push({
        date: d,
        offCalendar: current.steps.has("production:foodConsumption"),
        calendarFoodBeforeIt: calendarFood.includes(d),
        steps: current.steps.has("production:fastForward") ? ["fastForward"] : [],
        moved: diff(current.start, totals()),
        taxes: current.taxes
      });
      current = null;
    }
  }
});

for (let m = 1; m <= months; m++) {
  await advanceWorld(host, { months: 1 });
  const off = settles.filter(s => s.offCalendar).length;
  console.error(`[settle] month ${m}/${months} ${date()} settles=${settles.length} offCalendar=${off} promotions=${promotions.length}`);
  writeFileSync(output, `${JSON.stringify({ mode, input, months: m, promotions, settles }, null, 1)}\n`);
}
process.exit(0);
