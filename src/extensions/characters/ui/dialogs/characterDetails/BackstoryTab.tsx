import { useTranslation } from "react-i18next";
import { formatCharacterTaste } from "@/extensions/characters/backstoryDetails";
import { formatFlavorHook } from "@/extensions/characters/utils/flavorHookLabels";
import type { CharacterSheet } from "./characterSheet";

/** Origin, bonds, commitment and tastes. */
export function BackstoryTab({
  sheet,
  onOpenCharacter
}: {
  sheet: CharacterSheet;
  onOpenCharacter: (id: number) => void;
}) {
  const { t } = useTranslation();
  const { character, formatBurgPlace, backstory, profileRows, dynasty } = sheet;
  if (!backstory) return null;
  return (
    <>
      <h3>{t("characters.backstory")}</h3>
      <table className="fmg-table fmg-property-table character-details__table">
        <tbody>
          <tr>
            <th style={{ width: "120px", padding: "4px 0" }}>{t("characters.socialStratum")}</th>
            <td>{t(`characters.socialStratumNames.${backstory.origin.socialStratum}`)}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.estateStatus")}</th>
            <td>{t(`characters.estateStatusNames.${backstory.origin.estateStatus}`)}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.birthPlace")}</th>
            <td>{formatBurgPlace(backstory.origin.birthBurgId)}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.homePlace")}</th>
            <td>{formatBurgPlace(backstory.origin.homeBurgId)}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.raisedIn")}</th>
            <td>{t(`characters.raisedInNames.${backstory.origin.raisedIn}`)}</td>
          </tr>
          {(backstory.origin.lineageName || dynasty) && (
            <tr>
              <th style={{ padding: "4px 0" }}>{t("characters.lineage")}</th>
              <td>
                {backstory.origin.lineageName ?? dynasty?.name}
                {dynasty?.motto ? <span style={{ fontStyle: "italic" }}> — {dynasty.motto}</span> : null}
              </td>
            </tr>
          )}
          {backstory.hooks && backstory.hooks.length > 0 && (
            <tr>
              <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.flavorHooks")}</th>
              <td>
                <ul style={{ margin: 0, paddingLeft: "1.1em" }}>
                  {backstory.hooks.map((hook, index) => {
                    const text = formatFlavorHook(hook, t, character);
                    return <li key={typeof hook === "string" ? hook : `${hook.id}-${index}`}>{text}</li>;
                  })}
                </ul>
              </td>
            </tr>
          )}
          <BondsRow sheet={sheet} onOpenCharacter={onOpenCharacter} />
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.commitmentPrimary")}</th>
            <td>
              {t(`characters.commitmentKindNames.${backstory.commitment.primary.kind}`)}
              {backstory.commitment.secondary
                ? ` / ${t(`characters.commitmentKindNames.${backstory.commitment.secondary.kind}`)}`
                : ""}
            </td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.commitmentIntensity")}</th>
            <td>{backstory.commitment.intensity}</td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0" }}>{t("characters.conflictPolicy")}</th>
            <td>{t(`characters.conflictPolicyNames.${backstory.commitment.conflictPolicy}`)}</td>
          </tr>
          {profileRows.map(row => (
            <tr key={row.key}>
              <th style={{ padding: "4px 0", verticalAlign: "top" }}>{row.label}</th>
              <td>{row.value}</td>
            </tr>
          ))}
          <tr>
            <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.likes")}</th>
            <td>
              {backstory.tastes
                .filter(taste => taste.polarity === "like")
                .slice()
                .sort((a, b) => b.intensity - a.intensity)
                .map(taste => {
                  return formatCharacterTaste(taste, t);
                })
                .join(", ") || t("characters.notAvailable")}
            </td>
          </tr>
          <tr>
            <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.dislikes")}</th>
            <td>
              {backstory.tastes
                .filter(taste => taste.polarity === "dislike")
                .slice()
                .sort((a, b) => b.intensity - a.intensity)
                .map(taste => {
                  return formatCharacterTaste(taste, t);
                })
                .join(", ") || t("characters.notAvailable")}
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

/** Ties to people, houses and organizations. */
function BondsRow({ sheet, onOpenCharacter }: { sheet: CharacterSheet; onOpenCharacter: (id: number) => void }) {
  const { t } = useTranslation();
  const { characters, backstory } = sheet;
  if (!backstory?.bonds?.length) return null;
  return (
    <tr>
      <th style={{ padding: "4px 0", verticalAlign: "top" }}>{t("characters.bonds")}</th>
      <td>
        <ul style={{ margin: 0, listStyleType: "none", padding: 0 }}>
          {backstory.bonds.map(bond => {
            const targetChar =
              bond.targetType === "character" ? characters.find(c => c.i === bond.targetId) : undefined;
            const kindLabel = t(`characters.bondKindNames.${bond.kind}`, {
              defaultValue: bond.kind
            });
            return (
              <li key={`${bond.kind}-${bond.targetType}-${bond.targetId}`}>
                {kindLabel}
                {": "}
                {targetChar ? (
                  <button
                    type="button"
                    onClick={() => onOpenCharacter(targetChar.i)}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      color: "inherit",
                      font: "inherit",
                      fontWeight: "bold",
                      textDecoration: "underline",
                      cursor: "pointer"
                    }}
                  >
                    {targetChar.name}
                  </button>
                ) : (
                  `${bond.targetType} ${bond.targetId}`
                )}
                {" ("}
                {bond.strength}
                {")"}
              </li>
            );
          })}
        </ul>
      </td>
    </tr>
  );
}
