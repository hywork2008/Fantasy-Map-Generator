import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import type { VectorRecipe } from "./io/vector/share";

self.onmessage = ({ data }: MessageEvent<VectorRecipe>) => {
  try {
    // The settlement group's engine replays the recipe (docs/plan/ce-meshless-burg-group-generation.md D7).
    const { document } = dispatchVectorGeneration(
      data.input,
      data.urban
        ? { kind: "city", settings: data.skeleton, urban: data.urban, ...(data.ground ? { ground: data.ground } : {}) }
        : { kind: "skeleton", settings: data.skeleton }
    );
    self.postMessage({ document });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
