import type * as THREE from "three";
import type { CameraUpdate } from "./sceneContext";

/** Time a frame spends on the models laid after the town is shown. */
const BUILD_BUDGET_MS = 8;

/**
 * Work left for the frames after a scene is shown, a budget a frame. Everything in `turns` shares one budget: the first
 * in it goes on, the others wait.
 */
export function layLater(
  turns: Set<object>,
  /** What the models are laid in. */
  holder: THREE.Object3D,
  steps: Generator<void, void>,
  /** Frees what the steps hold, once: when they are done, failed or dropped. */
  release?: () => void
) {
  let work: Generator<void, void> | undefined = steps;
  turns.add(steps);
  const stop = () => {
    if (!work) return;
    turns.delete(steps);
    work = undefined;
    release?.();
  };
  const goOn = (until: number): boolean => {
    try {
      while (work) {
        if (work.next().done) stop();
        else if (performance.now() >= until) break;
      }
    } catch (error) {
      stop();
      console.warn("Some models of the town could not be laid.", error);
    }
    return !work;
  };
  const cameraUpdate: CameraUpdate = () => {
    if (!work) return { changed: false, pending: false };
    if (turns.values().next().value !== steps) return { changed: false, pending: true };
    const laid = goOn(performance.now() + BUILD_BUDGET_MS);
    return { changed: laid, pending: !laid, laid: laid ? holder : undefined };
  };
  return {
    cameraUpdate,
    /** Lays the rest at once; the holder when some was missing. */
    finish: () => (work && goOn(Infinity) ? holder : undefined),
    /** Drops what is not laid yet. */
    cancel: stop
  };
}
