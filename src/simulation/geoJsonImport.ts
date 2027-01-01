/**
 * Imports a planned GeoJSON document into the running world: the extensions clear and make again what they hold
 * by town and state around the command (settlementRebuild.ts), and a failure at any point puts the whole world
 * back as it was (docs/plan/geojson-importer.md §6.4). Used by the browser and by runs without DOM.
 */
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import "@/generators/geoJsonApply";
import { bindExtensionStateSlices } from "@/runtime/extensionStateSlices";
import { assertValidWorldDocument } from "@/runtime/worldArchive";
import { worldRuntime } from "@/runtime/worldRuntime";
import { runWorldTeardown } from "@/runtime/worldTeardown";
import type { GeoJsonApplyRequest, GeoJsonApplyResult } from "@/types/geoJsonApply";
import {
  DEFAULT_SETTLEMENT_REBUILD_SHIPS,
  runSettlementsRebuild,
  type SettlementPack,
  type SettlementRebuildShipsMode
} from "./settlementRebuild";

/** `SettlementsRebuildDetail.target` of an import. */
export const GEO_JSON_IMPORT_TARGET = "importGeoJson";

export interface GeoJsonImportRun {
  readonly request: GeoJsonApplyRequest;
  /** Sends the rebuild's events: on `document` in the browser, on `simEvents` without one. */
  readonly dispatch: (event: CustomEvent) => void;
  readonly ships?: SettlementRebuildShipsMode;
}

/** Rejects after restoring the world; the caller then redraws it. */
export async function importGeoJsonIntoWorld(run: GeoJsonImportRun): Promise<GeoJsonApplyResult> {
  // Taken before the first event: Economy empties itself on it, ahead of the command.
  const before = worldRuntime.captureRollbackDocument();
  const restore = () => {
    runWorldTeardown("replace");
    worldRuntime.restoreRollbackDocument(before);
  };
  let result: GeoJsonApplyResult | undefined;
  try {
    await runSettlementsRebuild({
      target: GEO_JSON_IMPORT_TARGET,
      // The old states' people have no state to live in: they are always made again.
      people: "initialize",
      ships: run.ships ?? DEFAULT_SETTLEMENT_REBUILD_SHIPS,
      pack: () => worldContext.pack as unknown as SettlementPack,
      bind: () => bindExtensionStateSlices(worldContext, simulationContext),
      dispatch: run.dispatch,
      rebuild: async () => {
        try {
          const commit = await worldRuntime.dispatch<GeoJsonApplyResult>({
            type: "world.importGeoJson",
            payload: run.request
          });
          result = commit?.result;
          // The people a generated map was given belong to its first states, by number. Left in place, they would
          // bring those states' courts and provinces back into the roster.
          delete simulationContext.extensions.characters?.referenceGeneration;
        } catch (error) {
          // The events after the rebuild come even so, and must find a whole world.
          restore();
          throw error;
        }
      }
    });
    if (!result) throw new Error("world.importGeoJson did not produce a commit");
    assertValidWorldDocument(worldRuntime.captureRollbackDocument());
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}
