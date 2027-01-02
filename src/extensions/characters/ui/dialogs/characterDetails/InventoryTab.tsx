import { useTranslation } from "react-i18next";
import type { Character } from "@/extensions/characters/characterTypes";
import { formatPrice } from "@/extensions/hostUtils";
import { ArtCollectionSection } from "./ArtCollectionSection";
import { getEconomyInventoryRows } from "./economyReadings";
import { findSlotForGoodName, slotLabelKey } from "./loadoutSlots";
import type { LoadoutCommands } from "./useLoadoutCommands";

/** Goods the character owns, with what was paid for them. */
export function InventoryTab({ character, commands }: { character: Character; commands: LoadoutCommands }) {
  const { t } = useTranslation();
  const inventoryRows = getEconomyInventoryRows(character);
  return (
    <div>
      {commands.error ? (
        <p style={{ color: "#ff6b6b", fontSize: "0.9em" }} role="alert">
          {commands.error}
        </p>
      ) : null}
      {inventoryRows.length ? (
        <table className="fmg-table character-details__table">
          <thead>
            <tr>
              <th>{t("characters.good")}</th>
              <th>{t("characters.quantity")}</th>
              <th data-tip={t("characters.purchasePriceTip")}>{t("characters.purchasePrice")}</th>
              <th>{t("characters.inventoryValue")}</th>
              <th>{t("characters.loadoutActions")}</th>
            </tr>
          </thead>
          <tbody>
            {inventoryRows.map(row => {
              const goodName = t(`economy.goods.names.${row.goodName}`, { defaultValue: row.goodName });
              const equipSlot = findSlotForGoodName(row.goodName);
              return (
                <tr key={row.goodId}>
                  <td title={row.unit}>
                    <svg aria-hidden="true" width="1.3em" height="1.3em" className="goodIcon">
                      <use href={`#${row.goodIcon}`} x="10%" y="10%" width="80%" height="80%" />
                    </svg>{" "}
                    {goodName}
                  </td>
                  <td>{row.units}</td>
                  <td>
                    {row.averageUnitCost === null ? t("characters.notAvailable") : formatPrice(row.averageUnitCost)}
                  </td>
                  <td>
                    {row.averageUnitCost === null
                      ? t("characters.notAvailable")
                      : formatPrice(row.units * row.averageUnitCost)}
                  </td>
                  <td>
                    {equipSlot && !character.dead ? (
                      <button
                        type="button"
                        className="button"
                        onClick={() => commands.equip(equipSlot, row.goodId, { goodName: row.goodName })}
                        data-tip={t("characters.equipTip", {
                          slot: t(`characters.${slotLabelKey(equipSlot)}`)
                        })}
                      >
                        {t("characters.equip")}
                      </button>
                    ) : (
                      t("characters.notAvailable")
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p>{t("characters.noInventory")}</p>
      )}
      <ArtCollectionSection character={character} />
    </div>
  );
}
