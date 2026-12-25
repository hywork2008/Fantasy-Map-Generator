import { useTranslation } from "react-i18next";
import { HEALTH_FULL } from "@/extensions/characters/characterHealth";
import type { AppearanceAxes } from "@/extensions/characters/characterTypes";
import type { CharacterSheet } from "./characterSheet";
import { reputationLabelI18nKey } from "./characterStanding";
import { OfficeRows, WarRecordRow } from "./ProfileOffices";

/** Condition, appearance, renown, war record, family and offices. */
export function ProfileTab({ sheet }: { sheet: CharacterSheet }) {
  const { t } = useTranslation();
  const {
    character,
    viewFromPlayer,
    appearanceToYouKindKey,
    militaryVis,
    armyStanding,
    foreignReputation,
    looks,
    demonTrueForm,
    demonTrueLooks,
    demonTrueHorns,
    demonViewFromPlayer,
    demonAppearanceToYouKindKey,
    demonIdentityReplacements,
    formatDemonIdentityReplacement,
    statusText,
    healthValue,
    sickStatusText
  } = sheet;
  return (
    <div>
      <table className="fmg-table fmg-property-table character-details__table">
        <tbody>
          {demonIdentityReplacements.length ? (
            <tr>
              <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.demonIdentityHistory")}</th>
              <td>
                <ol style={{ margin: 0, paddingLeft: "1.2em" }}>
                  {demonIdentityReplacements.map(replacement => (
                    <li key={`${replacement.year}-${replacement.victimId}-${replacement.previousCoverName}`}>
                      {formatDemonIdentityReplacement(replacement)}
                    </li>
                  ))}
                </ol>
              </td>
            </tr>
          ) : null}
          <tr>
            <th style={{ width: "120px", padding: "4px 0" }}>{t("characters.status")}</th>
            <td>
              {character.dead ? (
                <span style={{ color: "#ff6b6b", fontWeight: "bold" }}>{statusText}</span>
              ) : (
                <span style={{ color: "#51cf66", fontWeight: "bold" }}>{statusText}</span>
              )}
            </td>
          </tr>
          {!character.dead ? (
            <tr>
              <th style={{ padding: "4px 0" }} data-tip={t("characters.healthTip")}>
                {t("characters.health")}
              </th>
              <td>
                {healthValue}/{HEALTH_FULL}
                {sickStatusText ? (
                  <span style={{ color: "#ffa94d", fontSize: "0.85em", marginLeft: 6 }}>({sickStatusText})</span>
                ) : null}
              </td>
            </tr>
          ) : null}
          <tr>
            <th style={{ padding: "4px 0" }} data-tip={t("characters.appearanceTip")}>
              {t("characters.appearance")}
            </th>
            <td>
              {character.appearance ?? t("characters.notAvailable")}
              <span style={{ fontSize: "0.85em", marginLeft: 6 }}>({t("characters.appearanceSameRaceHint")})</span>
            </td>
          </tr>
          <AppearanceToYouRow view={viewFromPlayer} kindKey={appearanceToYouKindKey} />
          {looks ? (
            <tr>
              <th style={{ padding: "4px 0", verticalAlign: "top" }} data-tip={t("characters.looksTip")}>
                {t("characters.looks")}
              </th>
              <td style={{ fontSize: "0.9em", lineHeight: 1.45 }}>
                <LooksLines looks={looks} />
              </td>
            </tr>
          ) : null}
          {demonTrueForm ? (
            <>
              <tr>
                <th style={{ padding: "4px 0" }}>{t("characters.demonTrueAppearance")}</th>
                <td>{demonTrueForm.appearance}</td>
              </tr>
              <AppearanceToYouRow view={demonViewFromPlayer} kindKey={demonAppearanceToYouKindKey} />
              <tr>
                <th style={{ padding: "4px 0" }}>{t("characters.demonTrueHorns")}</th>
                <td>{demonTrueHorns}</td>
              </tr>
              {demonTrueLooks ? (
                <tr>
                  <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.demonTrueLooks")}</th>
                  <td style={{ fontSize: "0.9em", lineHeight: 1.45 }}>
                    <LooksLines looks={demonTrueLooks} />
                  </td>
                </tr>
              ) : null}
            </>
          ) : null}
          <tr>
            <th style={{ padding: "4px 0" }} data-tip={t("characters.prestigeTip")}>
              {t("characters.prestige")}
            </th>
            <td>{character.prestige ?? t("characters.notAvailable")}</td>
          </tr>
          {militaryVis >= 0.4 ? (
            <tr>
              <th style={{ padding: "4px 0" }} data-tip={t("characters.militaryStandingTip")}>
                {t("characters.militaryStanding")}
              </th>
              <td>{armyStanding}</td>
            </tr>
          ) : null}
          {foreignReputation && foreignReputation.label !== "home" ? (
            <tr>
              <th style={{ padding: "4px 0" }} data-tip={t("characters.reputationAmongYouTip")}>
                {t("characters.reputationAmongYou")}
              </th>
              <td>
                {t(reputationLabelI18nKey(foreignReputation.label))}
                <span style={{ fontSize: "0.85em", marginLeft: 6 }}>
                  {t("characters.reputationHonor", { honor: foreignReputation.honor })}
                  {foreignReputation.dread > 0
                    ? ` · ${t("characters.reputationDread", { dread: foreignReputation.dread })}`
                    : ""}
                </span>
              </td>
            </tr>
          ) : null}
          <WarRecordRow character={character} />
          {character.family ? (
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.family")}</th>
              <td>
                {t("characters.familySummary", {
                  maritalStatus: character.family.spouses > 0 ? t("characters.married") : t("characters.unmarried"),
                  spouses: character.family.spouses,
                  children: character.family.children,
                  grandchildren: character.family.grandchildren,
                  greatGrandchildren:
                    character.family.greatGrandchildren > 0
                      ? t("characters.greatGrandchildren", { count: character.family.greatGrandchildren })
                      : ""
                })}
              </td>
            </tr>
          ) : null}
          <OfficeRows sheet={sheet} />
        </tbody>
      </table>
    </div>
  );
}

/** What the player's own character sees in this one; nothing without a player character. */
function AppearanceToYouRow({
  view,
  kindKey
}: {
  view: CharacterSheet["viewFromPlayer"];
  kindKey: CharacterSheet["appearanceToYouKindKey"];
}) {
  const { t } = useTranslation();
  if (!view || !kindKey) return null;
  return (
    <tr>
      <th style={{ padding: "4px 0" }} data-tip={t("characters.appearanceToYouTip")}>
        {t("characters.appearanceToYou")}
      </th>
      <td>
        {view.score}
        <span style={{ fontSize: "0.85em", marginLeft: 6 }}>({t(`characters.${kindKey}`)})</span>
        <div style={{ fontSize: "0.85em", marginTop: 2, lineHeight: 1.35 }}>{view.reaction}</div>
      </td>
    </tr>
  );
}

function LooksLines({ looks }: { looks: AppearanceAxes }) {
  const { t } = useTranslation();
  return (
    <>
      {t("characters.looksStature")}: {looks.stature}
      <br />
      {t("characters.looksBuild")}: {looks.build}
      <br />
      {t("characters.looksSymmetry")}: {looks.symmetry}
      <br />
      {t("characters.looksRefinement")}: {looks.refinement}
      <br />
      {t("characters.looksVitality")}: {looks.vitality}
      <br />
      {t("characters.looksOrnament")}: {looks.ornament}
    </>
  );
}
