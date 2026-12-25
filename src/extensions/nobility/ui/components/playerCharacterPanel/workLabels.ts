/** The texts of the panel about work, hunts, escorts and research. */

import type { TFunction } from "i18next";
import type { WorkStatus } from "./workStatus";

export function describeWork(status: WorkStatus | null, t: TFunction): string {
  if (status?.escortContract) {
    const c = status.escortContract;
    const days = Math.ceil(c.missionDaysRemaining);
    return t("extensions.playerCharacterPanel.status.escort", { label: c.label, days });
  }
  if (status?.escortPendingApp) {
    return t("extensions.playerCharacterPanel.status.applyingEscort", {
      days: Math.ceil(status.escortPendingApp.daysRemaining)
    });
  }
  if (status?.cullContract) {
    const c = status.cullContract;
    const days = Math.ceil(c.missionDaysRemaining);
    return t("extensions.playerCharacterPanel.status.hunt", { label: c.target.label, days });
  }
  if (status?.cullPendingApp) {
    return t("extensions.playerCharacterPanel.status.applyingHunt", {
      days: Math.ceil(status.cullPendingApp.daysRemaining)
    });
  }
  if (status?.onInjuryCooldown) {
    return t("extensions.playerCharacterPanel.status.recovering", { days: status.cooldownDaysLeft });
  }
  if (status?.researchSeat) {
    const role =
      status.researchSeat.role === "workshopResearcher"
        ? t("extensions.playerCharacterPanel.status.roles.workshopResearcher")
        : status.researchSeat.role === "mineLaborer"
          ? t("extensions.playerCharacterPanel.status.roles.mineLaborer")
          : status.researchSeat.role;
    return t("extensions.playerCharacterPanel.status.seatAtBurg", { role, burg: status.researchSeat.burgId });
  }
  if (status?.researchPendingApp) {
    const role =
      status.researchPendingApp.role === "workshopResearcher"
        ? t("extensions.playerCharacterPanel.status.openings.workshop")
        : status.researchPendingApp.role === "mineLaborer"
          ? t("extensions.playerCharacterPanel.status.openings.mineLabor")
          : status.researchPendingApp.role;
    return t("extensions.playerCharacterPanel.status.applyingRole", {
      role,
      days: Math.ceil(status.researchPendingApp.daysRemaining)
    });
  }
  if (status?.seat) {
    return t("extensions.playerCharacterPanel.status.seatAtBurg", {
      role: status.seat.role,
      burg: status.seat.burgId
    });
  }
  if (status?.pendingApp) {
    return t("extensions.playerCharacterPanel.status.applyingConstruction", {
      role: status.pendingApp.role,
      days: Math.ceil(status.pendingApp.daysRemaining)
    });
  }
  const parts: string[] = [];
  if (status?.posting && status.posting.openSeats > 0) {
    parts.push(t("extensions.playerCharacterPanel.status.openings.construction", { count: status.posting.openSeats }));
  }
  if (status?.openCullPosts?.length) {
    parts.push(t("extensions.playerCharacterPanel.status.openings.hunt", { count: status.openCullPosts.length }));
  }
  if (status?.openEscortPosts?.length) {
    parts.push(t("extensions.playerCharacterPanel.status.openings.escort", { count: status.openEscortPosts.length }));
  }
  if (status?.hasWorkshop) parts.push(t("extensions.playerCharacterPanel.status.openings.workshop"));
  if (status?.hasMine) parts.push(t("extensions.playerCharacterPanel.status.openings.mineLabor"));
  if (parts.length) return t("extensions.playerCharacterPanel.status.jobsHere", { jobs: parts.join(" · ") });
  return t("extensions.playerCharacterPanel.status.noJobs");
}

export function describeWorkTip(status: WorkStatus | null, workLabel: string, t: TFunction): string {
  if (status?.escortContract) {
    const c = status.escortContract;
    return t("extensions.playerCharacterPanel.status.onEscort", { label: c.label, fee: c.fee });
  }
  if (status?.cullContract) {
    const c = status.cullContract;
    const pestNote =
      c.target.kind === "pest" || c.target.kind === "biomePredator"
        ? ` ${t("extensions.playerCharacterPanel.pestHuntTip")}`
        : "";
    return t("extensions.playerCharacterPanel.status.onMission", {
      label: c.target.label,
      bounty: c.bounty,
      note: pestNote
    });
  }
  if (status?.openEscortPosts?.length) {
    const labels = status.openEscortPosts
      .slice(0, 3)
      .map(p =>
        t("extensions.playerCharacterPanel.status.escortPost", {
          label: p.label,
          fee: p.fee,
          marketRate: p.marketRate
        })
      )
      .join("; ");
    return labels;
  }
  if (status?.openCullPosts?.length) {
    const labels = status.openCullPosts
      .slice(0, 3)
      .map(p => {
        const kind =
          p.target.kind === "pest" || p.target.kind === "biomePredator"
            ? t("extensions.playerCharacterPanel.status.huntKinds.pest")
            : p.macroCellId != null
              ? t("extensions.playerCharacterPanel.status.huntKinds.royalHunt")
              : t("extensions.playerCharacterPanel.status.huntKinds.cull");
        return t("extensions.playerCharacterPanel.status.huntPost", {
          label: p.target.label,
          kind,
          bounty: p.bounty
        });
      })
      .join("; ");
    const hasPest = status.openCullPosts.some(p => p.target.kind === "pest" || p.target.kind === "biomePredator");
    return `${labels}${hasPest ? ` — ${t("extensions.playerCharacterPanel.pestHuntTip")}` : ""}`;
  }
  return workLabel;
}

export function describeResearch(status: WorkStatus | null, t: TFunction): string {
  if (status?.instructMission) {
    return t(
      status.instructMission.kind === "teach"
        ? "extensions.playerCharacterPanel.status.teaching"
        : "extensions.playerCharacterPanel.status.copyingNotes",
      {
        days: Math.ceil(status.instructMission.daysRemaining)
      }
    );
  }
  if (status?.researchSeat) {
    const role =
      status.researchSeat.role === "workshopResearcher"
        ? t("extensions.playerCharacterPanel.status.roles.workshopResearcher")
        : status.researchSeat.role === "mineLaborer"
          ? t("extensions.playerCharacterPanel.status.roles.mineLaborer")
          : status.researchSeat.role === "trialMachinist"
            ? t("extensions.playerCharacterPanel.status.roles.trialMachinist")
            : status.researchSeat.role;
    return t("extensions.playerCharacterPanel.status.seatAtBurg", { role, burg: status.researchSeat.burgId });
  }
  if (status?.researchPendingApp) {
    const role =
      status.researchPendingApp.role === "workshopResearcher"
        ? t("extensions.playerCharacterPanel.status.openings.workshop")
        : status.researchPendingApp.role === "mineLaborer"
          ? t("extensions.playerCharacterPanel.status.openings.mineLabor")
          : status.researchPendingApp.role === "trialMachinist"
            ? t("extensions.playerCharacterPanel.status.openings.trial")
            : status.researchPendingApp.role;
    return t("extensions.playerCharacterPanel.status.applyingRole", {
      role,
      days: Math.ceil(status.researchPendingApp.daysRemaining)
    });
  }
  if (status?.hasWorkshop || status?.hasMine || status?.hasTrial) {
    const parts: string[] = [];
    if (status.hasWorkshop) parts.push(t("extensions.playerCharacterPanel.status.openings.workshop"));
    if (status.hasMine) parts.push(t("extensions.playerCharacterPanel.status.openings.mineLabor"));
    if (status.hasTrial) parts.push(t("extensions.playerCharacterPanel.status.openings.trial"));
    return t("extensions.playerCharacterPanel.status.available", { jobs: parts.join(" · ") });
  }
  return t("extensions.playerCharacterPanel.status.noResearch");
}
