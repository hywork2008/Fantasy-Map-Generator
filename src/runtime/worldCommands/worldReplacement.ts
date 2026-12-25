import type { Grid } from "@/types/Grid";
import type { ValidatedWorld } from "../worldArchive";
import type { DataTopic } from "../worldTopics";

/** A fully decoded, migrated and validated archive can replace the live world in one commit. */
export interface ReplaceWorldCommand {
  readonly type: "world.replace";
  readonly payload: ValidatedWorld;
}

/**
 * Full map generation request. The registered handler builds a complete staged
 * world (typically by writing into live buffers as a temporary staging area);
 * the runtime then validates and commits with `fullReplace` semantics.
 */
export interface GenerateRequest {
  readonly seed?: string;
  readonly graph?: Grid | null;
}

export interface GenerateWorldCommand {
  readonly type: "world.generate";
  readonly payload: GenerateRequest;
}

export type GenerateWorldResult = { readonly mapId: number };

/**
 * Async generation pipeline. Mutates staging buffers (the live pack/grid while
 * generation runs) and must leave a coherent, archive-valid world on success.
 * Failures must not be partially committed — the runtime restores the pre-generate snapshot.
 */
export type WorldGenerateHandler = (request: GenerateRequest) => Promise<void>;

/** Topics published by full world replacement (archive load or successful generate). */
export const FULL_REPLACE_TOPICS: readonly DataTopic[] = [
  "map.identity",
  "map.topology",
  "map.physical",
  "map.politics",
  "map.settlements",
  "map.networks",
  "map.annotations",
  "simulation.clock",
  "simulation.rng",
  "simulation.cells",
  "simulation.states",
  "simulation.burgs",
  "simulation.military",
  "presentation.styles",
  "presentation.layers",
  "presentation.labels",
  "presentation.overlays"
];
