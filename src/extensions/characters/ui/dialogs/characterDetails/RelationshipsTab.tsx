import { useTranslation } from "react-i18next";
import { getFavorBand, getSolidarityBand } from "@/extensions/characters/backstoryProfile";
import { formatCharacterAge } from "@/extensions/characters/characterAge";
import type { Character } from "@/extensions/characters/characterTypes";
import type { CharacterSheet } from "./characterSheet";
import { getCountryStateId, getOfficeLabel } from "./characterStanding";
import type { RelationEntry } from "./socialTies";

/** People the character feels close to, and people the character is drawn to. */
export function RelationshipsTab({
  sheet,
  onOpenCharacter
}: {
  sheet: CharacterSheet;
  onOpenCharacter: (id: number) => void;
}) {
  const { character, solidarityEntries, favorEntries } = sheet;
  return (
    <>
      <RelationTable
        kind="solidarity"
        character={character}
        entries={solidarityEntries}
        onOpenCharacter={onOpenCharacter}
      />
      <RelationTable kind="favor" character={character} entries={favorEntries} onOpenCharacter={onOpenCharacter} />
    </>
  );
}

function RelationTable({
  kind,
  character,
  entries,
  onOpenCharacter
}: {
  kind: "solidarity" | "favor";
  character: Character;
  entries: readonly RelationEntry[];
  onOpenCharacter: (id: number) => void;
}) {
  const { t } = useTranslation();
  const isSolidarity = kind === "solidarity";
  return (
    <>
      <h3>{t(isSolidarity ? "characters.characterSolidarity" : "characters.characterFavor")}</h3>
      <p style={{ marginTop: 0, fontSize: "0.9em" }}>{t(`characters.${kind}Hint`)}</p>
      {entries.length > 0 ? (
        <div style={{ overflow: "auto", maxHeight: "280px", marginBottom: "10px" }}>
          <table className="fmg-table character-details__table character-details__relation-table">
            <thead>
              <tr>
                <th>{t("characters.name")}</th>
                <th style={{ textAlign: "right" }}>{t("characters.score")}</th>
                <th>{t("characters.relation")}</th>
                <th>{t("characters.titleOrRole")}</th>
                <th style={{ textAlign: "right" }}>{t("characters.age")}</th>
                <th>{t("characters.gender")}</th>
                <th>{t("characters.socialStratum")}</th>
                <th>{t("characters.sameCountry")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(({ other, score }) => {
                const band = isSolidarity ? getSolidarityBand(score) : getFavorBand(score);
                const office = getOfficeLabel(other);
                const sameCountry = getCountryStateId(character) === getCountryStateId(other);
                const stratum = other.backstory?.origin.socialStratum;
                return (
                  <tr key={other.i}>
                    <td>
                      <button
                        type="button"
                        className="pointer"
                        data-tip={t("characters.openCharacterDetails")}
                        onClick={() => onOpenCharacter(other.i)}
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          margin: 0,
                          color: "inherit",
                          font: "inherit",
                          fontWeight: "bold",
                          textDecoration: "underline",
                          cursor: "pointer"
                        }}
                      >
                        {other.name}
                      </button>
                    </td>
                    <td style={{ textAlign: "right" }}>{score}</td>
                    <td>{t(`characters.${kind}Band.${band}`)}</td>
                    <td>{office || t("characters.notAvailable")}</td>
                    <td style={{ textAlign: "right" }}>{formatCharacterAge(other)}</td>
                    <td>{t(`characters.${other.gender}`)}</td>
                    <td>{stratum ? t(`characters.socialStratumNames.${stratum}`) : t("characters.notAvailable")}</td>
                    <td>{sameCountry ? t("characters.yes") : t("characters.no")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{t(isSolidarity ? "characters.noSolidarity" : "characters.noFavor")}</p>
      )}
    </>
  );
}
