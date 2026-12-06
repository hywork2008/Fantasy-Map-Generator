import React from "react";
import { useTranslation } from "react-i18next";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import {
  assignMineOwner,
  assignSaltworksOwner,
  assignTownRightOwner,
  automateActiveSaltPolicy,
  cancelTransportAssetOrder,
  createPlayerTransportOrder,
  downloadStockCsv,
  getTransportAssetOrderBlueprints,
  openActiveMarketDeals,
  open as openMarketOverview,
  openTradeOpportunities,
  proposeActiveSaltPolicy,
  refreshMarketOverview,
  renameActiveMarket,
  resetActiveMarketName
} from "@/extensions/economy/controllers/market-overview";
import type { TransportAssetOrder } from "@/extensions/economy/generators/marketTypes";
import { TradeLogisticsSettings } from "@/extensions/economy/generators/tradeLogisticsSettings";
import {
  type MarketOverviewBurgMerchantRow,
  type MarketOverviewRow,
  type MarketOverviewTransportAssetRow,
  type MarketOverviewTransportOrderRow,
  type MarketSaltPolicyRow,
  useMarketOverviewState
} from "@/extensions/economy/store/marketOverviewState";
import { GoodIcon } from "@/extensions/economy/ui/components/GoodIcon";
import {
  closeDialog,
  Dialog,
  IconButton,
  openDialog,
  SortableHeader,
  useDialogState,
  VirtualTableBody
} from "@/extensions/hostUi";
import { formatPrice } from "@/extensions/hostUtils";

function SortHeaderMerchants({
  field,
  label,
  tip,
  numeric,
  width,
  merchantsSortBy,
  merchantsSortOrder,
  handleMerchantsSort
}: {
  field: string;
  label: string;
  tip: string;
  numeric?: boolean;
  width?: string;
  merchantsSortBy: string;
  merchantsSortOrder: "asc" | "desc";
  handleMerchantsSort: (_field: string) => void;
}) {
  return (
    <SortableHeader
      field={field}
      label={label}
      sortBy={merchantsSortBy}
      sortOrder={merchantsSortOrder}
      onSort={handleMerchantsSort}
      tip={tip}
      numeric={numeric}
      style={width ? { width } : undefined}
    />
  );
}

function SortHeaderGoods({
  field,
  label,
  tip,
  numeric,
  width,
  goodsSortBy,
  goodsSortOrder,
  handleGoodsSort
}: {
  field: string;
  label: string;
  tip: string;
  numeric?: boolean;
  width?: string;
  goodsSortBy: string;
  goodsSortOrder: "asc" | "desc";
  handleGoodsSort: (_field: string) => void;
}) {
  return (
    <SortableHeader
      field={field}
      label={label}
      sortBy={goodsSortBy}
      sortOrder={goodsSortOrder}
      onSort={handleGoodsSort}
      tip={tip}
      numeric={numeric}
      style={width ? { width } : undefined}
    />
  );
}

const TRANSPORT_ORDER_STATUS_KEYS: Record<MarketOverviewTransportOrderRow["status"], string> = {
  queued: "extensions.marketOverview.statusQueued",
  waitingMaterials: "extensions.marketOverview.statusWaiting",
  building: "extensions.marketOverview.statusBuilding",
  completed: "extensions.marketOverview.statusCompleted",
  cancelled: "extensions.marketOverview.statusCancelled"
};

const TRANSPORT_ORDER_BLOCKED_KEYS: Record<NonNullable<MarketOverviewTransportOrderRow["blockedReason"]>, string> = {
  insufficientTreasury: "extensions.marketOverview.blockedTreasury",
  budgetLimit: "extensions.marketOverview.blockedBudget",
  missingMaterials: "extensions.marketOverview.blockedMaterials",
  missingCraftWorkers: "extensions.marketOverview.blockedWorkers"
};

const TRANSPORT_ASSET_NAME_KEYS: Record<string, string> = {
  "pack-train": "extensions.marketOverview.assetPackTrain",
  "Pack train": "extensions.marketOverview.assetPackTrain",
  cart: "extensions.marketOverview.assetCart",
  Cart: "extensions.marketOverview.assetCart",
  wagon: "extensions.marketOverview.assetWagon",
  Wagon: "extensions.marketOverview.assetWagon",
  "river-barge": "extensions.marketOverview.assetRiverBarge",
  "River barge": "extensions.marketOverview.assetRiverBarge"
};

const TRANSPORT_ASSET_BLUEPRINTS = getTransportAssetOrderBlueprints();

function transportAssetLabel(assetId: string, fallback: string, t: (key: string) => string): string {
  return TRANSPORT_ASSET_NAME_KEYS[assetId] ? t(TRANSPORT_ASSET_NAME_KEYS[assetId]) : fallback;
}

function SaltPolicyControls({ row }: { row: MarketSaltPolicyRow }) {
  const { t } = useTranslation();
  const [mode, setMode] = React.useState(row.mode);
  const [rate, setRate] = React.useState(String(row.taxRate * 100));
  const [compulsory, setCompulsory] = React.useState(row.compulsoryPurchase);
  React.useEffect(() => {
    setMode(row.mode);
    setRate(String(row.taxRate * 100));
    setCompulsory(row.compulsoryPurchase);
  }, [row.mode, row.taxRate, row.compulsoryPurchase]);
  return (
    <fieldset>
      <legend>
        {row.name} — {t("extensions.marketOverview.saltPolicy")}
      </legend>
      <label>
        <input
          type="checkbox"
          checked={row.automated}
          onChange={event => automateActiveSaltPolicy(row.stateId, event.target.checked)}
        />
        {t("extensions.marketOverview.saltPolicyAuto")}
      </label>
      <p>{t("extensions.marketOverview.saltPolicyTip")}</p>
      <label>
        {t("extensions.marketOverview.saltRights")}{" "}
        <select value={mode} onChange={event => setMode(event.target.value as "open" | "monopoly")}>
          <option value="open">{t("extensions.marketOverview.saltOpen")}</option>
          <option value="monopoly">{t("extensions.marketOverview.saltMonopoly")}</option>
        </select>
      </label>
      <label>
        {t("extensions.marketOverview.saltSurcharge")}{" "}
        <input type="number" min="0" max="200" step="5" value={rate} onChange={event => setRate(event.target.value)} />
      </label>
      <label>
        <input type="checkbox" checked={compulsory} onChange={event => setCompulsory(event.target.checked)} />
        {t("extensions.marketOverview.saltCompulsory")}
      </label>
      <button
        type="button"
        onClick={() => {
          if (rate.trim()) proposeActiveSaltPolicy(row.stateId, mode, Number(rate) / 100, compulsory);
        }}
      >
        {t("extensions.marketOverview.saltPropose")}
      </button>
      <p>
        {t("extensions.marketOverview.saltPolicyResult", {
          decision: t(`extensions.marketOverview.saltDecision_${row.decision ?? "unchanged"}`),
          tax: formatPrice(row.taxPaid),
          farm: formatPrice(row.taxFarmPaid),
          smuggled: row.smuggled.toFixed(2),
          quota: row.unmetQuota.toFixed(2),
          unrest: row.unrest.toFixed(1)
        })}{" "}
        {row.revolt && <strong>{t("extensions.marketOverview.saltRevolt")}</strong>}
      </p>
    </fieldset>
  );
}

export const MarketOverviewDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("marketOverview"));
  const marketId = useDialogState(state => state.dialogConfigs.marketOverview?.marketId as number | undefined);
  const name = useMarketOverviewState(state => state.name);
  const defaultName = useMarketOverviewState(state => state.defaultName);
  const owner = useMarketOverviewState(state => state.owner);
  const rows = useMarketOverviewState(state => state.rows);
  const saltworksRows = useMarketOverviewState(state => state.saltworksRows);
  const mineRows = useMarketOverviewState(state => state.mineRows);
  const townRightRows = useMarketOverviewState(state => state.townRightRows);
  const saltPolicyRows = useMarketOverviewState(state => state.saltPolicyRows);
  const burgMerchantRows = useMarketOverviewState(state => state.burgMerchantRows);
  const transportAssetRows = useMarketOverviewState(state => state.transportAssetRows);
  const transportOrderRows = useMarketOverviewState(state => state.transportOrderRows);
  const cellsCount = useMarketOverviewState(state => state.cellsCount);
  const burgsCount = useMarketOverviewState(state => state.burgsCount);
  const totalStock = useMarketOverviewState(state => state.totalStock);
  const agTechStockPercent = useMarketOverviewState(state => state.agTechStockPercent);
  const transportCargoCapacitySlots = useMarketOverviewState(state => state.transportCargoCapacitySlots);
  const transportReadyCapacitySlots = useMarketOverviewState(state => state.transportReadyCapacitySlots);
  const transportUtilizationPercent = useMarketOverviewState(state => state.transportUtilizationPercent);
  const tradeWorkingCapital = useMarketOverviewState(state => state.tradeWorkingCapital);
  const tradeCapitalLocked = useMarketOverviewState(state => state.tradeCapitalLocked);
  const tradeCapitalAvailable = useMarketOverviewState(state => state.tradeCapitalAvailable);
  const exportStagingLotCount = useMarketOverviewState(state => state.exportStagingLotCount);
  const exportStagingUnits = useMarketOverviewState(state => state.exportStagingUnits);
  const exportStagingValue = useMarketOverviewState(state => state.exportStagingValue);
  const merchantOrganizationName = useMarketOverviewState(state => state.merchantOrganizationName);
  const foodLedger = useMarketOverviewState(state => state.foodLedger);
  const headerRef = React.useRef<HTMLTableSectionElement | null>(null);
  const [activeTab, setActiveTab] = React.useState<
    "goods" | "burgMerchants" | "transportAssets" | "saltworks" | "mines"
  >("goods");
  const [transportBlueprintId, setTransportBlueprintId] = React.useState<TransportAssetOrder["blueprintId"]>("cart");
  const [transportQuantity, setTransportQuantity] = React.useState("1");
  const [transportBudgetLimit, setTransportBudgetLimit] = React.useState("");

  const [goodsSortBy, setGoodsSortBy] = React.useState<keyof MarketOverviewRow>("stock");
  const [goodsSortOrder, setGoodsSortOrder] = React.useState<"asc" | "desc">("desc");

  const [merchantsSortBy, setMerchantsSortBy] = React.useState<keyof MarketOverviewBurgMerchantRow>("topRevenue");
  const [merchantsSortOrder, setMerchantsSortOrder] = React.useState<"asc" | "desc">("desc");

  const merchantsRef = React.useRef<HTMLDivElement | null>(null);
  const transportAssetsRef = React.useRef<HTMLDivElement | null>(null);

  const handleTransportOrderSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const quantity = Number(transportQuantity);
    const budgetLimit = Number(transportBudgetLimit);
    if (createPlayerTransportOrder({ blueprintId: transportBlueprintId, quantity, budgetLimit })) {
      setTransportQuantity("1");
      setTransportBudgetLimit("");
    }
  };

  const handleGoodsSort = (field: string) => {
    if (goodsSortBy === field) setGoodsSortOrder(prev => (prev === "asc" ? "desc" : "asc"));
    else {
      setGoodsSortBy(field as keyof MarketOverviewRow);
      setGoodsSortOrder(field === "goodName" ? "asc" : "desc");
    }
  };

  const handleMerchantsSort = (field: string) => {
    if (merchantsSortBy === field) setMerchantsSortOrder(prev => (prev === "asc" ? "desc" : "asc"));
    else {
      setMerchantsSortBy(field as keyof MarketOverviewBurgMerchantRow);
      setMerchantsSortOrder(field === "burgName" || field === "topMerchantName" || field === "rivals" ? "asc" : "desc");
    }
  };

  const sortedGoods = React.useMemo(() => {
    const arr = [...rows];
    arr.sort((a, b) => {
      const aVal = a[goodsSortBy] ?? "";
      const bVal = b[goodsSortBy] ?? "";
      const dir = goodsSortOrder === "asc" ? 1 : -1;
      if (aVal > bVal) return 1 * dir;
      if (aVal < bVal) return -1 * dir;
      return 0;
    });
    return arr;
  }, [rows, goodsSortBy, goodsSortOrder]);

  const sortedMerchants = React.useMemo(() => {
    const arr = [...burgMerchantRows];
    arr.sort((a, b) => {
      const aVal = a[merchantsSortBy] ?? "";
      const bVal = b[merchantsSortBy] ?? "";
      const dir = merchantsSortOrder === "asc" ? 1 : -1;
      if (aVal > bVal) return 1 * dir;
      if (aVal < bVal) return -1 * dir;
      return 0;
    });
    return arr;
  }, [burgMerchantRows, merchantsSortBy, merchantsSortOrder]);

  React.useEffect(() => {
    if (isOpen && marketId != null) {
      setTimeout(() => openMarketOverview(marketId), 0);
    }
  }, [isOpen, marketId]);

  return (
    <Dialog
      isOpen={isOpen}
      title={t("extensions.titles.marketOverview")}
      onClose={() => closeDialog("marketOverview")}
      className="fmg-dialog--table"
    >
      <div id="marketOverviewContainer">
        <div id="marketOverviewNameLine" className="d-flex header">
          <div className="label">{t("extensions.marketOverview.name")}</div>
          <input
            id="marketOverviewName"
            data-tip={t("extensions.marketOverview.nameTip")}
            autoCorrect="off"
            spellCheck={false}
            value={name}
            placeholder={defaultName}
            onChange={e => renameActiveMarket(e.target.value)}
          />
          <IconButton
            id="marketOverviewNameReset"
            data-tip={t("extensions.marketOverview.nameResetTip")}
            className="icon-ccw pointer -3em"
            onClick={resetActiveMarketName}
          />
        </div>

        <div className="totalLine" id="marketOverviewTradeLogistics">
          {merchantOrganizationName ? (
            <div data-tip={t("extensions.marketOverview.companyTip")}>{merchantOrganizationName}</div>
          ) : null}
          <div data-tip={t("extensions.marketOverview.tradeCapitalTip")}>
            {t("extensions.marketOverview.tradeCapital", {
              free: formatPrice(tradeCapitalAvailable),
              total: formatPrice(tradeWorkingCapital)
            })}
            {tradeCapitalLocked > 0
              ? t("extensions.marketOverview.tradeCapitalLocked", { locked: formatPrice(tradeCapitalLocked) })
              : ""}
          </div>
          <div data-tip={t("extensions.marketOverview.exportWarehouseTip")}>
            {t("extensions.marketOverview.exportWarehouse", {
              lots: exportStagingLotCount,
              units: exportStagingUnits,
              value: formatPrice(exportStagingValue)
            })}
          </div>
          <div data-tip={t("extensions.marketOverview.sailScheduleTip")}>
            {t("extensions.marketOverview.sailSchedule", {
              days: TradeLogisticsSettings.getOptions().sailDays.join(" / ")
            })}
          </div>
        </div>

        {foodLedger && (
          <div className="totalLine" id="marketOverviewFoodLedger">
            <div data-tip={t("extensions.marketOverview.localGrainTip")}>
              {t("extensions.marketOverview.localGrain", { value: foodLedger.localProduction })}
            </div>
            <div data-tip={t("extensions.marketOverview.foodNeedTip")}>
              {t("extensions.marketOverview.foodNeed", { value: foodLedger.quarterlyNeed })}
            </div>
            <div data-tip={t("extensions.marketOverview.importedTip")}>
              {t("extensions.marketOverview.imported", {
                value: foodLedger.importedFood,
                pct: foodLedger.importSharePercent
              })}
            </div>
            <div data-tip={t("extensions.marketOverview.reserveGapTip")}>
              {t("extensions.marketOverview.reserveGap", { value: foodLedger.reserveGap })}
            </div>
            <div data-tip={t("extensions.marketOverview.foodStockTip")}>
              {t("extensions.marketOverview.foodStock", {
                value: foodLedger.stock,
                months: foodLedger.stockMonths
              })}
            </div>
          </div>
        )}

        <div className="tab d-flex">
          <button
            type="button"
            className={`options ${activeTab === "goods" ? "active" : ""}`}
            onClick={() => setActiveTab("goods")}
          >
            {t("extensions.marketOverview.tabGoods")}
          </button>
          <button
            type="button"
            className={`options ${activeTab === "burgMerchants" ? "active" : ""}`}
            onClick={() => setActiveTab("burgMerchants")}
          >
            {t("extensions.marketOverview.tabMerchants")}
          </button>
          <button
            type="button"
            className={`options ${activeTab === "transportAssets" ? "active" : ""}`}
            onClick={() => setActiveTab("transportAssets")}
          >
            {t("extensions.marketOverview.tabTransport")}
          </button>
          <button
            type="button"
            className={`options ${activeTab === "saltworks" ? "active" : ""}`}
            onClick={() => setActiveTab("saltworks")}
          >
            {t("extensions.marketOverview.tabSaltworks")}
          </button>
          <button
            type="button"
            className={`options ${activeTab === "mines" ? "active" : ""}`}
            onClick={() => setActiveTab("mines")}
          >
            {t("extensions.marketOverview.tabMines")}
          </button>
        </div>

        {activeTab === "mines" && (
          <div className="table">
            <p>{t("extensions.marketOverview.mineOwnershipTip")}</p>
            <table className="fmg-table">
              <thead>
                <tr>
                  <th>{t("extensions.marketOverview.mine")}</th>
                  <th>{t("extensions.marketOverview.mineOwner")}</th>
                  <th>{t("extensions.marketOverview.mineOwnerCash")}</th>
                  <th>{t("extensions.marketOverview.mineOutput")}</th>
                </tr>
              </thead>
              <tbody>
                {mineRows.map(row => {
                  const ownerKey = row.owner ? `${row.owner.kind}:${row.owner.id}` : "";
                  const available = row.options.some(option => `${option.owner.kind}:${option.owner.id}` === ownerKey);
                  return (
                    <tr key={row.id}>
                      <td>#{row.id}</td>
                      <td>
                        <select
                          aria-label={`${t("extensions.marketOverview.mineOwner")} #${row.id}`}
                          value={ownerKey}
                          onChange={event => {
                            assignMineOwner(row.id, event.target.value);
                          }}
                        >
                          {!available && (
                            <option value={ownerKey} disabled>
                              {t("extensions.marketOverview.mineOwnerUnavailable")}
                            </option>
                          )}
                          {row.options.map(option => (
                            <option
                              key={`${option.owner.kind}:${option.owner.id}`}
                              value={`${option.owner.kind}:${option.owner.id}`}
                            >
                              {t(`extensions.marketOverview.mineOwner_${option.owner.kind}`)}: {option.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>{row.cash === null ? "—" : formatPrice(row.cash)}</td>
                      <td>{row.annualOutputTons.toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p>{t("extensions.marketOverview.townRightsTip")}</p>
            <table className="fmg-table">
              <thead>
                <tr>
                  <th>{t("extensions.marketOverview.townRight")}</th>
                  <th>{t("extensions.marketOverview.mineOwner")}</th>
                  <th>{t("extensions.marketOverview.mineOwnerCash")}</th>
                </tr>
              </thead>
              <tbody>
                {townRightRows.map(row => {
                  const ownerKey = row.owner ? `${row.owner.kind}:${row.owner.id}` : "";
                  const available = row.options.some(option => `${option.owner.kind}:${option.owner.id}` === ownerKey);
                  const label = `${t(`extensions.marketOverview.townRight_${row.kind}`)}: ${row.burgName}`;
                  return (
                    <tr key={`${row.kind}:${row.burgId}`}>
                      <td>{label}</td>
                      <td>
                        <select
                          aria-label={`${t("extensions.marketOverview.mineOwner")} ${label}`}
                          value={ownerKey}
                          onChange={event => {
                            assignTownRightOwner(row.kind, row.burgId, event.target.value);
                          }}
                        >
                          {!available && (
                            <option value={ownerKey} disabled>
                              {t("extensions.marketOverview.mineOwnerUnavailable")}
                            </option>
                          )}
                          {row.options.map(option => (
                            <option
                              key={`${option.owner.kind}:${option.owner.id}`}
                              value={`${option.owner.kind}:${option.owner.id}`}
                            >
                              {t(`extensions.marketOverview.mineOwner_${option.owner.kind}`)}: {option.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>{row.cash === null ? "—" : formatPrice(row.cash)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === "saltworks" && (
          <div className="table">
            {saltPolicyRows.map(row => (
              <SaltPolicyControls key={row.stateId} row={row} />
            ))}
            <p>{t("extensions.marketOverview.saltOwnershipTip")}</p>
            <table className="fmg-table">
              <thead>
                <tr>
                  <th>{t("extensions.marketOverview.tabSaltworks")}</th>
                  <th>{t("extensions.marketOverview.saltOwner")}</th>
                  <th>{t("extensions.marketOverview.saltSettlementOwner")}</th>
                  <th>{t("extensions.marketOverview.saltCash")}</th>
                  <th>{t("extensions.marketOverview.saltOperator")}</th>
                  <th>{t("extensions.marketOverview.saltOutput")}</th>
                  <th>{t("extensions.marketOverview.saltReceipts")}</th>
                  <th>{t("extensions.marketOverview.saltExpenses")}</th>
                </tr>
              </thead>
              <tbody>
                {saltworksRows.map(row => {
                  const ownerKey = `${row.owner.kind}:${row.owner.id}`;
                  const available = row.options.some(option => `${option.owner.kind}:${option.owner.id}` === ownerKey);
                  return (
                    <tr key={row.id}>
                      <td>#{row.id}</td>
                      <td>
                        <select
                          aria-label={`${t("extensions.marketOverview.saltOwner")} #${row.id}`}
                          value={ownerKey}
                          onChange={event => {
                            assignSaltworksOwner(row.id, event.target.value);
                          }}
                        >
                          {!available && (
                            <option value={ownerKey} disabled>
                              {t("extensions.marketOverview.saltOwnerUnavailable")}
                            </option>
                          )}
                          {row.options.map(option => (
                            <option
                              key={`${option.owner.kind}:${option.owner.id}`}
                              value={`${option.owner.kind}:${option.owner.id}`}
                            >
                              {t(`extensions.marketOverview.saltOwner_${option.owner.kind}`)}: {option.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {row.settlementOwner
                          ? `${t(`extensions.marketOverview.saltOwner_${row.settlementOwner.kind}`)} #${row.settlementOwner.id}`
                          : "—"}
                      </td>
                      <td>
                        {row.cash === null
                          ? t("extensions.marketOverview.saltOwnerUnavailable")
                          : formatPrice(row.cash)}
                      </td>
                      <td>
                        {t(`extensions.marketOverview.saltOwner_${row.operator.kind}`)} #{row.operator.id}:{" "}
                        {row.operatingCash === null ? "—" : formatPrice(row.operatingCash)}
                      </td>
                      <td>{row.output.toFixed(2)}</td>
                      <td>{formatPrice(row.receipts)}</td>
                      <td>{formatPrice(row.expenses)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === "goods" && (
          <>
            <div ref={headerRef} id="marketOverviewGoodsBody" className="table">
              <table className="fmg-table">
                <colgroup>
                  <col />
                  <col />
                  <col />
                  <col />
                </colgroup>
                <thead id="marketOverviewHeader">
                  <tr className="header">
                    <th />
                    <SortHeaderGoods
                      goodsSortBy={goodsSortBy}
                      goodsSortOrder={goodsSortOrder}
                      handleGoodsSort={handleGoodsSort}
                      field="goodName"
                      label={t("extensions.marketOverview.good")}
                      tip={t("extensions.marketOverview.goodTip")}
                    />
                    <SortHeaderGoods
                      goodsSortBy={goodsSortBy}
                      goodsSortOrder={goodsSortOrder}
                      handleGoodsSort={handleGoodsSort}
                      field="stock"
                      label={t("extensions.marketOverview.stock")}
                      tip={t("extensions.marketOverview.stockTip")}
                      numeric
                    />
                    <SortHeaderGoods
                      goodsSortBy={goodsSortBy}
                      goodsSortOrder={goodsSortOrder}
                      handleGoodsSort={handleGoodsSort}
                      field="price"
                      label={t("extensions.marketOverview.price")}
                      tip={t("extensions.marketOverview.priceTip")}
                      numeric
                    />
                  </tr>
                </thead>
                {rows.length === 0 ? (
                  <tbody>
                    <tr>
                      <td colSpan={4}>
                        <span>{t("extensions.marketOverview.emptyGoods")}</span>
                      </td>
                    </tr>
                  </tbody>
                ) : (
                  <VirtualTableBody
                    items={sortedGoods}
                    scrollElementRef={headerRef}
                    renderRow={row => (
                      <tr
                        key={row.goodId}
                        className="states marketGood"
                        data-good={row.goodName}
                        data-stock={row.stock}
                        data-price={row.price}
                      >
                        <td>
                          <GoodIcon
                            icon={row.goodIcon}
                            size="2em"
                            color={row.goodColor}
                            stroke={row.goodStroke}
                            label={row.goodName}
                            tip={t("extensions.marketOverview.goodIcon")}
                          />
                        </td>
                        <td data-tip={t("extensions.marketOverview.goodName")} className="goodName">
                          {row.goodName}
                        </td>
                        <td data-tip={t("extensions.marketOverview.goodStock")} className="marketGoodStock">
                          {row.stock}
                        </td>
                        <td data-tip={t("extensions.marketOverview.goodPrice")} className="marketGoodPrice">
                          {formatPrice(row.price)}
                        </td>
                      </tr>
                    )}
                  />
                )}
              </table>
            </div>

            <div id="marketOverviewSummary" className="totalLine">
              <div>{t("extensions.marketOverview.cells", { count: cellsCount })}</div>
              <div>{t("extensions.marketOverview.burgs", { count: burgsCount })}</div>
              <div>{t("extensions.marketOverview.stockTotal", { count: totalStock })}</div>
              <div data-tip={t("extensions.marketOverview.agTechTip")}>
                {t("extensions.marketOverview.agTech", { pct: agTechStockPercent })}
              </div>
            </div>
            <div id="marketOverviewInfo">
              {owner && (
                <>
                  <svg className="coaIcon" viewBox="0 0 200 200">
                    <title>{t("extensions.marketOverview.coaTitle", { name: owner.name })}</title>
                    <use href={`#${owner.coaId}`} />
                  </svg>
                  <b>{t("extensions.marketOverview.centerState")}</b> {owner.name}
                </>
              )}
            </div>
          </>
        )}

        {activeTab === "burgMerchants" && (
          <div ref={merchantsRef} id="marketOverviewBurgMerchants" className="table">
            <table className="fmg-table">
              <colgroup>
                <col />
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr className="header">
                  <SortHeaderMerchants
                    merchantsSortBy={merchantsSortBy}
                    merchantsSortOrder={merchantsSortOrder}
                    handleMerchantsSort={handleMerchantsSort}
                    field="burgName"
                    label={t("extensions.marketOverview.burg")}
                    tip={t("extensions.marketOverview.burgTip")}
                  />
                  <SortHeaderMerchants
                    merchantsSortBy={merchantsSortBy}
                    merchantsSortOrder={merchantsSortOrder}
                    handleMerchantsSort={handleMerchantsSort}
                    field="topMerchantName"
                    label={t("extensions.marketOverview.topMerchant")}
                    tip={t("extensions.marketOverview.topMerchantTip")}
                  />
                  <SortHeaderMerchants
                    merchantsSortBy={merchantsSortBy}
                    merchantsSortOrder={merchantsSortOrder}
                    handleMerchantsSort={handleMerchantsSort}
                    field="topShare"
                    label={t("extensions.marketOverview.share")}
                    tip={t("extensions.marketOverview.shareTip")}
                    numeric
                  />
                  <SortHeaderMerchants
                    merchantsSortBy={merchantsSortBy}
                    merchantsSortOrder={merchantsSortOrder}
                    handleMerchantsSort={handleMerchantsSort}
                    field="topRevenue"
                    label={t("extensions.marketOverview.revenue")}
                    tip={t("extensions.marketOverview.revenueTip")}
                    numeric
                  />
                  <SortHeaderMerchants
                    merchantsSortBy={merchantsSortBy}
                    merchantsSortOrder={merchantsSortOrder}
                    handleMerchantsSort={handleMerchantsSort}
                    field="rivals"
                    label={t("extensions.marketOverview.rivals")}
                    tip={t("extensions.marketOverview.rivalsTip")}
                  />
                </tr>
              </thead>
              {burgMerchantRows.length === 0 ? (
                <tbody>
                  <tr>
                    <td colSpan={5}>{t("extensions.marketOverview.emptyMerchants")}</td>
                  </tr>
                </tbody>
              ) : (
                <VirtualTableBody
                  items={sortedMerchants}
                  scrollElementRef={merchantsRef}
                  renderRow={row => (
                    <tr key={row.burgId} className="states">
                      <td>{row.burgName}</td>
                      <td
                        className={row.topMerchantId !== undefined ? "pointer actionLink" : ""}
                        data-tip={
                          row.topMerchantId !== undefined
                            ? t("extensions.marketOverview.topMerchantClickTip")
                            : undefined
                        }
                        onClick={e => {
                          if (row.topMerchantId !== undefined) {
                            e.stopPropagation();
                            useCharactersUiState.getState().openCharacterDetails(row.topMerchantId);
                            openDialog("characterDetails");
                          }
                        }}
                      >
                        {row.topMerchantName}
                      </td>
                      <td className="numeric">{row.topShare.toFixed(1)}%</td>
                      <td className="numeric">{formatPrice(row.topRevenue)}</td>
                      <td>{row.rivals}</td>
                    </tr>
                  )}
                />
              )}
            </table>
          </div>
        )}

        {activeTab === "transportAssets" && (
          <>
            <div ref={transportAssetsRef} id="marketOverviewTransportAssets" className="table">
              <table className="fmg-table">
                <thead>
                  <tr className="header">
                    <th>{t("extensions.marketOverview.asset")}</th>
                    <th className="numeric" data-tip={t("extensions.marketOverview.slotsTip")}>
                      {t("extensions.marketOverview.slots")}
                    </th>
                    <th className="numeric" data-tip={t("extensions.marketOverview.availableTip")}>
                      {t("extensions.marketOverview.available")}
                    </th>
                    <th className="numeric" data-tip={t("extensions.marketOverview.reservedTip")}>
                      {t("extensions.marketOverview.reserved")}
                    </th>
                    <th className="numeric" data-tip={t("extensions.marketOverview.inTransitTip")}>
                      {t("extensions.marketOverview.inTransit")}
                    </th>
                    <th className="numeric" data-tip={t("extensions.marketOverview.maintenanceTip")}>
                      {t("extensions.marketOverview.maintenance")}
                    </th>
                    <th className="numeric">{t("extensions.marketOverview.total")}</th>
                    <th className="numeric" data-tip={t("extensions.marketOverview.readySlotsTip")}>
                      {t("extensions.marketOverview.readySlots")}
                    </th>
                  </tr>
                </thead>
                {transportAssetRows.length === 0 ? (
                  <tbody>
                    <tr>
                      <td colSpan={8}>{t("extensions.marketOverview.emptyAssets")}</td>
                    </tr>
                  </tbody>
                ) : (
                  <VirtualTableBody
                    items={transportAssetRows}
                    scrollElementRef={transportAssetsRef}
                    renderRow={(row: MarketOverviewTransportAssetRow) => (
                      <tr key={row.assetId} className="states">
                        <td>{transportAssetLabel(row.assetId, row.assetName, t)}</td>
                        <td className="numeric">{row.cargoCapacitySlots}</td>
                        <td className="numeric">{row.available}</td>
                        <td className="numeric">{row.reserved}</td>
                        <td className="numeric">{row.inTransit}</td>
                        <td className="numeric">{row.maintenance}</td>
                        <td className="numeric">{row.total}</td>
                        <td className="numeric">{row.available * row.cargoCapacitySlots}</td>
                      </tr>
                    )}
                  />
                )}
              </table>
            </div>
            <div className="totalLine">
              <div data-tip={t("extensions.marketOverview.fleetCapacityTip")}>
                {t("extensions.marketOverview.fleetCapacity", { slots: transportCargoCapacitySlots })}
              </div>
              <div data-tip={t("extensions.marketOverview.readyCapacityTip")}>
                {t("extensions.marketOverview.readyCapacity", { slots: transportReadyCapacitySlots })}
              </div>
              <div data-tip={t("extensions.marketOverview.fleetUtilTip")}>
                {t("extensions.marketOverview.fleetUtil", { pct: transportUtilizationPercent })}
              </div>
            </div>
            <section id="marketOverviewTransportOrders" aria-labelledby="marketOverviewTransportOrdersHeading">
              <div className="header d-flex">
                <b id="marketOverviewTransportOrdersHeading">{t("extensions.marketOverview.orderLedger")}</b>
                <span data-tip={t("extensions.marketOverview.playerPriorityTip")}>
                  {t("extensions.marketOverview.playerPriority")}
                </span>
              </div>
              {transportOrderRows.length === 0 ? (
                <p>{t("extensions.marketOverview.emptyOrders")}</p>
              ) : (
                <div className="table">
                  <table className="fmg-table">
                    <thead>
                      <tr className="header">
                        <th>{t("extensions.marketOverview.order")}</th>
                        <th>{t("extensions.marketOverview.materials")}</th>
                        <th>{t("extensions.marketOverview.progress")}</th>
                        <th>{t("extensions.marketOverview.budget")}</th>
                        <th>{t("extensions.marketOverview.status")}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {transportOrderRows.map((row: MarketOverviewTransportOrderRow) => (
                        <tr key={row.id} className="states">
                          <td>
                            {transportAssetLabel(row.blueprintName, row.blueprintName, t)} ×{row.quantity}
                            <small>
                              {row.requestedBy === "player"
                                ? t("extensions.marketOverview.playerOrder")
                                : t("extensions.marketOverview.autoReplacement")}
                            </small>
                          </td>
                          <td>
                            {row.materials.length
                              ? row.materials
                                  .map(material =>
                                    t("extensions.marketOverview.materialItem", {
                                      name: t(`economy.goods.names.${material.name}`, {
                                        defaultValue: material.name
                                      }),
                                      units: material.units
                                    })
                                  )
                                  .join(", ")
                              : t("extensions.marketOverview.unknownMaterials")}
                          </td>
                          <td
                            data-tip={t("extensions.marketOverview.progressTip", {
                              done: row.workPoints,
                              required: row.requiredWorkPoints
                            })}
                          >
                            {t("extensions.marketOverview.progressCell", {
                              done: row.completedQuantity,
                              qty: row.quantity,
                              pct: row.progressPercent
                            })}
                          </td>
                          <td>
                            {row.budgetLimit === undefined ? "—" : formatPrice(row.budgetLimit)}
                            {row.fundedAmount > 0 && (
                              <small>
                                {t("extensions.marketOverview.funded", { value: formatPrice(row.fundedAmount) })}
                              </small>
                            )}
                          </td>
                          <td
                            data-tip={
                              row.blockedReason ? t(TRANSPORT_ORDER_BLOCKED_KEYS[row.blockedReason]) : undefined
                            }
                          >
                            {t(TRANSPORT_ORDER_STATUS_KEYS[row.status])}
                            {row.blockedReason && <small>{t(TRANSPORT_ORDER_BLOCKED_KEYS[row.blockedReason])}</small>}
                          </td>
                          <td>
                            {row.requestedBy === "player" &&
                            row.status !== "completed" &&
                            row.status !== "cancelled" ? (
                              <button
                                type="button"
                                data-tip={t("extensions.marketOverview.cancelTip")}
                                onClick={() => cancelTransportAssetOrder(row.id)}
                              >
                                {t("extensions.marketOverview.cancel")}
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <form id="marketOverviewTransportOrderForm" onSubmit={handleTransportOrderSubmit}>
                <div className="header">{t("extensions.marketOverview.orderForm")}</div>
                <label>
                  {t("extensions.marketOverview.market")}
                  <input
                    value={name || defaultName || t("extensions.marketOverview.selectedMarket")}
                    readOnly
                    aria-readonly="true"
                  />
                </label>
                <label>
                  {t("extensions.marketOverview.asset")}
                  <select
                    value={transportBlueprintId}
                    onChange={event =>
                      setTransportBlueprintId(event.target.value as TransportAssetOrder["blueprintId"])
                    }
                  >
                    {TRANSPORT_ASSET_BLUEPRINTS.map(blueprint => (
                      <option key={blueprint.id} value={blueprint.id}>
                        {t("extensions.marketOverview.blueprintSlots", {
                          name: transportAssetLabel(blueprint.id, blueprint.id, t),
                          slots: blueprint.cargoCapacitySlots
                        })}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("extensions.marketOverview.quantity")}
                  <input
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    value={transportQuantity}
                    onChange={event => setTransportQuantity(event.target.value)}
                  />
                </label>
                <label>
                  {t("extensions.marketOverview.budgetLimit")}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    required
                    value={transportBudgetLimit}
                    onChange={event => setTransportBudgetLimit(event.target.value)}
                  />
                </label>
                <button type="submit" data-tip={t("extensions.marketOverview.placeOrderTip")}>
                  {t("extensions.marketOverview.placeOrder")}
                </button>
              </form>
            </section>
          </>
        )}

        <div id="marketOverviewBottom" className="footer">
          <button
            type="button"
            id="marketOverviewRefresh"
            data-tip={t("extensions.marketOverview.refreshTip")}
            className="icon-cw"
            onClick={refreshMarketOverview}
          />
          <button
            type="button"
            id="marketOverviewOpenDeals"
            data-tip={t("extensions.marketOverview.dealsTip")}
            className="icon-list-bullet"
            onClick={openActiveMarketDeals}
          />
          <button
            type="button"
            id="marketOverviewTradeOpportunities"
            data-tip={t("extensions.marketOverview.opportunitiesTip")}
            className="icon-exchange"
            onClick={openTradeOpportunities}
          />
          <button
            type="button"
            id="marketOverviewExport"
            data-tip={t("extensions.marketOverview.exportTip")}
            className="icon-download"
            onClick={downloadStockCsv}
          />
        </div>
      </div>
    </Dialog>
  );
};
