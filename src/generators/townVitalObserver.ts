/**
 * Observation only (docs/plan/living-shortfall-penalties.md §6): each town's deaths by the mechanism that caused
 * them. The saved tallies (populationLossTracker.ts) count by state and put the deaths of cold and of bad water
 * together under "disease"; this keeps them apart without changing the save format.
 *
 * Reasons: `age` and `childhood` are the natural rates; `crowding` is the loss above the town's carrying capacity;
 * `hunger` is the loss of long hunger (`Burg.bodyReserve` below 0); `cold` from `Burg.coldExposure`; `water` from
 * `Burg.waterSecurity`. `childhoodWeak`, `coldWeak` and `waterWeak` are the further deaths among people weakened by
 * hunger (`Burg.bodyReserve`), left out of the reasons above. `refugeeSickness` is what famine refugees brought
 * (`Burg.refugeeCrowding`), the weak included. `birth` counts the children born and `birthForgone` those not born for want of food.
 */
export type TownVitalReason =
  | "age"
  | "childhood"
  | "crowding"
  | "hunger"
  | "cold"
  | "water"
  | "childhoodWeak"
  | "coldWeak"
  | "waterWeak"
  | "refugeeSickness"
  | "birth"
  | "birthForgone";

/** `people` is a headcount: population points times populationRate and urbanization. */
export type TownVitalObserver = (burgId: number, reason: TownVitalReason, people: number) => void;

export let townVitalObserver: TownVitalObserver | null = null;

/** Attaches the observer, or detaches it with null. It must not change the world. */
export function setTownVitalObserver(observer: TownVitalObserver | null): void {
  townVitalObserver = observer;
}
