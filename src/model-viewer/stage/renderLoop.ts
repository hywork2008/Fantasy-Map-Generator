import type { Viewer } from "../studies/studyView";

/** Sizes the canvas to its host from now on, and draws every frame. */
export function startRendering({ stage, view }: Viewer): void {
  const { camera, controls, renderer, scene } = stage;
  const { displayed, performancePanel } = view;
  stage.resize();
  new ResizeObserver(stage.resize).observe(stage.host);
  renderer.setAnimationLoop(() => {
    controls.update();
    displayed.update(camera, renderer.domElement.clientHeight);
    const started = performancePanel.open ? performance.now() : null;
    renderer.render(scene, camera);
    if (started !== null) performancePanel.sample(renderer, started);
  });
}
