import { afterEach, describe, expect, it, vi } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { DEFAULT_VECTOR_GENERATION } from "@/city-editor/generators/vector/generation/pipeline";
import {
  prepareVectorGenerationWorker,
  startVectorGeneration,
  takeVectorGenerationWorker,
  type VectorGenerationReply,
  type VectorGenerationRequest
} from "./vectorGenerationWorkerClient";

class FakeWorker {
  onmessage: ((event: MessageEvent<VectorGenerationReply>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  request!: VectorGenerationRequest;
  terminate = vi.fn();
  postMessage(request: VectorGenerationRequest) {
    this.request = request;
  }
}
afterEach(() => vi.useRealTimers());
describe("generation worker ownership", () => {
  it("starts another worker when the one started ahead could not load its code", () => {
    const started: FakeWorker[] = [];
    vi.stubGlobal(
      "Worker",
      class extends FakeWorker {
        constructor() {
          super();
          started.push(this);
        }
      }
    );
    try {
      prepareVectorGenerationWorker();
      started[0].onerror!(new Event("error") as ErrorEvent);
      expect(started[0].terminate).toHaveBeenCalledOnce();
      expect(takeVectorGenerationWorker()).toBe(started[1]);
      prepareVectorGenerationWorker();
      expect(takeVectorGenerationWorker()).toBe(started[2]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps a progressing city alive beyond one minute but times out a stalled phase", async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker(),
      progress = vi.fn();
    const job = startVectorGeneration(
      createVectorDocument(),
      { kind: "skeleton", settings: DEFAULT_VECTOR_GENERATION },
      () => worker as unknown as Worker,
      progress
    );
    await vi.advanceTimersByTimeAsync(45000);
    worker.onmessage!({
      data: {
        id: worker.request.id,
        inputRevision: worker.request.inputRevision,
        progress: { phase: "facilities", completed: 10, total: 20 }
      }
    } as MessageEvent<VectorGenerationReply>);
    await vi.advanceTimersByTimeAsync(45000);
    expect(worker.terminate).not.toHaveBeenCalled();
    expect(progress).toHaveBeenCalledWith({ phase: "facilities", completed: 10, total: 20 });
    const rejected = expect(job.result).rejects.toThrow("generation-timeout");
    await vi.advanceTimersByTimeAsync(15000);
    await rejected;
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("rejects foreign revisions, settles once and terminates on cancel or success", async () => {
    const doc = createVectorDocument(),
      worker = new FakeWorker(),
      job = startVectorGeneration(
        doc,
        { kind: "skeleton", settings: DEFAULT_VECTOR_GENERATION },
        () => worker as unknown as Worker
      ),
      reply = { document: doc, stages: [] };
    worker.onmessage!({
      data: { id: worker.request.id, inputRevision: doc.revision + 1, result: reply }
    } as MessageEvent<VectorGenerationReply>);
    expect(worker.terminate).not.toHaveBeenCalled();
    const late = worker.onmessage!;
    job.cancel();
    expect(await job.result).toBeNull();
    late({ data: { ...worker.request, result: reply } } as MessageEvent<VectorGenerationReply>);
    expect(worker.terminate).toHaveBeenCalledOnce();
    const other = new FakeWorker(),
      completed = startVectorGeneration(
        doc,
        { kind: "skeleton", settings: DEFAULT_VECTOR_GENERATION },
        () => other as unknown as Worker
      );
    other.onmessage!({
      data: { id: other.request.id, inputRevision: doc.revision, result: reply }
    } as MessageEvent<VectorGenerationReply>);
    expect(await completed.result).toEqual(reply);
    expect(other.terminate).toHaveBeenCalledOnce();
  });
  it("cleans up timeouts, message decode errors and postMessage failures without a partial candidate", async () => {
    vi.useFakeTimers();
    const doc = createVectorDocument(),
      worker = new FakeWorker(),
      job = startVectorGeneration(
        doc,
        { kind: "skeleton", settings: DEFAULT_VECTOR_GENERATION },
        () => worker as unknown as Worker
      );
    const rejected = expect(job.result).rejects.toThrow("generation-timeout");
    await vi.advanceTimersByTimeAsync(60000);
    await rejected;
    expect(worker.terminate).toHaveBeenCalledOnce();
    const bad = new FakeWorker(),
      broken = startVectorGeneration(
        doc,
        { kind: "skeleton", settings: DEFAULT_VECTOR_GENERATION },
        () => bad as unknown as Worker
      );
    bad.onmessageerror!();
    await expect(broken.result).rejects.toThrow("generation-worker");
    expect(bad.terminate).toHaveBeenCalledOnce();
    const clone = new FakeWorker();
    clone.postMessage = () => {
      throw Error("clone");
    };
    const failure = startVectorGeneration(
      doc,
      { kind: "skeleton", settings: DEFAULT_VECTOR_GENERATION },
      () => clone as unknown as Worker
    );
    await expect(failure.result).rejects.toThrow("clone");
    expect(clone.terminate).toHaveBeenCalledOnce();
  });
});
