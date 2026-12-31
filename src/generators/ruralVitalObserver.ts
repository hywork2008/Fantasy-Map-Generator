/**
 * Observation only (docs/plan/great-famine-mortality.md): each countryside cell's deaths, births and moves by the
 * mechanism that caused them, the rural side of townVitalObserver.ts.
 *
 * Reasons: `age` and `childhood` are the natural rates; `crowding` is the loss above what the land can feed;
 * `hunger` and `childhoodWeak` are as in the towns; `birth`
 * counts the children born; `moved` the people above the land's capacity who went to a neighbouring cell. Leavers
 * counted elsewhere (famine flight, urban labour, new towns) are not reported here.
 */
export type RuralVitalReason = "age" | "childhood" | "crowding" | "hunger" | "childhoodWeak" | "birth" | "moved";

/** `people` is a headcount: population points times populationRate. */
export type RuralVitalObserver = (cellId: number, reason: RuralVitalReason, people: number) => void;

export let ruralVitalObserver: RuralVitalObserver | null = null;

/** Attaches the observer, or detaches it with null. It must not change the world. */
export function setRuralVitalObserver(observer: RuralVitalObserver | null): void {
  ruralVitalObserver = observer;
}
