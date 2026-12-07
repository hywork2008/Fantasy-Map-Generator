import type { TFunction } from "i18next";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FRONTIER_STAGE, simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import {
  getFrontierCandidateBlockerSummaries,
  getFrontierCandidateSummaries,
  getFrontierProjectSlots
} from "@/generators/frontierExpansion";
import { getThreatCullProjectSummaries } from "@/generators/wildernessEcology";
import i18n from "@/i18n";
import { isFrontierExpansionPattern } from "@/utils/initialSettlementPattern";

const STAGE_KEYS: Record<number, string> = {
  [FRONTIER_STAGE.wilderness]: "wilderness",
  [FRONTIER_STAGE.outpost]: "outpost",
  [FRONTIER_STAGE.settlement]: "settlement",
  [FRONTIER_STAGE.incorporated]: "incorporated"
};

const P = "components.frontierStatusPanel";

/** Fixed English reasons the frontier simulation saves or reports, by catalog key. */
const REASON_KEYS: Record<string, string> = {
  "The sponsoring state no longer exists": "stateGone",
  "The state lacks its protected frontier reserve": "noReserve",
  "Local food capacity is too low for the settlement": "lowFood",
  "Local danger exceeds the fort and patrol cover": "danger",
  "All viable sites are in active frontier sectors": "sectorsActive",
  "Existing overseas beachheads still have land to settle": "beachheads",
  "No connected viable frontier site": "noSite",
  "At war": "atWar"
};
/** `formatDisaster()`'s English, by disaster id. */
const DISASTER_IDS: Record<string, string> = {
  Drought: "drought",
  Flood: "flood",
  Epidemic: "epidemic",
  "Bandit raids": "bandits"
};

/**
 * A reason in the display language when it is one the simulation writes (saved worlds keep the English,
 * plan §4 3); any other text is shown as written.
 */
function translateReason(reason: string, t: TFunction): string {
  const fixed = REASON_KEYS[reason];
  if (fixed) return t(`${P}.reasons.${fixed}`);
  const recovery = /^(.+) recovery cannot be funded$/.exec(reason);
  if (recovery && DISASTER_IDS[recovery[1]])
    return t(`${P}.reasons.recoveryUnfunded`, { disaster: t(`${P}.disasters.${DISASTER_IDS[recovery[1]]}`) });
  const population = /^Population reserve (\S+) \/ (\S+) points$/.exec(reason);
  if (population) return t(`${P}.reasons.populationReserve`, { available: population[1], required: population[2] });
  const slots = /^All (\d+) frontier slots are active$/.exec(reason);
  if (slots) return t(`${P}.reasons.slotsActive`, { slots: slots[1] });
  const treasury = /^Treasury reserve (\S+) \/ (\S+)$/.exec(reason);
  if (treasury) return t(`${P}.reasons.treasuryReserve`, { budget: treasury[1], required: treasury[2] });
  return reason;
}

/** An id (outcome, policy, works) in the display language; an unknown id is shown as written. */
function idLabel(group: string, id: string, t: TFunction): string {
  const key = `${P}.${group}.${id}`;
  return i18n.exists(key) ? t(key) : id;
}

/** A compact operational ledger: candidates, works, failures and the next legal transition. */
export function FrontierStatusPanel() {
  const { t } = useTranslation();
  const [revision, setRevision] = useState(0);
  const world = worldContext;
  const simulation = simulationContext;

  useEffect(() => {
    const refresh = () => setRevision(current => current + 1);
    document.addEventListener("fmg:simulation-updated", refresh);
    return () => document.removeEventListener("fmg:simulation-updated", refresh);
  }, []);

  // Mid-generation (New Map) wipes pack fields before politics/states exist again.
  // Never index pack.states while the graph is incomplete.
  const states = world.pack?.states;
  const packReady = Array.isArray(states) && Boolean(world.pack?.cells);

  if (!packReady) return null;

  const candidates = getFrontierCandidateSummaries(world, simulation);
  const blockers = getFrontierCandidateBlockerSummaries(world, simulation);
  const projects = Object.values(simulation.frontier?.projects ?? {}).sort((a, b) => a.cellId - b.cellId);
  const cullProjects = getThreatCullProjectSummaries(world, simulation);
  const activeProjectCountByState = projects.reduce<Record<number, number>>((counts, project) => {
    counts[project.stateId] = (counts[project.stateId] ?? 0) + 1;
    return counts;
  }, {});
  const isFrontierMap = isFrontierExpansionPattern(world.options.initialSettlementPattern);

  if (!isFrontierMap && cullProjects.length === 0) return null;

  return (
    <section
      aria-label={t("components.frontierStatusPanel.title")}
      data-frontier-revision={revision}
      style={{ gridColumn: "1 / -1", display: "grid", gap: "6px" }}
    >
      <div data-tip={t("components.frontierStatusPanel.titleTip")}>{t("components.frontierStatusPanel.title")}</div>
      {cullProjects.length > 0 && (
        <div>
          <small>{t("components.frontierStatusPanel.activeHunts")}</small>
          {cullProjects.map(project => {
            const state = states[project.stateId];
            const monster =
              project.monsterId === null ? null : world.pack.monsters?.find(entry => entry.i === project.monsterId);
            return (
              <small key={`cull-${project.cellId}`} style={{ display: "block" }}>
                {t("components.frontierStatusPanel.stateCell", {
                  state: state?.name ?? t("components.frontierStatusPanel.stateFallback", { id: project.stateId }),
                  cell: project.cellId
                })}
                {monster
                  ? t("components.frontierStatusPanel.monster", {
                      type: monster.type,
                      rarity: monster.rarity,
                      power: monster.power
                    })
                  : t("components.frontierStatusPanel.residualDanger")}
                {" · "}
                {t("components.frontierStatusPanel.years", { count: project.progressYears })}
                {project.lastOutcome ? ` · ${idLabel("outcomes", project.lastOutcome, t)}` : ""}
              </small>
            );
          })}
        </div>
      )}
      {!isFrontierMap ? null : projects.length === 0 ? (
        <small>{t("components.frontierStatusPanel.noOutposts")}</small>
      ) : (
        projects.map(project => {
          const state = states[project.stateId];
          const governance = simulation.frontier?.governanceByState?.[project.stateId];
          const slots = getFrontierProjectSlots(project.stateId, world.pack.cells);
          const status = project.lastStatus;
          const nextStep =
            project.stage === FRONTIER_STAGE.outpost
              ? t("components.frontierStatusPanel.nextSettlement", { count: Math.max(0, 3 - project.supportYears) })
              : project.origin === "seaborne"
                ? t("components.frontierStatusPanel.nextOverseas")
                : t("components.frontierStatusPanel.nextIncorporation");
          return (
            <div key={project.cellId} style={{ padding: "5px", borderLeft: "3px solid #7c6948" }}>
              <strong>
                {state?.name ?? t("components.frontierStatusPanel.stateFallback", { id: project.stateId })}
              </strong>{" "}
              ·{" "}
              {t("components.frontierStatusPanel.projectLine", {
                cell: project.cellId,
                stage: t(
                  `components.frontierStatusPanel.${project.origin === "seaborne" ? "seaborneStages" : "stages"}.${STAGE_KEYS[project.stage]}`
                ),
                fronts: activeProjectCountByState[project.stateId] ?? 0,
                slots
              })}
              <br />
              <small>
                {t("components.frontierStatusPanel.policy", {
                  policy: idLabel("policies", governance?.policy ?? "balanced", t),
                  works:
                    (governance &&
                      Object.entries(governance.investments)
                        .filter(([, level]) => level > 0)
                        .map(([name, level]) => `${idLabel("investments", name, t)} ${level}`)
                        .join(", ")) ||
                    t("components.frontierStatusPanel.none")
                })}
                {governance?.reliefSpent
                  ? t("components.frontierStatusPanel.reliefSpent", { amount: governance.reliefSpent })
                  : ""}
              </small>
              <br />
              <small>{t("components.frontierStatusPanel.next", { step: nextStep })}</small>
              {status && (
                <small style={{ display: "block" }}>
                  {t("components.frontierStatusPanel.lastResult", { outcome: idLabel("outcomes", status.outcome, t) })}
                  {status.disaster
                    ? t("components.frontierStatusPanel.disaster", {
                        disaster: t(`${P}.disasters.${status.disaster}`),
                        cost: status.recoveryCost
                      })
                    : ""}
                  {status.failureReasons.length
                    ? `; ${status.failureReasons.map(reason => translateReason(reason, t)).join("; ")}`
                    : ""}
                </small>
              )}
            </div>
          );
        })
      )}
      {isFrontierMap && candidates.length > 0 && (
        <div>
          <small>{t("components.frontierStatusPanel.viableCandidates")}</small>
          {candidates.slice(0, 3).map(candidate => {
            const state = states[candidate.stateId];
            return (
              <small key={`${candidate.stateId}:${candidate.cellId}`} style={{ display: "block" }}>
                {t(
                  candidate.origin === "seaborne"
                    ? "components.frontierStatusPanel.candidateSeaborne"
                    : "components.frontierStatusPanel.candidate",
                  {
                    state: state?.name ?? t("components.frontierStatusPanel.stateFallback", { id: candidate.stateId }),
                    cell: candidate.cellId,
                    sources: candidate.sourceCellIds.join(", "),
                    people: (candidate.colonists * world.populationRate).toFixed(0),
                    sector: candidate.sector,
                    score: candidate.score.toFixed(0),
                    setup: candidate.setupCost,
                    reserve: candidate.requiredReserve
                  }
                )}
              </small>
            );
          })}
        </div>
      )}
      {isFrontierMap && blockers.length > 0 && (
        <div>
          <small>{t("components.frontierStatusPanel.blockedExpansion")}</small>
          {blockers.slice(0, 3).map(blocker => {
            const state = states[blocker.stateId];
            return (
              <small key={blocker.stateId} style={{ display: "block" }}>
                {state?.name ?? t("components.frontierStatusPanel.stateFallback", { id: blocker.stateId })}:{" "}
                {translateReason(blocker.reason, t)}
              </small>
            );
          })}
        </div>
      )}
    </section>
  );
}
