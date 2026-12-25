import { allocateVectorResidents } from "@/city-editor/generators/vector/generation/urbanCapacity";
import type { VectorStage, VectorUrbanCheckpoint } from "@/city-editor/types/vector/urban";
import type { UrbanTown } from "./town";

/** The stages of the town, each with what stood and who was housed by its end; the first four are over by now. */
export function openCheckpoints({ doc, source, settings, programme }: UrbanTown) {
  const { basePaths, baseGeneration, manual } = source,
    pathIds = Object.keys(doc.paths),
    checkpoints: VectorUrbanCheckpoint[] = [];
  const checkpoint = (id: VectorStage, ids: string[], paths = pathIds) => {
    // Fabric houses are adopted and shown with the housing stage only.
    const a = allocateVectorResidents(doc, ids, programme.required, settings.population, id === "housing");
    checkpoints.push({
      id,
      pathIds: paths,
      placementIds: [...ids],
      capacityDwellings: a.capacity,
      assignedDwellings: a.assignedDwellings,
      assignedPopulation: a.assignedPopulation,
      unplacedPopulation: a.unplacedPopulation
    });
  };
  checkpoint(
    "inputs",
    manual,
    basePaths.filter(id => !Object.hasOwn(baseGeneration.pathRevisions, id))
  );
  checkpoint("skeleton", manual, basePaths);
  checkpoint("regions", manual, basePaths);
  checkpoint("blocksAndLanes", manual);
  return { checkpoints, checkpoint };
}
