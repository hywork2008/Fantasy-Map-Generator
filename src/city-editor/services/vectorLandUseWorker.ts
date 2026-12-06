import { vectorUrbanLandUse } from "@/city-editor/generators/vector/generation/urban";
import type { VectorLandUseReply, VectorLandUseRequest } from "./vectorLandUseWorkerClient";

// The open land of a town generated without it, split off the page (ce-meshless-deferred-land-use.md §4.2).
self.onmessage = ({ data }: MessageEvent<VectorLandUseRequest>) => {
  try {
    self.postMessage({ id: data.id, landUse: vectorUrbanLandUse(data.source) ?? null } satisfies VectorLandUseReply);
  } catch (error) {
    self.postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : String(error)
    } satisfies VectorLandUseReply);
  }
};
