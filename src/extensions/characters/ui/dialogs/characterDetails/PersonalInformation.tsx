import { useTranslation } from "react-i18next";
import { ARCANE_CALAMITY_MIN, arcaneRangeMeters, lifetimeCalamityBudget } from "@/extensions/characters/arcane";
import { formatCharacterAge } from "@/extensions/characters/characterAge";
import { getViewApi } from "@/extensions/characters/charactersContext";
import { getCharacterEpithetSuffix } from "@/extensions/characters/utils/characterLabels";
import { formatPrice } from "@/extensions/hostUtils";
import type { CharacterSheet } from "./characterSheet";

/** The table above the tabs. */
export function PersonalInformation({ sheet }: { sheet: CharacterSheet }) {
  const { t } = useTranslation();
  const {
    character,
    burgs,
    cultureName,
    raceName,
    showSupernatural,
    supernaturalRace,
    supernatural,
    arcaneScore,
    bandId,
    raceAppearanceText,
    locationStr
  } = sheet;
  return (
    <>
      <h3>{t("characters.personalInformation")}</h3>
      <table className="fmg-table fmg-property-table character-details__table">
        <tbody>
          <tr>
            <th style={{ width: "120px", padding: "4px 0" }}>{t("characters.name")}</th>
            <td>
              {character.name}
              {getCharacterEpithetSuffix(character)}
            </td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.age")}</th>
            <td>{formatCharacterAge(character)}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.gender")}</th>
            <td>{t(`characters.${character.gender}`)}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.culture")}</th>
            <td>{cultureName}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.race")}</th>
            <td>{raceName}</td>
          </tr>
          {raceAppearanceText ? (
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.raceAppearance")}</th>
              <td>{raceAppearanceText}</td>
            </tr>
          ) : null}
          {showSupernatural ? (
            <>
              <tr>
                <th style={{ padding: "4px 0" }} data-tip={t("characters.arcaneTip")}>
                  {t("characters.arcane")}
                </th>
                <td>
                  {arcaneScore}
                  <span style={{ fontSize: "0.85em", marginLeft: 6 }}>
                    ({t(`characters.arcaneBand.${bandId}`)}
                    {arcaneScore > 0
                      ? ` · ${t("characters.arcaneRange", { meters: arcaneRangeMeters(arcaneScore) })}`
                      : ""}
                    )
                  </span>
                  {character.arcaneReadyYear !== undefined ? (
                    <div style={{ fontSize: "0.85em", marginTop: 2 }}>
                      {t("characters.arcaneReadyYear", { year: Math.ceil(character.arcaneReadyYear) })}
                    </div>
                  ) : null}
                  {arcaneScore >= ARCANE_CALAMITY_MIN ? (
                    <div style={{ fontSize: "0.85em", marginTop: 2 }}>
                      {t("characters.arcaneWorkings", {
                        spent: character.arcaneWorkingsSpent ?? 0,
                        budget: lifetimeCalamityBudget(supernaturalRace?.lifespan)
                      })}
                    </div>
                  ) : null}
                </td>
              </tr>
              <tr>
                <th style={{ padding: "4px 0" }} data-tip={t("characters.durabilityTip")}>
                  {t("characters.durability")}
                </th>
                <td>{supernatural.durability.toFixed(2)}</td>
              </tr>
            </>
          ) : null}
          <tr>
            <th style={{ padding: "4px 0" }} data-tip={t("characters.wealthTip")}>
              {t("characters.wealth")}
            </th>
            <td>{formatPrice(character.wealth ?? 0)}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.location")}</th>
            <td style={{ display: "flex", alignItems: "center" }}>
              {character.location !== undefined && burgs[character.location] && (
                <span
                  data-tip={t("characters.zoomToLocation")}
                  className="icon-dot-circled pointer"
                  style={{ marginRight: "6px" }}
                  onClick={() => {
                    const b = burgs[character.location!];
                    getViewApi().zoomTo(b.x, b.y, 20, 2000);
                  }}
                />
              )}
              {locationStr}
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}
