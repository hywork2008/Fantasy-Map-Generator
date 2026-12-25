import { useTranslation } from "react-i18next";
import { formatTitleEndReason } from "@/extensions/characters/backstoryDetails";
import type { Character } from "@/extensions/characters/characterTypes";
import { getCharacterRoleLabel, getCharacterTitleLabel } from "@/extensions/characters/utils/characterLabels";
import { warDetailsDialogStore } from "@/store/warDetailsDialogState";
import type { CharacterSheet } from "./characterSheet";
import { findWarDetailsForService, formatWarService } from "./warService";

/** Campaigns served in, each with a link to the war when it is still on record. */
export function WarRecordRow({ character }: { character: Character }) {
  const { t } = useTranslation();
  if (!character.militaryRecord?.services.length) return null;
  return (
    <tr>
      <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.warRecord")}</th>
      <td>
        {t("characters.warRecordWars", { count: character.militaryRecord.wars })}
        <ul style={{ margin: "4px 0 0", paddingLeft: "1.2em" }}>
          {character.militaryRecord.services.map(service => {
            const warDetails = findWarDetailsForService(service);
            return (
              <li
                key={`${service.year}-${service.campaignName}-${service.opponentStateId}`}
                style={{ marginBottom: "4px", display: "flex", alignItems: "center", gap: "6px" }}
              >
                <span>{formatWarService(character, service, t)}</span>
                {warDetails && (
                  <button
                    type="button"
                    onClick={() => warDetailsDialogStore.getState().open(warDetails)}
                    title={t("characters.viewWarDetails")}
                    style={{
                      background: "var(--color-bg-secondary, rgba(0, 0, 0, 0.15))",
                      border: "1px solid var(--color-border, rgba(255, 255, 255, 0.2))",
                      borderRadius: "4px",
                      cursor: "pointer",
                      fontSize: "0.85em",
                      padding: "1px 6px",
                      color: "var(--color-text, inherit)",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "3px"
                    }}
                  >
                    ⚔️{" "}
                    <span style={{ fontSize: "0.85em" }}>
                      {t("common.details") || t("extensions.characterDetailsDialog.details")}
                    </span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </td>
    </tr>
  );
}

/** Titles held, roles and former titles. */
export function OfficeRows({ sheet }: { sheet: CharacterSheet }) {
  const { t } = useTranslation();
  const { character, getTitleEntityName, getRoleEntityName } = sheet;
  return (
    <>
      {character.titles.length > 0 ? (
        <tr>
          <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.titles")}</th>
          <td>
            <ul style={{ margin: 0, listStyleType: "none", padding: 0 }}>
              {character.titles.map(titleHolding => (
                <li key={`${titleHolding.entityType}-${titleHolding.entityId}-${titleHolding.title}`}>
                  {t("characters.titleOf", {
                    title: getCharacterTitleLabel(titleHolding.title),
                    entity: getTitleEntityName(titleHolding)
                  })}{" "}
                  {titleHolding.landed ? t("characters.landed") : ""}{" "}
                  {titleHolding.startYear ? t("characters.since", { year: titleHolding.startYear }) : ""}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      ) : null}
      {character.roles?.length ? (
        <tr>
          <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.roles")}</th>
          <td>
            <ul style={{ margin: 0, listStyleType: "none", padding: 0 }}>
              {character.roles.map(role => (
                <li key={`${role.source}-${role.kind}-${role.entityType}-${role.entityId}`}>
                  {getCharacterRoleLabel(role)}: {getRoleEntityName(role)}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      ) : null}
      {character.pastTitles.length > 0 ? (
        <tr>
          <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.pastTitles")}</th>
          <td>
            <ul style={{ margin: 0, listStyleType: "none", padding: 0 }}>
              {character.pastTitles.map((titleHolding, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Past titles can be identical
                <li key={`past-${index}`}>
                  {t("characters.titleOf", {
                    title: getCharacterTitleLabel(titleHolding.title),
                    entity: getTitleEntityName(titleHolding)
                  })}{" "}
                  ({titleHolding.startYear ?? "?"} - {titleHolding.endYear ?? "?"})
                  {titleHolding.reason ? (
                    <span style={{ fontStyle: "italic" }}>
                      {" "}
                      - {formatTitleEndReason(titleHolding.reason, t, titleHolding.reasonKey)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      ) : null}
    </>
  );
}
