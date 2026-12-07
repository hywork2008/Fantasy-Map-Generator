import { type FC, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { getBurgMarketSnapshot } from "@/extensions/economy/controllers/characterMarket";
import { formatRetailQuantity } from "@/extensions/economy/generators/goodsTradeLots";
import { useBurgEditorState } from "@/extensions/hostUi";
import { formatPrice } from "@/extensions/hostUtils";
import { GoodIcon } from "./GoodIcon";

/** Read-only retail stock available in the burg currently open in Edit Burg. */
export const BurgEditorGoodsTab: FC = () => {
  const { t } = useTranslation();
  const burgId = useBurgEditorState(state => state.burgData?.id);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const refresh = () => setRefreshToken(token => token + 1);
    document.addEventListener("fmg:time-advance-completed", refresh);
    return () => document.removeEventListener("fmg:time-advance-completed", refresh);
  }, []);

  // Market and inventory records mutate in place; refreshToken deliberately re-reads them after time advances.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken forces a fresh read of mutable market records
  const snapshot = useMemo(() => (burgId === undefined ? null : getBurgMarketSnapshot(burgId)), [burgId, refreshToken]);
  const stockedRows = useMemo(() => snapshot?.rows.filter(row => row.availableStock > 0) ?? [], [snapshot]);

  if (!snapshot) {
    return (
      <div id="burgGoodsTab" role="status">
        {t("extensions.burgEditorGoodsTab.thisBurgDoesNot")}
      </div>
    );
  }

  if (!stockedRows.length) {
    return (
      <div id="burgGoodsTab" role="status">
        {t("extensions.burgEditorGoodsTab.noGoodsCurrentlyAvailable")}
      </div>
    );
  }

  return (
    <div id="burgGoodsTab">
      <p data-tip={t("extensions.burgEditorGoodsTab.theseQuantitiesImmediatelyAvailable")}>
        {snapshot.marketName} {t("extensions.burgEditorGoodsTab.marketInventory")}
      </p>
      <div className="table" style={{ overflow: "auto" }}>
        <table id="burgGoodsTable" className="fmg-table">
          <thead>
            <tr>
              <th scope="col">{t("extensions.burgEditorGoodsTab.good")}</th>
              <th scope="col">{t("extensions.burgEditorGoodsTab.merchant")}</th>
              <th scope="col">{t("extensions.burgEditorGoodsTab.availableLocally")}</th>
              <th scope="col">{t("extensions.burgEditorGoodsTab.ask")}</th>
              <th scope="col">{t("extensions.burgEditorGoodsTab.bid")}</th>
            </tr>
          </thead>
          <tbody>
            {stockedRows.map(row => {
              const goodName = t(`economy.goods.names.${row.goodName}`, { defaultValue: row.goodName });
              return (
                <tr key={row.goodId}>
                  <td title={row.unit}>
                    <GoodIcon icon={row.goodIcon} size="1.3em" /> {goodName}
                  </td>
                  <td>{row.merchantName}</td>
                  <td>{formatRetailQuantity(row.availableStock, row.retailLotSize)}</td>
                  <td>{formatPrice(row.buyPrice)}</td>
                  <td>{formatPrice(row.sellPrice)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
