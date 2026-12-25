import type { worldContext } from "@/context/worldContext";
import type { TechnologySignals } from "../../technologyTypes";

/** Signals of every live state by its id; each reader fills in its own part. */
export type SignalMap = Map<number, TechnologySignals>;

/** The burgs of the pack as the signal readers use them. */
export interface SignalPack {
  burgs?: Array<
    | {
        i?: number;
        removed?: boolean;
        state?: number;
        market?: number;
        population?: number;
        sanitation?: number;
      }
    | 0
    | null
  >;
}

/** The signals that are numbers, not flags. */
export type NumericSignalKey = {
  [K in keyof TechnologySignals]: TechnologySignals[K] extends number ? K : never;
}[keyof TechnologySignals];

export type Pack = typeof worldContext.pack;
