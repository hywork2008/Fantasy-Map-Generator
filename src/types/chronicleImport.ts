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

/** Relations an event may leave between its two states; the same for both sides. */
export const CHRONICLE_RELATIONS = ["Ally", "Friendly", "Neutral", "Suspicion", "Enemy", "Rival"] as const;
export type ChronicleRelation = (typeof CHRONICLE_RELATIONS)[number];

/** `ChronicleEvent.warId` of an imported war. */
export const chronicleWarId = (warKey: string) => `chronicle-${warKey}`;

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
  /** Applied when the event happens during play; importing a past event leaves the relations alone. */
  readonly relationAfter?: ChronicleRelation;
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

/** An event still to come. A date known to the month only counts as its first day. */
export interface ScheduledChronicleEvent extends ChronicleDate {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly toBurg?: number;
  readonly action: string;
  readonly rawText: string;
  readonly relationAfter?: ChronicleRelation;
}

/** The part of an imported war still to come, oldest event first (`simulation.scheduledChronicle`). */
export interface ScheduledChronicleWar {
  readonly key: string;
  readonly name: string;
  readonly startYear: number;
  readonly endYear?: number;
  /** The two leaders, for the war record; absent when the map has no two states for them. */
  readonly attacker?: number;
  readonly defender?: number;
  readonly events: readonly ScheduledChronicleEvent[];
}

export interface ChronicleImportReport {
  readonly imported: number;
  /** Events dated after the map's current day, to happen when time reaches them. */
  readonly scheduled: number;
  /** Events whose states have no match, or match one and the same state. */
  readonly withoutStates: number;
  /** Imported events whose town has no match. */
  readonly withoutTown: number;
}
