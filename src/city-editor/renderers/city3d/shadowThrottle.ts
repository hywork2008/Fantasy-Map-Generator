const SHADOW_INTERVAL_MS = 250;

/** Limits how often shadows follow the detail that the camera changes: they are the dearest part of a frame. */
export function createShadowThrottle(drawShadows: () => void, requestRender: () => void) {
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastDrawnAt = -Infinity;
  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
  };
  return {
    setPending(next: boolean): void {
      pending = next;
    },
    /** Called every frame: draws pending shadows, or asks for a frame when they are due. */
    tick(): void {
      if (!pending) return;
      const delay = SHADOW_INTERVAL_MS - (performance.now() - lastDrawnAt);
      if (delay <= 0) {
        drawShadows();
        lastDrawnAt = performance.now();
        pending = false;
        stopTimer();
      } else if (!timer)
        timer = setTimeout(() => {
          timer = undefined;
          requestRender();
        }, delay);
    },
    dispose: stopTimer
  };
}
