/** Rural families buy fiber or cloth and use their reserved handcraft labor for their own needs. */

import { getMarketSettings } from "../../../simulation/marketSettings";
import { rn } from "../../hostUtils";
import {
  getFarmLaborRequired,
  getGoods,
  getHouseholdTextileWorkers,
  getMarketCellColumn,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "../economyContext";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import { isGoodEnabled } from "./goods-generator";
import { recordAnnualGranaryFlow } from "./goodsAnnualBalance";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./householdWealth";
import type { Market } from "./marketTypes";
import { getRuralTextileChains, type RuralTextileChain } from "./ruralTextileChains";
import type { HomeTextileRouteDiagnostic, RuralTextileProduction } from "./ruralTextileProductionTypes";
import { getBeddingCashBudget, getLinenWardrobeShare } from "./textileHouseholdPolicy";
import {
  CLOTH_LOTS_PER_GARMENT,
  HOUSEHOLD_GARMENT_NAMES,
  WOOL_CLOTH_LOTS_PER_BLANKET_LOT,
  WOOL_LOTS_PER_CLOTH
} from "./textileRecipeContracts";

export type {
  BeddingRouteDiagnostic,
  HomeTextileDiagnostic,
  HomeTextileRouteDiagnostic,
  RuralBeddingDiagnostic,
  RuralTextileProduction
} from "./ruralTextileProductionTypes";

function getLaborCapacity(market: Market): number {
  const world = getWorldContext();
  const cells = world.pack.cells;
  if (!cells?.i?.length) return 0;
  const workers = getHouseholdTextileWorkers();
  const farm = getFarmLaborRequired();
  const markets = getMarketCellColumn();
  const rate = Math.max(1, world.populationRate || 1);
  let capacity = 0;
  for (const cell of cells?.i ?? []) {
    if (cells.h[cell] < 20 || markets[cell] !== market.i) continue;
    const reserved = Math.max(0, workers[cell] ?? 0);
    const adults = (Math.max(0, cells.maleAdults?.[cell] ?? 0) + Math.max(0, cells.femaleAdults?.[cell] ?? 0)) * rate;
    // Population losses cannot leave last year's workers available in addition to farm work.
    const otherWork = Math.max(0, (farm[cell] ?? 0) * rate - reserved);
    capacity += Math.min(reserved, Math.max(0, adults - otherWork));
  }
  return capacity;
}

/**
 * Flax a month the market's farm families grow in their own gardens, in market bundles. The peasants
 * grew flax and hemp in their crofts for their own linen (docs/plan/garden-flax-hemp.md §2); the
 * map's flax cells are the trade crop. The families hold up to a year's crop (`gardenFlaxStock`).
 */
function getMonthlyGardenFlaxLots(market: Market): number {
  const { gardenFibreSquareMetresPerPerson: area, gardenFibreKgPerSquareMetre: yieldKg } = getMarketSettings();
  const bundleKg = GOOD_MEASURES.Flax?.kg ?? 0;
  if (!(area > 0) || !(yieldKg > 0) || !(bundleKg > 0)) return 0;
  const world = getWorldContext();
  const cells = world.pack.cells;
  if (!cells?.i?.length) return 0;
  const markets = getMarketCellColumn();
  const rate = Math.max(1, world.populationRate || 1);
  let people = 0;
  for (const cell of cells.i) {
    if (cells.h[cell] < 20 || markets[cell] !== market.i) continue;
    people += Math.max(0, cells.pop[cell] ?? 0) * rate;
  }
  return (people * area * yieldKg) / 12 / bundleKg;
}

interface RuralBeddingReservation {
  wardrobeNeed: number;
  wardrobePrice: number;
  blanketNeed: number;
  blanketStock: number;
  blanketPrice: number;
}

function runRuralTextileProduction(
  market: Market,
  garmentNeed: number,
  blanketNeed: number,
  garmentBudget: number,
  blanketBudget: number,
  reservation: RuralBeddingReservation | undefined,
  estimate: boolean,
  shareLabor = true,
  stockLimitedPreview = false,
  laborCapacityOverride?: number,
  cashOverride?: number,
  useGarden = true
): RuralTextileProduction {
  const result: RuralTextileProduction = {
    inputOrders: {},
    garments: 0,
    blankets: 0,
    garmentSpending: 0,
    blanketSpending: 0,
    purchasedClothGarments: 0,
    purchasedClothBlankets: 0,
    purchasedClothSpending: 0,
    laborUsed: 0,
    laborCapacity: laborCapacityOverride ?? getLaborCapacity(market)
  };
  if (!estimate)
    result.homeDiagnostic = {
      status: "evaluated",
      garmentNeed,
      blanketNeed,
      garmentUnmetAfterHome: Math.max(0, garmentNeed),
      blanketUnmetAfterHome: Math.max(0, blanketNeed),
      routes: []
    };
  const completeDiagnostics = () => {
    if (!result.homeDiagnostic) return;
    result.homeDiagnostic.garmentUnmetAfterHome = Math.max(0, garmentNeed - result.garments);
    result.homeDiagnostic.blanketUnmetAfterHome = Math.max(0, blanketNeed - result.blankets);
  };
  let beddingLaborReserved = 0;
  const quoteInputs = estimate && !stockLimitedPreview;
  const previewStocks = new Map<number, number>();
  const captureBedding = (beddingBudget: number) => {
    if (estimate || result.beddingDiagnostic) return;
    result.beddingDiagnostic = {
      year: getSimulationYear(),
      month: getSimulationMonth(),
      householdBudget: garmentBudget + blanketBudget,
      wardrobeNeedLots: reservation?.wardrobeNeed ?? garmentNeed,
      wardrobeHomeLots: result.garments,
      wardrobeSpending: result.garmentSpending,
      remainingWardrobeCost:
        reservation && Number.isFinite(reservation.wardrobePrice)
          ? Math.max(0, reservation.wardrobeNeed - result.garments) * reservation.wardrobePrice
          : 0,
      beddingBudget: Math.min(Math.max(0, getRuralHouseholdWealth(market)), beddingBudget),
      laborAfterGarments: Math.max(0, result.laborCapacity - result.laborUsed),
      blanketNeedLots: reservation?.blanketNeed ?? blanketNeed,
      finishedBlanketStock: reservation?.blanketStock ?? 0,
      beddingLaborReserved,
      releasedLaborToGarments: 0,
      routes: []
    };
  };
  const beddingCash = () =>
    reservation
      ? getBeddingCashBudget(
          garmentBudget + blanketBudget,
          reservation.wardrobeNeed,
          reservation.wardrobePrice,
          result.garments,
          result.garmentSpending
        )
      : blanketBudget;
  const goods = getGoods().filter(isGoodEnabled);
  if (!(result.laborCapacity > 0)) {
    if (result.homeDiagnostic) result.homeDiagnostic.status = "noLabor";
    captureBedding(beddingCash());
    return result;
  }
  const chains = getRuralTextileChains(goods);
  if (!chains.length && result.homeDiagnostic) result.homeDiagnostic.status = "noRecipe";
  let cash = Math.max(0, cashOverride ?? getRuralHouseholdWealth(market));
  // The families' own clip, kept from the market for their homes: spun before any wool is bought, and
  // never paid for (docs/plan/wool-export.md §6).
  let ownWool = Math.max(0, market.homeWoolStock ?? 0);
  const ownInput = (chain: RuralTextileChain) => (chain.weavesCloth && chain.input.name === "Wool" ? ownWool : 0);
  const inputPrice = (chain: RuralTextileChain) =>
    market.goods[chain.input.i]?.price ?? (quoteInputs ? chain.input.value : 0);
  const inputCost = (chain: RuralTextileChain): number => {
    const price = inputPrice(chain);
    return price > 0 && Number.isFinite(price) ? chain.clothPerProduct * chain.inputPerCloth * price : Infinity;
  };
  // One wardrobe target across all fibers. Deterministic ties retain the declared route order.
  chains.sort(
    (a, b) =>
      Number(b.product.name !== "Wool Blankets") - Number(a.product.name !== "Wool Blankets") ||
      inputCost(a) - inputCost(b) ||
      a.laborPerProduct - b.laborPerProduct
  );
  if (shareLabor && chains.some(chain => chain.product.name === "Wool Blankets")) {
    // Plan clothes first without committing purchases. Only feasible bedding can reserve work.
    const clothing = runRuralTextileProduction(
      market,
      garmentNeed,
      0,
      garmentBudget,
      blanketBudget,
      reservation ? { ...reservation, blanketNeed: 0 } : undefined,
      true,
      false,
      !quoteInputs,
      laborCapacityOverride,
      cashOverride
    );
    const budget = reservation
      ? getBeddingCashBudget(
          garmentBudget + blanketBudget,
          reservation.wardrobeNeed,
          reservation.wardrobePrice,
          clothing.garments,
          clothing.garmentSpending
        )
      : blanketBudget;
    const need = reservation
      ? Math.max(0, reservation.blanketNeed - Math.min(reservation.blanketStock, budget / reservation.blanketPrice))
      : blanketNeed;
    for (const chain of chains.filter(chain => chain.product.name === "Wool Blankets")) {
      const cost = inputCost(chain);
      if (!(need > 0) || !(budget > 0) || !Number.isFinite(cost)) continue;
      const stock = quoteInputs
        ? Infinity
        : Math.max(
            0,
            (market.goods[chain.input.i]?.stock ?? 0) + ownInput(chain) - (clothing.inputOrders?.[chain.input.i] ?? 0)
          );
      const units = Math.min(
        need,
        stock / (chain.inputPerCloth * chain.clothPerProduct),
        Math.max(0, Math.min(budget, cash - clothing.garmentSpending)) / cost,
        result.laborCapacity / chain.laborPerProduct
      );
      if (Math.floor(units * cost * 100 + 1e-9) < 1) continue;
      const beddingWork = units * chain.laborPerProduct;
      beddingLaborReserved = Math.min(
        beddingWork,
        (result.laborCapacity * beddingWork) / (clothing.laborUsed + beddingWork)
      );
      break;
    }
  }
  let firstGarmentPass = true;
  const produce = (chain: RuralTextileChain, need: number, budget: number): { units: number; cost: number } => {
    const { input, cloth, product: good, clothPerProduct, laborPerProduct } = chain;
    const inputRow = market.goods[input.i];
    const costPerProduct = inputCost(chain);
    const inputPerProduct = clothPerProduct * chain.inputPerCloth;
    const availableStock = stockLimitedPreview
      ? (previewStocks.get(input.i) ?? Math.max(0, inputRow?.stock ?? 0))
      : Math.max(0, inputRow?.stock ?? 0);
    const own = ownInput(chain);
    const stockLimit = (availableStock + own) / inputPerProduct;
    const garment = HOUSEHOLD_GARMENT_NAMES.has(good.name);
    const laborCeiling =
      garment && firstGarmentPass ? result.laborCapacity - beddingLaborReserved : result.laborCapacity;
    const laborLimit = Math.max(0, laborCeiling - result.laborUsed) / laborPerProduct;
    const cashLimit =
      own / inputPerProduct +
      (Number.isFinite(costPerProduct) ? Math.max(0, Math.min(budget, cash)) / costPerProduct : 0);
    const route: HomeTextileRouteDiagnostic | undefined = !estimate
      ? {
          productGoodId: good.i,
          pass: firstGarmentPass ? "initial" : "releasedLabor",
          inputGoodId: input.i,
          weavesCloth: chain.weavesCloth,
          inputPrice: Number.isFinite(costPerProduct) ? inputPrice(chain) : null,
          inputStock: Math.max(0, inputRow?.stock ?? 0),
          needLimitLots: Math.max(0, need),
          cashLimitLots: cashLimit,
          stockLimitLots: stockLimit,
          laborLimitLots: laborLimit,
          producedLots: 0,
          belowPaymentPrecision: false,
          primary: null,
          constraints: []
        }
      : undefined;
    if (route) {
      const reasons = route.constraints;
      if (!(need > 0)) reasons.push("noNeed");
      if ((!(budget > 0) && !(own > 0)) || cashLimit < need) reasons.push("budget");
      if (!Number.isFinite(costPerProduct)) reasons.push("missingPrice");
      if (!inputRow) reasons.push("noInputMarket");
      if (stockLimit < need) reasons.push("materials");
      if (laborLimit < need) reasons.push("labor");
      route.primary = !(need > 0)
        ? "noNeed"
        : !(budget > 0) && !(own > 0)
          ? "budget"
          : !Number.isFinite(costPerProduct)
            ? "missingPrice"
            : !inputRow
              ? "noInputMarket"
              : Math.min(stockLimit, laborLimit, cashLimit) >= need
                ? null
                : stockLimit <= laborLimit && stockLimit <= cashLimit
                  ? "materials"
                  : laborLimit <= cashLimit
                    ? "labor"
                    : "budget";
      result.homeDiagnostic!.routes.push(route);
      if (good.name === "Wool Blankets") result.beddingDiagnostic?.routes.push(route);
    }
    if (!(need > 0) || (!(budget > 0) && !(own > 0)) || !Number.isFinite(costPerProduct) || (!quoteInputs && !inputRow))
      return { units: 0, cost: 0 };
    const units = Math.min(need, quoteInputs ? Infinity : stockLimit, laborLimit, cashLimit);
    const ownUsed = Math.min(own, Math.max(0, units) * inputPerProduct);
    const boughtInput = Math.max(0, units) * inputPerProduct - ownUsed;
    const cost = Math.floor(boughtInput * inputPrice(chain) * 100 + 1e-9) / 100;
    if (!(cost > 0) && !(ownUsed > 0)) {
      if (route && units > 0) {
        route.belowPaymentPrecision = true;
        // A sliver left by the binding limit rounds to no payment; keep that limit as the reason.
        route.primary ??= "paymentPrecision";
        route.constraints.push("paymentPrecision");
      }
      return { units: 0, cost: 0 };
    }
    const paid = !(cost > 0) ? 0 : estimate ? cost : debitRuralHouseholdWealth(market, cost);
    const paidInput = paid > 0 ? paid / inputPrice(chain) : 0;
    const produced = (ownUsed + paidInput) / inputPerProduct;
    if (!(produced > 0)) {
      if (route) {
        route.primary = "debitFailed";
        route.constraints.push("debitFailed");
      }
      return { units: 0, cost: 0 };
    }
    if (route) route.producedLots = produced;
    cash = Math.max(0, cash - paid);
    result.inputOrders![input.i] = (result.inputOrders![input.i] ?? 0) + paidInput;
    result.laborUsed += produced * laborPerProduct;
    ownWool = Math.max(0, ownWool - ownUsed);
    if (estimate) {
      if (stockLimitedPreview) previewStocks.set(input.i, Math.max(0, availableStock - paidInput));
      return { units: produced, cost: paid };
    }
    market.homeWoolStock = ownWool;
    recordAnnualGranaryFlow(market, ownUsed > 0 ? input.i : undefined, "sink", "recipeInput", ownUsed);
    inputRow.stock = Math.max(0, inputRow.stock - paidInput);
    market.marketTreasury ??= { balance: 0, ruralGrainPayable: 0 };
    market.marketTreasury.balance = rn(market.marketTreasury.balance + paid, 2);
    if (chain.weavesCloth) {
      // Only the bought wool is a draw on the market; the families' own clip never stood in its stock.
      if (paidInput > 0)
        recordGoodFlow({
          direction: "sink",
          category: "recipeInput",
          goodId: input.i,
          units: paidInput,
          marketId: market.i,
          relatedGoodId: cloth.i
        });
      // Home-woven cloth is consumed immediately, never added to market stock.
      recordGoodFlow({
        direction: "source",
        category: "ruralCraft",
        goodId: cloth.i,
        units: produced * clothPerProduct,
        marketId: market.i
      });
    } else {
      result.purchasedClothSpending! += paid;
      if (HOUSEHOLD_GARMENT_NAMES.has(good.name)) result.purchasedClothGarments! += produced;
      else result.purchasedClothBlankets! += produced;
    }
    recordGoodFlow({
      direction: "sink",
      category: "recipeInput",
      goodId: cloth.i,
      units: produced * clothPerProduct,
      marketId: market.i,
      relatedGoodId: good.i
    });
    recordGoodFlow({
      direction: "source",
      category: "ruralCraft",
      goodId: good.i,
      units: produced,
      marketId: market.i
    });
    recordGoodFlow({
      direction: "sink",
      category: "householdTextiles",
      goodId: good.i,
      units: produced,
      marketId: market.i
    });
    return { units: produced, cost: paid };
  };
  // The families clothe themselves first from their gardens' flax, with the work they have, and buy
  // fibre and cloth for the rest (docs/plan/garden-flax-hemp.md §3.1). The flax is the family's own:
  // nothing is paid and no stock moves.
  const gardenChain = chains.find(
    row => row.weavesCloth && row.input.name === "Flax" && row.product.name === "Linen Garments"
  );
  const gardenMonthly = useGarden && gardenChain ? getMonthlyGardenFlaxLots(market) : 0;
  // Flax pulled in summer is spun in the slack months: the crop waits for the work, up to a year's.
  const gardenHeld =
    gardenMonthly > 0 ? Math.min(gardenMonthly * 12, Math.max(0, market.gardenFlaxStock ?? 0) + gardenMonthly) : 0;
  let gardenUsed = 0;
  // Linen first makes only the linen part of the wardrobes; the wool part waits for wool and cloth
  // (docs/plan/wardrobe-fibre-mix.md §3.1). Without a wool route the linen makes them all.
  const linenPart = chains.some(
    chain => HOUSEHOLD_GARMENT_NAMES.has(chain.product.name) && chain.product.name !== "Linen Garments"
  )
    ? garmentNeed * getLinenWardrobeShare()
    : garmentNeed;
  let linenMade = 0;
  let woolMade = 0;
  const garmentRoom = (product: string, partOnly: boolean) => {
    const room = Math.max(0, garmentNeed - result.garments);
    return partOnly && product === "Linen Garments" ? Math.min(room, Math.max(0, linenPart - linenMade)) : room;
  };
  const produceFromGarden = (laborCeiling: number, partOnly: boolean) => {
    const chain = gardenChain;
    if (!chain || !(gardenMonthly > 0)) return;
    const garden = Math.max(0, gardenHeld - gardenUsed);
    const keep = (used: number) => {
      gardenUsed += used;
      if (!estimate) market.gardenFlaxStock = Math.max(0, gardenHeld - gardenUsed);
    };
    const need = garmentRoom(chain.product.name, partOnly);
    const inputPerProduct = chain.clothPerProduct * chain.inputPerCloth;
    const gardenLimit = garden / inputPerProduct;
    const laborLimit = Math.max(0, laborCeiling - result.laborUsed) / chain.laborPerProduct;
    const units = Math.min(need, gardenLimit, laborLimit);
    const route: HomeTextileRouteDiagnostic | undefined = !estimate
      ? {
          productGoodId: chain.product.i,
          pass: "garden",
          inputGoodId: chain.input.i,
          weavesCloth: true,
          inputPrice: 0,
          inputStock: garden,
          needLimitLots: need,
          cashLimitLots: Infinity,
          stockLimitLots: gardenLimit,
          laborLimitLots: laborLimit,
          producedLots: Math.max(0, units),
          belowPaymentPrecision: false,
          primary: !(need > 0) ? "noNeed" : units >= need ? null : gardenLimit <= laborLimit ? "materials" : "labor",
          constraints: []
        }
      : undefined;
    if (route) result.homeDiagnostic!.routes.push(route);
    if (!(units > 0)) return keep(0);
    result.garments += units;
    linenMade += units;
    result.laborUsed += units * chain.laborPerProduct;
    keep(units * inputPerProduct);
    if (estimate) return;
    const linen = units * chain.clothPerProduct;
    // The flax is not a recipe draw on the market: a draw would count toward the market's flax demand
    // and price (rawProcessingUse). The home-woven linen carries the garden's value.
    for (const flow of [
      { direction: "source", category: "ruralCraft", goodId: chain.cloth.i, units: linen },
      {
        direction: "sink",
        category: "recipeInput",
        goodId: chain.cloth.i,
        units: linen,
        relatedGoodId: chain.product.i
      },
      { direction: "source", category: "ruralCraft", goodId: chain.product.i, units },
      { direction: "sink", category: "householdTextiles", goodId: chain.product.i, units }
    ] as const)
      recordGoodFlow({ ...flow, marketId: market.i });
  };
  produceFromGarden(result.laborCapacity - beddingLaborReserved, true);
  for (const chain of chains) {
    const garment = HOUSEHOLD_GARMENT_NAMES.has(chain.product.name);
    const beddingBudget = beddingCash();
    if (!garment) captureBedding(beddingBudget);
    // Savings can now afford existing bedding stock; preserve its priority over home manufacture.
    const beddingNeed = reservation
      ? Math.max(
          0,
          reservation.blanketNeed - Math.min(reservation.blanketStock, beddingBudget / reservation.blanketPrice)
        )
      : blanketNeed;
    const produced = produce(
      chain,
      garment ? garmentRoom(chain.product.name, true) : Math.max(0, beddingNeed - result.blankets),
      Math.max(
        0,
        (garment ? garmentBudget : beddingBudget) - (garment ? result.garmentSpending : result.blanketSpending)
      )
    );
    if (garment) {
      result.garments += produced.units;
      result.garmentSpending += produced.cost;
      if (chain.product.name === "Linen Garments") linenMade += produced.units;
      else woolMade += produced.units;
    } else {
      result.blankets += produced.units;
      result.blanketSpending += produced.cost;
    }
  }
  // Unused bedding work returns to clothing, with the same remaining cash, stock and need.
  firstGarmentPass = false;
  const beforeRelease = result.laborUsed;
  // Bedding work left over spins more of the garden flax before any is bought, now for any part the
  // wool could not make.
  if (garmentNeed - result.garments > 0) produceFromGarden(result.laborCapacity, false);
  for (const chain of chains.filter(chain => HOUSEHOLD_GARMENT_NAMES.has(chain.product.name))) {
    const produced = produce(
      chain,
      Math.max(0, garmentNeed - result.garments),
      Math.max(0, garmentBudget - result.garmentSpending)
    );
    result.garments += produced.units;
    result.garmentSpending += produced.cost;
    if (chain.product.name === "Linen Garments") linenMade += produced.units;
    else woolMade += produced.units;
  }
  captureBedding(beddingCash());
  if (result.beddingDiagnostic) result.beddingDiagnostic.releasedLaborToGarments = result.laborUsed - beforeRelease;
  // The wool the families went without: the market buys the farms' wool for it next month
  // (docs/plan/wardrobe-fibre-mix.md §7). What they did draw is already in the recipes' record.
  const spins = (product: string) =>
    chains.some(chain => chain.input.name === "Wool" && chain.product.name === product);
  const woolPart = spins("Wool Garments") ? Math.max(0, garmentNeed - linenPart) : 0;
  const woolLots = (garments: number, blankets: number) =>
    garments * WOOL_LOTS_PER_CLOTH * CLOTH_LOTS_PER_GARMENT +
    (spins("Wool Blankets") ? blankets : 0) * WOOL_LOTS_PER_CLOTH * WOOL_CLOTH_LOTS_PER_BLANKET_LOT;
  result.woolShortLots = woolLots(Math.max(0, woolPart - woolMade), Math.max(0, blanketNeed - result.blankets));
  result.woolNeedLots = woolLots(woolPart, blanketNeed);
  result.linenGarments = linenMade;
  completeDiagnostics();
  return result;
}

type RuralTextileRequest = [
  market: Market,
  garmentNeed: number,
  blanketNeed: number,
  garmentBudget: number,
  blanketBudget: number,
  reservation?: RuralBeddingReservation
];

export function settleRuralTextileProduction(...request: RuralTextileRequest): RuralTextileProduction {
  const [market, garments, blankets, garmentBudget, blanketBudget, reservation] = request;
  return runRuralTextileProduction(market, garments, blankets, garmentBudget, blanketBudget, reservation, false);
}

/** Local materials get first call on work and cash; only the residual can order missing inputs. */
export function estimateRuralTextileProduction(...request: RuralTextileRequest): RuralTextileProduction {
  const [market, garments, blankets, garmentBudget, blanketBudget, reservation] = request;
  const local = runRuralTextileProduction(
    market,
    garments,
    blankets,
    garmentBudget,
    blanketBudget,
    reservation,
    true,
    true,
    true
  );
  const spent = local.garmentSpending + local.blanketSpending;
  const workLeft = Math.max(0, local.laborCapacity - local.laborUsed);
  const cashLeft = Math.max(0, getRuralHouseholdWealth(market) - spent);
  if (!(workLeft > 0) || !(cashLeft > 0)) return local;
  const budgetLeft = Math.max(0, garmentBudget + blanketBudget - spent);
  const remainingReservation = reservation
    ? {
        ...reservation,
        wardrobeNeed: Math.max(0, reservation.wardrobeNeed - local.garments),
        blanketNeed: Math.max(0, reservation.blanketNeed - local.blankets)
      }
    : undefined;
  const beddingBudget = remainingReservation
    ? getBeddingCashBudget(budgetLeft, remainingReservation.wardrobeNeed, remainingReservation.wardrobePrice)
    : Math.max(0, blanketBudget - local.blanketSpending);
  const clothingBudget = remainingReservation
    ? Math.max(0, budgetLeft - beddingBudget)
    : Math.max(0, garmentBudget - local.garmentSpending);
  const imported = runRuralTextileProduction(
    market,
    Math.max(0, garments - local.garments),
    Math.max(0, blankets - local.blankets),
    clothingBudget,
    beddingBudget,
    remainingReservation,
    true,
    true,
    false,
    workLeft,
    cashLeft,
    false
  );
  const inputs = { ...local.inputOrders };
  for (const [id, units] of Object.entries(imported.inputOrders ?? {})) inputs[+id] = (inputs[+id] ?? 0) + units;
  return {
    ...local,
    inputOrders: inputs,
    garments: local.garments + imported.garments,
    linenGarments: (local.linenGarments ?? 0) + (imported.linenGarments ?? 0),
    blankets: local.blankets + imported.blankets,
    garmentSpending: local.garmentSpending + imported.garmentSpending,
    blanketSpending: local.blanketSpending + imported.blanketSpending,
    laborUsed: local.laborUsed + imported.laborUsed
  };
}
