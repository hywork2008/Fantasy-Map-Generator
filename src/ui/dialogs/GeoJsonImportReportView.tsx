import type React from "react";
import { useTranslation } from "react-i18next";
import type { MapTime } from "@/controllers/geoJsonImport";
import type { GeoJsonDocument, GeoJsonImportReport, GeoJsonIssue, GeoJsonIssueCode } from "@/types/geoJsonImport";

interface ReportProps {
  document: GeoJsonDocument;
  /** Null when nothing in the files has a place on the map. */
  report: GeoJsonImportReport | null;
  time: MapTime;
  targetYear?: number;
  hasChronicle: boolean;
}

const groupIssues = (issues: readonly GeoJsonIssue[]) => {
  const groups = new Map<GeoJsonIssueCode, GeoJsonIssue[]>();
  for (const issue of issues) groups.set(issue.code, [...(groups.get(issue.code) ?? []), issue]);
  return [...groups];
};

/** A count that opens into the names behind it. */
const NameList: React.FC<{ summary: string; names: readonly string[] }> = ({ summary, names }) =>
  names.length ? (
    <li>
      <details>
        <summary>{summary}</summary>
        <div style={{ maxHeight: "10em", overflowY: "auto" }}>{names.join(", ")}</div>
      </details>
    </li>
  ) : (
    <li>{summary}</li>
  );

/** What the files hold, what would be placed, and what to know before importing. */
export const GeoJsonImportReportView: React.FC<ReportProps> = ({
  document,
  report,
  time,
  targetYear,
  hasChronicle
}) => {
  const { t } = useTranslation();
  const text = (key: string, values: Record<string, unknown> = {}) => t(`dialogs.geoJsonImport.report.${key}`, values);
  const { year, historicalPeriod, filtered, issues } = document;
  const bordersYear = targetYear ?? year;
  const yearAfter = year ?? time.year;

  const warnings: string[] = [];
  if (!report?.states.placed) warnings.push(text(hasChronicle ? "onlyChronicle" : "noStates"));
  if (report?.otherRegion) warnings.push(text("otherRegion", { region: document.targetRegionId }));
  if (report?.climateMoved) warnings.push(text("climateMoved"));
  if (bordersYear !== undefined && bordersYear !== yearAfter)
    warnings.push(text("otherYear", { borders: bordersYear, map: yearAfter }));
  if (year !== undefined && year !== time.year) warnings.push(text("yearChanges", { from: time.year, to: year }));
  if (historicalPeriod && historicalPeriod !== time.period) warnings.push(text("otherPeriod"));
  if (time.advanced) warnings.push(text("advanced"));

  return (
    <div data-testid="geoJsonImportReport">
      {warnings.length > 0 && (
        <ul role="alert">
          {warnings.map(warning => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      <ul>
        {report && (
          <>
            <li>{text("states", { count: report.states.placed, outside: report.states.outside })}</li>
            {report.states.leftOut.length > 0 && (
              <NameList
                summary={text("statesLeftOut", { count: report.states.leftOut.length })}
                names={report.states.leftOut.map(({ name, issue }) => `${name} (${text(`areaIssues.${issue}`)})`)}
              />
            )}
            {document.provinces.length > 0 && (
              <NameList
                summary={text("provinces", {
                  count: report.provinces.placed,
                  outside: report.provinces.outside,
                  leftOut: report.provinces.leftOut.length
                })}
                names={report.provinces.leftOut}
              />
            )}
            <li>{text("towns", { count: report.towns.placed, outside: report.towns.outside })}</li>
            {report.towns.moved.length > 0 && (
              <NameList
                summary={text("townsMoved", { count: report.towns.moved.length })}
                names={report.towns.moved.map(({ name, km }) => `${name} (${text("km", { km: Math.round(km) })})`)}
              />
            )}
            {report.towns.issues.length > 0 && (
              <NameList
                summary={text("townIssuesFound", { count: report.towns.issues.length })}
                names={report.towns.issues.map(({ name, issue }) => `${name} (${text(`townIssues.${issue}`)})`)}
              />
            )}
            {document.markers.length > 0 && (
              <li>{text("markers", { count: report.markers.placed, outside: report.markers.outside })}</li>
            )}
            <li>{text("relations", { count: document.relations.length })}</li>
            <li>{text("land", { land: report.land, uncovered: report.uncovered, unclaimed: report.unclaimed })}</li>
          </>
        )}
        {filtered.year + filtered.type + filtered.composite > 0 && <li>{text("filtered", { ...filtered })}</li>}
        {groupIssues(issues).map(([code, found]) => (
          <NameList
            key={code}
            summary={text("issue", { issue: text(`issues.${code}`), count: found.length })}
            names={found.map(({ file, feature, detail }) =>
              [file, feature === undefined ? "" : `#${feature + 1}`, detail ?? ""].filter(Boolean).join(" ")
            )}
          />
        ))}
        {hasChronicle && Boolean(report?.states.placed) && <li>{text("chronicleNext")}</li>}
        {document.attribution && <li>{text("attribution", { source: document.attribution })}</li>}
      </ul>
      {Boolean(report?.states.placed) && <p>{text("consequences")}</p>}
    </div>
  );
};
