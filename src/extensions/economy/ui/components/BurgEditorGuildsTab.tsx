import type { FC } from "react";
import { useTranslation } from "react-i18next";
import { listGuildsForBurg } from "@/extensions/economy/controllers/burgGuilds";
import { getEconomyCalibrationState } from "@/extensions/economy/store/economyCalibrationState";
import { useBurgEditorState } from "@/extensions/hostUi";
import { getCraftDomainLabel } from "@/i18n/craftDomainNames";

/** Read-only guild presence ledger for the Burg currently open in Edit Burg. */
export const BurgEditorGuildsTab: FC = () => {
  const { t } = useTranslation();
  const burgId = useBurgEditorState(state => state.burgData?.id);
  const applyCalibration = getEconomyCalibrationState().applyCalibration;
  const rows = burgId === undefined ? [] : listGuildsForBurg(burgId);
  const workersTip = applyCalibration
    ? "Live practitioner headcount driving this domain's technique (coverage = workers / a real-people saturation threshold, 12 people at the default population rate). Metallurgy includes smelter workers, capped at the site's share of that threshold."
    : "Live practitioner headcount driving this domain's technique (coverage = workers / 6). Metallurgy includes smelter workers.";

  if (!rows.length) {
    return (
      <div id="burgGuildsTab" role="status">
        {t("extensions.burgEditorGuildsTab.noGuildsCraftPractitioners")}
      </div>
    );
  }

  return (
    <div id="burgGuildsTab">
      <p data-tip={t("extensions.burgEditorGuildsTab.formalGuildHallsOrganizational")}>
        {t("extensions.burgEditorGuildsTab.guildPresence")}
      </p>
      <div className="table" style={{ overflow: "auto" }}>
        <table id="burgGuildsTable" className="fmg-table">
          <thead>
            <tr>
              <th scope="col">{t("extensions.burgEditorGuildsTab.domain")}</th>
              <th scope="col">{t("extensions.burgEditorGuildsTab.status")}</th>
              <th scope="col" data-tip={workersTip}>
                {t("extensions.burgEditorGuildsTab.workers")}
              </th>
              <th scope="col">{t("extensions.burgEditorGuildsTab.stock")}</th>
              <th scope="col">{t("extensions.burgEditorGuildsTab.bonus")}</th>
              <th scope="col">{t("extensions.burgEditorGuildsTab.treasury")}</th>
              <th scope="col">{t("extensions.burgEditorGuildsTab.master")}</th>
              <th scope="col">{t("extensions.burgEditorGuildsTab.mastery")}</th>
              <th scope="col">{t("extensions.burgEditorGuildsTab.founded")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.domain}>
                <td>{getCraftDomainLabel(row.domain)}</td>
                <td>
                  {row.status === "chapter"
                    ? t("extensions.burgEditorGuildsTab.chapter")
                    : t("extensions.burgEditorGuildsTab.informal")}
                </td>
                <td className="numeric">{formatWorkers(row.workers)}</td>
                <td>{row.stock.toFixed(3)}</td>
                <td>{row.bonus.toFixed(3)}</td>
                <td>{row.treasury.toFixed(2)}</td>
                <td>{row.masterName ?? "—"}</td>
                <td
                  data-tip={
                    row.masterTechniques.length || row.masterReconstructionLeads.length
                      ? [
                          row.masterTechniques.length
                            ? `Personal techniques: ${row.masterTechniques.join(", ")}`
                            : null,
                          row.masterReconstructionLeads.length
                            ? `Reconstruction leads: ${row.masterReconstructionLeads.map(lead => `${lead.technique} (${Math.round(lead.progress * 100)}%)`).join(", ")}`
                            : null
                        ]
                          .filter((value): value is string => value !== null)
                          .join(". ")
                      : t("extensions.burgEditorGuildsTab.practicalMasteryAptitudePersonal")
                  }
                >
                  {row.masterProficiency === null ? "—" : `${row.masterProficiency.toFixed(1)} · ${row.masterAptitude}`}
                </td>
                <td>{row.foundedYear ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

function formatWorkers(workers: number): string {
  if (workers <= 0) return "0";
  return Number.isInteger(workers) ? String(workers) : workers.toFixed(1);
}
