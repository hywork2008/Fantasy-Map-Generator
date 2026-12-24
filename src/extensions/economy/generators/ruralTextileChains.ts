/** Supported household fiber/weaving/tailoring routes; specialist and gated recipes stay in workshops. */
import { getLaborPointsPerLotAtDefaultRate } from "./craftDemandCalibration";
import type { Good } from "./goodsGeneratorTypes";

export interface RuralTextileChain {
  input: Good;
  cloth: Good;
  product: Good;
  inputPerCloth: number;
  /** The dye a home-dyed cloth takes besides its fibre (docs/plan/dyes-lead-pewter-1300.md §2.2). */
  dye?: Good;
  dyePerCloth: number;
  weavesCloth: boolean;
  clothPerProduct: number;
  laborPerProduct: number;
}

function singleInputAmounts(good: Good, inputId: number): number[] {
  return inputAmounts(good, inputId, [])
    .filter(row => !row.dye)
    .map(row => row.amount);
}

/** Plain recipes of the one input, alone or with one dye (a good tagged "dye") the homes can buy. */
function inputAmounts(
  good: Good,
  inputId: number,
  goods: readonly Good[]
): { amount: number; dye?: Good; dyeAmount: number }[] {
  if (good.requiredTechnology || good.byproducts?.some(row => row && Object.keys(row).length)) return [];
  return (good.recipes ?? []).flatMap((recipe, index) => {
    if (good.recipeTechnologies?.[index]) return [];
    const entries = Object.entries(recipe);
    const input = entries.find(([id]) => +id === inputId);
    if (!input || !(Number.isFinite(input[1]) && input[1] > 0)) return [];
    if (entries.length === 1) return [{ amount: input[1], dyeAmount: 0 }];
    if (entries.length !== 2) return [];
    const [dyeId, dyeAmount] = entries.find(([id]) => +id !== inputId)!;
    const dye = goods.find(candidate => candidate.i === +dyeId && candidate.tags.includes("dye"));
    return dye && Number.isFinite(dyeAmount) && dyeAmount > 0 ? [{ amount: input[1], dye, dyeAmount }] : [];
  });
}

/** Callers supply enabled goods. Only plain single-input recipes are eligible for home processing. */
export function getRuralTextileChains(goods: readonly Good[]): RuralTextileChain[] {
  const labor = (good: Good) => (getLaborPointsPerLotAtDefaultRate(good.name) ?? 0) * 1000;
  const routes = [
    ["Wool", "Wool Cloth", "Wool Garments"],
    ["Wool", "Undyed Wool Cloth", "Undyed Wool Garments"],
    ["Wool", "Cloth", "Garments"],
    ["Hemp", "Cloth", "Garments"],
    ["Cotton", "Cloth", "Garments"],
    ["Flax", "Linen", "Linen Garments"],
    ["Ramie", "Ramie Cloth", "Ramie Garments"],
    ["Wool", "Wool Cloth", "Wool Blankets"],
    ["Wool", "Undyed Wool Cloth", "Wool Blankets"]
  ];
  const chains: RuralTextileChain[] = [];
  for (const [fiberName, clothName, productName] of routes) {
    const fiber = goods.find(good => good.name === fiberName);
    const cloth = goods.find(good => good.name === clothName);
    const product = goods.find(good => good.name === productName);
    if (!fiber || !cloth || !product || !(labor(cloth) > 0) || !(labor(product) > 0)) continue;
    for (const { amount: fiberPerCloth, dye, dyeAmount } of inputAmounts(cloth, fiber.i, goods)) {
      for (const clothPerProduct of singleInputAmounts(product, cloth.i)) {
        chains.push({
          input: fiber,
          cloth,
          product,
          inputPerCloth: fiberPerCloth,
          ...(dye ? { dye } : {}),
          dyePerCloth: dyeAmount,
          weavesCloth: true,
          clothPerProduct,
          laborPerProduct: labor(product) + clothPerProduct * labor(cloth)
        });
      }
    }
  }
  // Purchased cloth has already incurred weaving work at its producer, wherever it was made.
  for (const [clothName, productName] of [
    ["Wool Cloth", "Wool Garments"],
    ["Undyed Wool Cloth", "Undyed Wool Garments"],
    ["Cloth", "Garments"],
    ["Linen", "Linen Garments"],
    ["Ramie Cloth", "Ramie Garments"],
    ["Wool Cloth", "Wool Blankets"],
    ["Undyed Wool Cloth", "Wool Blankets"]
  ]) {
    const cloth = goods.find(good => good.name === clothName);
    const product = goods.find(good => good.name === productName);
    if (!cloth || !product || !(labor(product) > 0)) continue;
    for (const clothPerProduct of singleInputAmounts(product, cloth.i)) {
      chains.push({
        input: cloth,
        cloth,
        product,
        inputPerCloth: 1,
        dyePerCloth: 0,
        weavesCloth: false,
        clothPerProduct,
        laborPerProduct: labor(product)
      });
    }
  }
  return chains;
}
