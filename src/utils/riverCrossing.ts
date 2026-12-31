import { type BridgeTransport, resolveBridgeCrossingLimit } from "./bridgeCrossingPolicy";
import type { NavigationVessel, RiverBridgeTechnology, RiverCrossingPlan } from "./riverCrossing.types";

/** River boats strike the mast at a bridge, so a time without movable spans still bridges its navigable rivers
 * (docs/plan/river-city-crossings-and-navigation.md, "Struck masts"). */
export const RIVER_CARGO_VESSEL: NavigationVessel = {
  draftMeters: 0.8,
  beamMeters: 4,
  airDraftMeters: 4,
  loweredAirDraftMeters: 2
};
export const SEA_SAILING_VESSEL: NavigationVessel = { draftMeters: 3.5, beamMeters: 10, airDraftMeters: 25 };

export function riverBridgeTechnology(
  period?: string,
  overrides?: Partial<RiverBridgeTechnology>
): RiverBridgeTechnology {
  const modern = ["industrialChemistryEra", "petroleumEra", "rocketryEra"].includes(period ?? "");
  const steam = period === "steamEra";
  const earlyModern = ["ageOfExploration", "maritimeEra", "preIndustrialEra"].includes(period ?? "");
  // Roman semicircular stone arches spanned about 30 m (Alcántara); no drawbridges.
  const ancient = ["classicalAntiquity", "lateAntiquity"].includes(period ?? "");
  const medieval = ["highMedieval", "lateMedieval"].includes(period ?? "");
  const defaults: RiverBridgeTechnology = {
    maxSupportedSpanMeters: modern ? 500 : steam ? 150 : earlyModern ? 60 : medieval || ancient ? 30 : 20,
    maxPierDepthMeters: modern ? 30 : steam ? 15 : earlyModern ? 8 : 5,
    fixedClearanceMeters: modern ? 30 : steam ? 15 : earlyModern ? 6 : 4,
    movableOpeningMeters: modern ? 80 : steam ? 40 : earlyModern ? 12 : medieval ? 6 : 0
  };
  for (const key of Object.keys(defaults) as (keyof RiverBridgeTechnology)[]) {
    const value = overrides?.[key];
    if (value !== undefined && Number.isFinite(value) && value >= 0) defaults[key] = value;
  }
  return defaults;
}
/** Whether the period's bridges can let a vessel through at all, over or by an opening span. */
export function periodBridgesPass(vessel: NavigationVessel, tech: RiverBridgeTechnology): boolean {
  const beam = vessel.beamMeters + 2;
  return (
    tech.movableOpeningMeters >= beam ||
    (tech.fixedClearanceMeters >= vessel.airDraftMeters + 1 && tech.maxSupportedSpanMeters >= beam)
  );
}
export function vesselFitsRiver(depth: number | null | undefined, vessel: NavigationVessel): boolean {
  // Legacy rivers without a depth survey retain their old reachability.
  return depth === null || depth === undefined || !Number.isFinite(depth) || depth >= vessel.draftMeters + 0.3;
}
/** Whether a vessel passes a crossing built by `planRiverCrossing`; a ferry leaves the channel open. */
export function vesselPassesCrossing(plan: RiverCrossingPlan, vessel: NavigationVessel): boolean {
  if (plan.kind !== "fixedBridge" && plan.kind !== "movableBridge") return true;
  const airDraft = (plan.mastStruck && vessel.loweredAirDraftMeters) || vessel.airDraftMeters;
  return plan.clearanceMeters >= airDraft + 1 && plan.openingMeters >= vessel.beamMeters + 2;
}
export function planRiverCrossing(input: {
  widthMeters: number;
  depthMeters?: number | null;
  period?: string;
  transport?: BridgeTransport;
  technology?: Partial<RiverBridgeTechnology>;
  vessel?: NavigationVessel;
}): RiverCrossingPlan {
  const tech = riverBridgeTechnology(input.period, input.technology ?? input.transport?.riverBridgeTechnology);
  const depth =
    input.depthMeters != null && Number.isFinite(input.depthMeters) && input.depthMeters >= 0
      ? input.depthMeters
      : null;
  const width = Math.max(0, input.widthMeters);
  const navigation = Boolean(input.vessel && vesselFitsRiver(depth, input.vessel));
  const base = {
    widthMeters: width,
    depthMeters: depth,
    navigationRequired: navigation,
    clearanceMeters: tech.fixedClearanceMeters,
    openingMeters: tech.maxSupportedSpanMeters
  };
  const fallback = (reason: RiverCrossingPlan["reason"]): RiverCrossingPlan => ({
    ...base,
    kind: depth !== null && depth < 1.1 ? "none" : "ferry",
    reason
  });
  if (width > resolveBridgeCrossingLimit(input.period, input.transport)) return fallback("tooWide");
  if (navigation && width > tech.maxSupportedSpanMeters && depth === null) return fallback("unknownDepth");
  if (width > tech.maxSupportedSpanMeters && depth !== null && depth > tech.maxPierDepthMeters)
    return fallback("deepFoundations");
  const opens = Boolean(input.vessel && tech.movableOpeningMeters >= input.vessel.beamMeters + 2),
    // Where no span opens, the bridge need only clear a boat that strikes its mast.
    struck = opens ? undefined : input.vessel?.loweredAirDraftMeters,
    clears = (airDraft: number) =>
      tech.fixedClearanceMeters >= airDraft + 1 && tech.maxSupportedSpanMeters >= input.vessel!.beamMeters + 2,
    standing = !navigation || clears(input.vessel!.airDraftMeters);
  if (standing || (struck !== undefined && width >= input.vessel!.beamMeters + 2 && clears(struck))) {
    return {
      ...base,
      kind: "fixedBridge",
      openingMeters: Math.min(width, tech.maxSupportedSpanMeters),
      reason: "fixedClearance",
      ...(standing ? {} : { mastStruck: true as const })
    };
  }
  if (opens && width >= input.vessel!.beamMeters + 2) {
    return {
      ...base,
      kind: "movableBridge",
      clearanceMeters: input.vessel!.airDraftMeters + 1,
      openingMeters: Math.min(width, tech.movableOpeningMeters),
      reason: "movableClearance"
    };
  }
  return fallback("navigationClearance");
}

export type {
  NavigationVessel,
  RiverBridgeTechnology,
  RiverCrossingPlan,
  RiverRouteCrossing
} from "./riverCrossing.types";
