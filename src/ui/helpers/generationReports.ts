import i18n from "@/i18n";
import { translateSimulationText } from "@/i18n/simulationText";
import { takeGenerationReports } from "@/simulation/viewPort";
import { openAlert } from "@/ui/dialogs/dialogService";

/** Shows the reports collected during a generation in one alert, after the map is drawn. */
export function showGenerationReports(): void {
  const reports = takeGenerationReports().map(entry => ({
    title: translateSimulationText(entry.title),
    message: translateSimulationText(entry.message)
  }));
  if (!reports.length) return;
  const titles = [...new Set(reports.map(entry => entry.title))];
  const title = titles.length === 1 ? titles[0] : i18n.t("messages.generationReports.notices");
  const message = reports
    .map(entry => (titles.length === 1 ? entry.message : `<b>${entry.title}</b><br />${entry.message}`))
    .join("<hr />");
  openAlert(message, { title });
}
