import { useTranslation } from "react-i18next";
import { getWorldContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { formatPrice } from "@/extensions/hostUtils";
import {
  describeArtOwner,
  getArtPieceRows,
  getWorksOwnedBy,
  getWorksPaintedBy,
  type NamedArtworkRow
} from "./artReadings";

/** The art and jewels a person keeps, the works by named painters among them, and what they painted themselves. */
export function ArtCollectionSection({ character }: { character: Character }) {
  const { t } = useTranslation();
  const pieces = getArtPieceRows(character.i, getWorldContext().pack);
  const owned = getWorksOwnedBy(character.i);
  const painted = getWorksPaintedBy(character.i);
  return (
    <>
      {pieces.length ? (
        <>
          <h4 data-tip={t("characters.artCollectionTip")}>{t("characters.artCollection")}</h4>
          <table className="fmg-table character-details__table">
            <thead>
              <tr>
                <th>{t("characters.good")}</th>
                <th>{t("characters.artPieces")}</th>
                <th>{t("characters.artPaid")}</th>
              </tr>
            </thead>
            <tbody>
              {pieces.map(row => {
                const name = row.good?.name ?? `Good ${row.goodId}`;
                return (
                  <tr key={row.goodId}>
                    <td>{t(`economy.goods.names.${name}`, { defaultValue: name })}</td>
                    <td>{row.units.toFixed(2)}</td>
                    <td>{formatPrice(row.paid)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      ) : null}
      <WorksTable title={t("characters.artWorksOwned")} works={owned} showPainter />
      <WorksTable title={t("characters.artWorksPainted")} works={painted} />
    </>
  );
}

function WorksTable({
  title,
  works,
  showPainter
}: {
  title: string;
  works: readonly NamedArtworkRow[];
  showPainter?: boolean;
}) {
  const { t } = useTranslation();
  if (!works.length) return null;
  const ownerText = (owner: { key: string; year: number }) => {
    const { key, name } = describeArtOwner(owner.key, getWorldContext().pack);
    return `${t(`characters.${key}`, { name })} (${owner.year})`;
  };
  return (
    <>
      <h4>{title}</h4>
      <table className="fmg-table character-details__table">
        <thead>
          <tr>
            <th>{t("characters.artWork")}</th>
            {showPainter ? <th>{t("characters.artPainter")}</th> : null}
            <th>{t("characters.artYear")}</th>
            <th>{t("characters.artOwners")}</th>
          </tr>
        </thead>
        <tbody>
          {works.map(work => (
            <tr key={work.id}>
              <td>{t(`characters.artSubjects.${work.subject}`)}</td>
              {showPainter ? <td>{work.painterName}</td> : null}
              <td>{work.year}</td>
              <td>{work.owners.map(ownerText).join(" → ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
