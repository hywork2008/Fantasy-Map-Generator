import type { Campaign, ChronicleEvent } from "./models";

/** What happened, in an imported chronicle. Decides the `action` text, which the map arrows and the border heat read. */
export const CHRONICLE_EVENT_KINDS = [
  "war_start",
  "battle",
  "siege",
  "campaign",
  "truce",
  "treaty",
  "political"
] as const;
export type ChronicleEventKind = (typeof CHRONICLE_EVENT_KINDS)[number];

/** One text for every language, or a text per language code. */
export type ChronicleText = string | Readonly<Record<string, string>>;

/** A state or town the events name by key: matched by name, else by its place on a real-terrain map. */
export interface ChroniclePlace {
  readonly name: ChronicleText;
  readonly lon?: number;
  readonly lat?: number;
}

export interface ChronicleScenarioEvent {
  readonly key: string;
  readonly year: number;
  readonly month?: number;
  readonly day?: number;
  readonly kind: ChronicleEventKind;
  readonly fromKey: string;
  readonly toKey: string;
  readonly toBurgKey?: string;
  readonly text: ChronicleText;
}

export interface ChronicleScenarioWar {
  readonly key: string;
  readonly name: ChronicleText;
  readonly startYear: number;
  readonly endYear?: number;
  readonly attackerKey: string;
  readonly defenderKey: string;
  readonly events: readonly ChronicleScenarioEvent[];
}

/** The chronicle part of a GeoJSON file's `fmgScenario` (docs/plan/geojson-importer.md §4.4). */
export interface ChronicleScenario {
  readonly states: Readonly<Record<string, ChroniclePlace>>;
  readonly burgs: Readonly<Record<string, ChroniclePlace>>;
  readonly wars: readonly ChronicleScenarioWar[];
}

export interface ChronicleDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** One war ready for the map: the Relations history group and the war record of its two leaders. */
export interface ImportedChronicleWar {
  readonly key: string;
  readonly name: string;
  readonly events: readonly ChronicleEvent[];
  readonly campaign?: Campaign;
}

export interface ChronicleImportReport {
  readonly imported: number;
  /** Events dated after the map's current day. */
  readonly future: number;
  /** Events whose states have no match, or match one and the same state. */
  readonly withoutStates: number;
  /** Imported events whose town has no match. */
  readonly withoutTown: number;
}
