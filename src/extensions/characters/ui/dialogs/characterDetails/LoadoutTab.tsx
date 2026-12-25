import { useTranslation } from "react-i18next";
import { getWorldContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { isGoodEligibleForSlot, LOADOUT_SLOT_IDS } from "@/extensions/characters/loadoutEquip";
import { getEconomyInventoryRows, readGoodsById } from "./economyReadings";
import { QUALITY_OPTIONS, slotLabelKey, sourceLabelKey } from "./loadoutSlots";
import type { LoadoutCommands } from "./useLoadoutCommands";

/** What the character wears and carries, slot by slot. */
export function LoadoutTab({ character, commands }: { character: Character; commands: LoadoutCommands }) {
  const { t } = useTranslation();
  // Read on every draw: Economy fills its goods, and a loaded map replaces them, inside the same pack object.
  const goodById = readGoodsById(getWorldContext().pack);
  const inventoryRows = getEconomyInventoryRows(character);
  return (
    <div>
      <p style={{ fontSize: "0.9em", marginTop: 0 }}>{t("characters.loadoutHint")}</p>
      {commands.error ? (
        <p style={{ color: "#ff6b6b", fontSize: "0.9em" }} role="alert">
          {commands.error}
        </p>
      ) : null}
      <table className="fmg-table character-details__table">
        <thead>
          <tr>
            <th>{t("characters.loadoutSlot")}</th>
            <th>{t("characters.good")}</th>
            <th data-tip={t("characters.loadoutQualityTip")}>{t("characters.loadoutQuality")}</th>
            <th>{t("characters.loadoutSource")}</th>
            <th>{t("characters.loadoutActions")}</th>
          </tr>
        </thead>
        <tbody>
          {LOADOUT_SLOT_IDS.map(slot => {
            const item = character.loadout?.[slot];
            const good = item ? goodById.get(item.goodId) : undefined;
            const goodName = good
              ? t(`economy.goods.names.${good.name}`, { defaultValue: good.name })
              : item
                ? t("characters.goodId", { id: item.goodId })
                : t("characters.loadoutEmpty");
            const eligibleRows = inventoryRows.filter(row => isGoodEligibleForSlot(slot, row.goodName));
            return (
              <tr key={slot}>
                <td>{t(`characters.${slotLabelKey(slot)}`)}</td>
                <td>
                  {item && good ? (
                    <>
                      <svg aria-hidden="true" width="1.3em" height="1.3em" className="goodIcon">
                        <use href={`#${good.icon}`} x="10%" y="10%" width="80%" height="80%" />
                      </svg>{" "}
                      {goodName}
                      {item.styleKey ? (
                        <span style={{ fontSize: "0.85em", marginLeft: 6 }}>
                          ({t(`characters.styleKeys.${item.styleKey}`, { defaultValue: item.styleKey })})
                        </span>
                      ) : null}
                    </>
                  ) : (
                    goodName
                  )}
                </td>
                <td>
                  {item ? (
                    <select
                      aria-label={t("characters.loadoutQuality")}
                      value={item.quality}
                      disabled={!!character.dead}
                      onChange={event => commands.setQuality(slot, Number(event.target.value))}
                    >
                      {QUALITY_OPTIONS.map(q => (
                        <option key={q} value={q}>
                          {t("characters.loadoutQualityValue", { quality: q })}
                        </option>
                      ))}
                    </select>
                  ) : (
                    t("characters.notAvailable")
                  )}
                </td>
                <td>{item ? t(`characters.${sourceLabelKey(item.source)}`) : t("characters.notAvailable")}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {item ? (
                    <button
                      type="button"
                      className="button"
                      disabled={!!character.dead}
                      onClick={() => commands.unequip(slot)}
                      data-tip={
                        item.source === "equipped"
                          ? t("characters.unequipReturnTip")
                          : t("characters.unequipDiscardTip")
                      }
                    >
                      {t("characters.unequip")}
                    </button>
                  ) : null}{" "}
                  {eligibleRows.length > 0 && !character.dead ? (
                    <select
                      aria-label={t("characters.equipFromInventory")}
                      defaultValue=""
                      onChange={event => {
                        const goodId = Number(event.target.value);
                        const row = eligibleRows.find(r => r.goodId === goodId);
                        event.target.value = "";
                        if (Number.isFinite(goodId) && goodId > 0) {
                          commands.equip(slot, goodId, { goodName: row?.goodName });
                        }
                      }}
                    >
                      <option value="" disabled>
                        {t("characters.equipFromInventory")}
                      </option>
                      {eligibleRows.map(row => (
                        <option key={row.goodId} value={row.goodId}>
                          {t(`economy.goods.names.${row.goodName}`, { defaultValue: row.goodName })} ×{row.units}
                        </option>
                      ))}
                    </select>
                  ) : !item ? (
                    <span style={{ fontSize: "0.85em" }}>{t("characters.noEligibleInventory")}</span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
