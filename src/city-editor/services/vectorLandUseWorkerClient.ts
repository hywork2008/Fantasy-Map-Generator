import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandUse } from "@/city-editor/types/vector/landUse";

export interface VectorLandUseRequest {
  id: number;
  source: VectorCityDocument;
}
export type VectorLandUseReply = { id: number } & ({ landUse: VectorLandUse | null } | { error: string });
/** A job of `startVectorLandUse`: its land (null when the town has no open land), and a way to drop it. */
export interface VectorLandUseJob {
  result: Promise<VectorLandUse | null>;
  cancel(): void;
}
let nextId = 0;
/** Splits the open land of a town generated without it in a worker of its own; termination cancels it. */
export function startVectorLandUse(
  source: Readonly<VectorCityDocument>,
  createWorker: () => Worker = () =>
    new Worker(new URL("./vectorLandUseWorker.ts", import.meta.url), { type: "module" })
): VectorLandUseJob {
  const worker = createWorker(),
    id = ++nextId;
  let cancel = () => {};
  const result = new Promise<VectorLandUse | null>((resolve, reject) => {
    let settled = false;
    const finish = (value: VectorLandUse | null, error?: Error) => {
      if (settled) return;
      settled = true;
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    };
    cancel = () => finish(null, new Error("land-use-cancelled"));
    worker.onmessage = ({ data }: MessageEvent<VectorLandUseReply>) => {
      if (data.id !== id) return;
      if ("error" in data) finish(null, new Error(data.error));
      else finish(data.landUse);
    };
    worker.onerror = event => finish(null, new Error(event.message || "land-use-worker"));
    worker.onmessageerror = () => finish(null, new Error("land-use-worker"));
    try {
      worker.postMessage({ id, source: source as VectorCityDocument } satisfies VectorLandUseRequest);
    } catch (error) {
      finish(null, error instanceof Error ? error : new Error(String(error)));
    }
  });
  return { result, cancel: () => cancel() };
}
