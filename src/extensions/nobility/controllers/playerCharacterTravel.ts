import { pointer } from "d3";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import type { TradeRouteSegment } from "@/extensions/economy/generators/marketTypes";
import { TradeAnimation } from "@/extensions/economy/generators/trade-animation";
import { calculateRouteDurationDays } from "@/extensions/economy/generators/tradeRouteDuration";
import { clearMainTip, tip } from "@/extensions/hostServices";
import { openConfirm } from "@/extensions/hostUi";
import { findCell } from "@/extensions/hostUtils";
import { getViewApi, getWorldContext } from "@/extensions/nobility/nobilityContext";
import { applyCharacterArrival, clearPendingPlayerTravel } from "@/extensions/nobility/playerTravel";
import i18n from "@/i18n";

export { applyCharacterArrival, tickPlayerTravel } from "@/extensions/nobility/playerTravel";

export interface TravelEstimate {
  sourceBurgId: number;
  destinationBurgId: number;
  /** Whole simulation days (ceiled caravan-route duration). */
  durationDays: number;
  destinationName: string;
}

/**
 * Route estimation runs on Economy's caravan pathfinder, and Economy is an optional dependency
 * (see this extension's `registerExtension` call). Its module context throws outright once
 * `cleanup()` has cleared it, so every reach into `TradeAnimation` has to be gated on this —
 * the same guard `applyConquestDisruption()` uses on the conquest path.
 * docs/plan/economy-coupling-audit.md T4.
 */
export function isTravelRoutingAvailable(): boolean {
  return isEconomyContextReady();
}

/** True when the map is in pure SVG mode (move selection uses SVG viewbox clicks). */
export function isSvgRenderMode(): boolean {
  try {
    return getViewApi().viewContext.renderMode === "svg";
  } catch {
    return false;
  }
}

/**
 * Estimate travel between two burgs using the economy trade-route pathfinder and
 * caravan duration model (land/sea speeds + port transfer penalties).
 */
export function estimateTravelBetweenBurgs(sourceBurgId: number, destinationBurgId: number): TravelEstimate | null {
  if (sourceBurgId === destinationBurgId) {
    const { pack } = getWorldContext();
    const burg = pack.burgs?.[destinationBurgId];
    return {
      sourceBurgId,
      destinationBurgId,
      durationDays: 0,
      destinationName: burg?.name || `Burg ${destinationBurgId}`
    };
  }

  const world = getWorldContext();
  const source = world.pack.burgs?.[sourceBurgId];
  const target = world.pack.burgs?.[destinationBurgId];
  if (!source || source.removed || !target || target.removed) return null;
  if (source.cell === undefined || target.cell === undefined) return null;

  if (source.cell === target.cell) {
    return {
      sourceBurgId,
      destinationBurgId,
      durationDays: 0,
      destinationName: target.name || `Burg ${destinationBurgId}`
    };
  }

  if (!world.pack.cells?.routes) return null;

  // Everything above answers from host data alone, so a same-burg / same-cell move still works
  // with Economy off. Only the pathfinder below needs it.
  if (!isTravelRoutingAvailable()) return null;

  const routePath = TradeAnimation.findRoutePath(source.cell, target.cell);
  if (!routePath || routePath.segments.length === 0) return null;

  const routeSegments: TradeRouteSegment[] = routePath.segments.map(segment => ({
    type: segment.type,
    points: segment.points.map(point => [point[0], point[1], point[2]] as [number, number, number])
  }));

  const durationDays = calculateRouteDurationDays(routeSegments, world.distanceScale);
  if (!Number.isFinite(durationDays) || durationDays < 0) return null;

  return {
    sourceBurgId,
    destinationBurgId,
    durationDays: Math.max(0, durationDays),
    destinationName: target.name || `Burg ${destinationBurgId}`
  };
}

export function enterPlayerMoveMode(): void {
  if (!isSvgRenderMode()) {
    tip(i18n.t("messages.playerCharacterTravel.characterMovementOnlyAvailable"), false, "error");
    return;
  }

  const store = usePlayerCharacterState.getState();
  if (store.pendingTravel) {
    tip(i18n.t("messages.playerCharacterTravel.characterAlreadyTravelling"), false, "error");
    return;
  }

  const characterId = store.playerCharacterId;
  if (characterId === null) {
    tip(i18n.t("messages.playerCharacterTravel.noPlayerCharacterSelected"), false, "error");
    return;
  }

  const { pack } = getWorldContext();
  const character = pack.characters?.find(c => c.i === characterId);
  if (!character || character.dead) {
    tip(i18n.t("messages.playerCharacterTravel.playerCharacterAvailableTravel"), false, "error");
    return;
  }
  if (character.location === undefined) {
    tip(i18n.t("messages.playerCharacterTravel.playerCharacterHasNo"), false, "error");
    return;
  }

  const view = getViewApi().viewContext;
  view.viewbox.style("cursor", "crosshair").on("click", onDestinationMapClick);
  store.setMoveMode(true);
  tip(i18n.t("messages.playerCharacterTravel.clickBurgMapSet"), true);
}

export function exitPlayerMoveMode(): void {
  const store = usePlayerCharacterState.getState();
  if (!store.isMoveMode) return;

  try {
    const view = getViewApi().viewContext;
    view.viewbox.on("click", null);
    getViewApi().restoreDefaultEvents();
  } catch {
    // Context may already be torn down during cleanup.
  }
  clearMainTip();
  store.setMoveMode(false);
}

export function togglePlayerMoveMode(): void {
  if (usePlayerCharacterState.getState().isMoveMode) {
    exitPlayerMoveMode();
    tip(i18n.t("messages.playerCharacterTravel.travelCancelled"), false, "success");
    return;
  }
  enterPlayerMoveMode();
}

function onDestinationMapClick(this: SVGGElement, event: MouseEvent): void {
  const [x, y] = pointer(event, this);
  const cellId = findCell(x, y);
  if (cellId === undefined) return;

  const { pack } = getWorldContext();
  const destinationBurgId = pack.cells?.burg?.[cellId] ?? 0;
  if (!destinationBurgId) {
    tip(i18n.t("messages.playerCharacterTravel.clickBurgChooseDestination"), false, "error");
    return;
  }

  // Leave selection mode before the confirm dialog so map clicks resume normal behaviour.
  exitPlayerMoveMode();
  requestTravelToBurg(destinationBurgId);
}

/**
 * Offer travel from the current player character's location to `destinationBurgId`.
 * Used by map Move mode and Edit Burg's travel footer button. Works in any render mode.
 */
export function requestTravelToBurg(destinationBurgId: number): void {
  if (!Number.isFinite(destinationBurgId) || destinationBurgId <= 0) {
    tip(i18n.t("messages.playerCharacterTravel.invalidDestinationBurg"), false, "error");
    return;
  }

  const store = usePlayerCharacterState.getState();
  if (store.pendingTravel) {
    tip(i18n.t("messages.playerCharacterTravel.characterAlreadyTravelling"), false, "error");
    return;
  }

  const characterId = store.playerCharacterId;
  if (characterId === null) {
    tip(i18n.t("messages.playerCharacterTravel.noPlayerCharacterSelected"), false, "error");
    return;
  }

  const { pack } = getWorldContext();
  const character = pack.characters?.find(c => c.i === characterId);
  if (!character || character.dead) {
    tip(i18n.t("messages.playerCharacterTravel.playerCharacterAvailableTravel"), false, "error");
    return;
  }
  if (character.location === undefined) {
    tip(i18n.t("messages.playerCharacterTravel.playerCharacterHasNo"), false, "error");
    return;
  }

  const destination = pack.burgs?.[destinationBurgId];
  if (!destination || destination.removed) {
    tip(i18n.t("messages.playerCharacterTravel.burgAvailable"), false, "error");
    return;
  }

  const estimate = estimateTravelBetweenBurgs(character.location, destinationBurgId);
  if (!estimate) {
    // Distinguish "no route exists" from "the extension that computes routes is off" — the
    // second is a setting the user can change, and reporting it as a missing road is misleading.
    if (!isTravelRoutingAvailable()) {
      tip(i18n.t("messages.playerCharacterTravel.travelNeedsEconomyExtension"), false, "error");
      return;
    }
    tip(i18n.t("messages.playerCharacterTravel.noTradeRouteConnects"), false, "error");
    return;
  }

  if (estimate.durationDays === 0) {
    if (character.location === destinationBurgId) {
      tip(i18n.t("messages.playerCharacterTravel.alreadyLocation"), false, "warn");
      return;
    }
    // Same cell, different burg id (rare) — treat as instantaneous relocation.
    applyCharacterArrival(characterId, destinationBurgId);
    tip(
      i18n.t("messages.playerCharacterTravel.arrivedAt", { destinationName: estimate.destinationName }),
      false,
      "success"
    );
    return;
  }

  openConfirm(
    i18n.t("messages.playerCharacterTravel.travelTakeMove", {
      count: estimate.durationDays,
      destinationName: estimate.destinationName
    }),
    {
      title: i18n.t("messages.playerCharacterTravel.travel"),
      confirm: i18n.t("messages.playerCharacterTravel.move"),
      cancel: i18n.t("common.cancel"),
      onConfirm: () => beginPlayerTravel(characterId, destinationBurgId, estimate.durationDays)
    }
  );
}

/**
 * Register a pending journey and advance the simulation by the travel duration.
 * Location updates once the remaining days have been fully consumed.
 */
export function beginPlayerTravel(characterId: number, destinationBurgId: number, durationDays: number): void {
  if (durationDays <= 0) {
    applyCharacterArrival(characterId, destinationBurgId);
    return;
  }

  const store = usePlayerCharacterState.getState();
  if (store.pendingTravel) {
    tip(i18n.t("messages.playerCharacterTravel.characterAlreadyTravelling"), false, "error");
    return;
  }

  store.setPendingTravel({
    characterId,
    destinationBurgId,
    remainingDays: durationDays
  });

  // Same path as Tools → Advance Day: progress UI + day-batch stepping.
  document.dispatchEvent(
    new CustomEvent("react-tool-action", {
      detail: { action: "advanceTimeButton", years: 0, months: 0, days: durationDays }
    })
  );
}

export function clearPlayerTravel(): void {
  exitPlayerMoveMode();
  clearPendingPlayerTravel();
}
