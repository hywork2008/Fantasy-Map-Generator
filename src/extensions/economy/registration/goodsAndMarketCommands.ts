import type { SimulationExtensionAPI } from "@/types/extension-api";
import { getGoodCellColumn, getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "../economyContext";
import { syncBurgMarketLedgers } from "../generators/burgMarketLedgers";
import { type Good, Goods, getDefaultGoodTradeProfile } from "../generators/goods-generator";
import { Markets } from "../generators/markets-generator";
import { handleCoreRemoval } from "../generators/orphanedAssets";
import { assignedTradeHeading } from "../generators/tradeHeadings";
import { reanchorWorksToCatchments, synchronizePlayerCommerce } from "./economyGeneration";
import { ECONOMY_EXTENSION_ID } from "./extensionEvents";
import {
  type GoodSettingsRequest,
  isAssignGoodToCellRequest,
  isAssignMarketCellsRequest,
  isBurgIdRequest,
  isGoodIdRequest,
  isGoodSettings,
  isGoodSettingsRequest,
  isMarketColorRequest,
  isMarketIdRequest
} from "./payloads";

function applyGoodSettings(good: Good, request: GoodSettingsRequest): boolean {
  const changed =
    good.name !== request.name ||
    good.value !== request.value ||
    good.unit !== request.unit ||
    good.icon !== request.icon ||
    good.color !== request.color ||
    good.chance !== request.chance ||
    good.distribution !== request.distribution ||
    good.tags.length !== request.tags.length ||
    good.tags.some((tag, index) => tag !== request.tags[index]);
  if (!changed) return false;

  good.name = request.name;
  good.tags = [...request.tags];
  good.value = request.value;
  good.unit = request.unit;
  good.icon = request.icon;
  good.color = request.color;
  good.chance = request.chance;
  good.distribution = request.distribution;
  return true;
}

/** Editing goods, their cells and the markets. Returns what removes each. */
export function registerGoodsAndMarketCommands(api: SimulationExtensionAPI): (() => void)[] {
  return [
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "goods.assignCell",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to assign a good to a cell");
        }
        if (!isAssignGoodToCellRequest(value)) {
          throw new Error("economy.goods.assignCell requires integer cellId and goodId values");
        }

        const goodCellColumn = getGoodCellColumn();
        if (!goodCellColumn.length || value.cellId < 0 || value.cellId >= goodCellColumn.length) {
          throw new Error(`economy.goods.assignCell received invalid cell ${value.cellId}`);
        }

        const currentGoodId = goodCellColumn[value.cellId];
        const nextGoodId = currentGoodId ? 0 : value.goodId;
        if (nextGoodId && !Goods.get(nextGoodId)) {
          throw new Error(`economy.goods.assignCell could not find good ${nextGoodId}`);
        }
        if (currentGoodId === nextGoodId) return { changed: false };

        goodCellColumn[value.cellId] = nextGoodId;
        return { changed: true, result: { cellId: value.cellId, goodId: nextGoodId } };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "goods.update",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) throw new Error("Economy must be enabled to update a good");
        if (!isGoodSettingsRequest(value)) throw new Error("economy.goods.update received invalid settings");

        const good = Goods.get(value.goodId);
        if (!good) throw new Error(`economy.goods.update could not find good ${value.goodId}`);
        const changed = applyGoodSettings(good, value);
        if (changed) {
          Goods.sync();
          synchronizePlayerCommerce();
        }
        return { changed, result: { goodId: good.i } };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "goods.add",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) throw new Error("Economy must be enabled to add a good");
        if (!isGoodSettings(value)) throw new Error("economy.goods.add received invalid settings");

        const goods = getGoods();
        const nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
        const good: Good = {
          i: nextId,
          name: value.name,
          tags: [...value.tags],
          tradeHeading: assignedTradeHeading({ name: value.name, tags: value.tags }),
          value: value.value,
          unit: value.unit,
          icon: value.icon,
          color: value.color,
          chance: value.chance,
          distribution: value.distribution,
          trade: getDefaultGoodTradeProfile({
            name: value.name,
            tags: [...value.tags],
            value: value.value,
            unit: value.unit
          })
        };
        goods.push(good);
        Goods.sync();
        synchronizePlayerCommerce();
        return { changed: true, result: { goodId: nextId } };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "goods.remove",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) throw new Error("Economy must be enabled to remove a good");
        if (!isGoodIdRequest(value)) throw new Error("economy.goods.remove requires an integer goodId");

        const world = getWorldContext();
        const goods = getGoods();
        const index = goods.findIndex(good => good.i === value.goodId);
        if (index === -1) throw new Error(`economy.goods.remove could not find good ${value.goodId}`);
        const goodCellColumn = getGoodCellColumn();
        for (const cellId of world.pack.cells.i) {
          if (goodCellColumn[cellId] === value.goodId) goodCellColumn[cellId] = 0;
        }
        goods.splice(index, 1);
        Goods.sync();
        synchronizePlayerCommerce();
        return { changed: true, result: { goodId: value.goodId } };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "markets.assignCells",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to assign market territory");
        }
        if (!isAssignMarketCellsRequest(value)) {
          throw new Error("economy.markets.assignCells requires integer cell and market ids");
        }

        const world = getWorldContext();
        const cells = world.pack.cells;
        const marketCellColumn = getMarketCellColumn();
        const markets = new Set(getMarkets().map(market => market.i));
        const finalAssignments = new Map<number, number>();
        for (const { cellId, marketId } of value.assignments) {
          if (cellId < 0 || cellId >= marketCellColumn.length) {
            throw new Error(`economy.markets.assignCells received invalid cell ${cellId}`);
          }
          if (marketId < 0 || (marketId !== 0 && !markets.has(marketId))) {
            throw new Error(`economy.markets.assignCells could not find market ${marketId}`);
          }
          finalAssignments.set(cellId, marketId);
        }

        const changedCellIds: number[] = [];
        for (const [cellId, marketId] of finalAssignments) {
          if (marketCellColumn[cellId] === marketId) continue;
          marketCellColumn[cellId] = marketId;
          const burgId = cells.burg[cellId];
          if (burgId && world.pack.burgs[burgId]) world.pack.burgs[burgId].market = marketId;
          changedCellIds.push(cellId);
        }
        if (!changedCellIds.length) return { changed: false };

        reanchorWorksToCatchments();
        Markets.invalidateRuralProductionCache();
        syncBurgMarketLedgers();
        synchronizePlayerCommerce();
        return { changed: true, result: { changedCellIds } };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "markets.add",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) throw new Error("Economy must be enabled to add a market");
        if (!isBurgIdRequest(value)) throw new Error("economy.markets.add requires an integer burgId");

        const market = Markets.addMarket(value.burgId);
        if (!market) return { changed: false };
        reanchorWorksToCatchments();
        synchronizePlayerCommerce();
        return { changed: true, result: { marketId: market.i } };
      }
    }),
    // A town, state or province about to be removed hands over its money and debts (orphanedAssets.ts).
    api.registerCoreRemovalHandler(removal =>
      api.isExtensionEnabled(ECONOMY_EXTENSION_ID) ? handleCoreRemoval(removal) : []
    ),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "markets.remove",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID))
          throw new Error("Economy must be enabled to remove a market");
        if (!isMarketIdRequest(value)) throw new Error("economy.markets.remove requires an integer marketId");

        if (!Markets.removeMarket(value.marketId)) return { changed: false };
        reanchorWorksToCatchments();
        synchronizePlayerCommerce();
        return { changed: true, result: { marketId: value.marketId } };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "markets.setColor",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID))
          throw new Error("Economy must be enabled to update a market");
        if (!isMarketColorRequest(value)) throw new Error("economy.markets.setColor requires a market id and color");

        const market = Markets.get(value.marketId);
        if (!market) throw new Error(`economy.markets.setColor could not find market ${value.marketId}`);
        if (market.color === value.color) return { changed: false };
        market.color = value.color;
        return { changed: true, result: { marketId: market.i, color: market.color } };
      }
    })
  ];
}
