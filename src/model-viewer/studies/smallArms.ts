import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createFlintlockMusket, FLINTLOCK_MUSKET } from "@/buildings/arms/flintlockMusket";
import { fact } from "../page/facts";
import type { Viewer } from "./studyView";

export function addSmallArms(viewer: Viewer): void {
  const { authors, stage, view } = viewer;
  const smallArms = viewer.catalogue.category("Small arms", true);
  const id = "flintlock-musket";
  const button = viewer.catalogue.button(smallArms, id, "Flintlock musket · 18th-century infantry");
  let environment: THREE.Texture | null = null;

  const show = () => {
    authors.offerOnlyQuality("high");
    view.begin({ button, titles: ["Musket side elevation", "Musket plan"] });
    authors.showQuality(true);
    const model = createFlintlockMusket();
    view.show(model, false);
    // Metals need an environment to read. Other studies stay on the plain lights.
    if (!environment) {
      const pmrem = new THREE.PMREMGenerator(stage.renderer);
      environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }
    stage.scene.environment = environment;
    stage.controls.minPolarAngle = 0.02;
    stage.controls.maxPolarAngle = Math.PI - 0.02;
    stage.aim([0.95, 0.42, 1.15], [0.72, 0.07, 0]);
    view.plans(model.elevation, model.plan);
    view.appendFacts(
      fact("Model", FLINTLOCK_MUSKET.name),
      fact("Quality", "High — the only prepared resolution"),
      fact("Period", "18th century · European infantry"),
      fact("Type", "Flintlock musket, full stock, brass furniture"),
      fact("Pose", "Full cock; frizzen closed over the pan"),
      fact("Facing", "Muzzle +X. Lock on +Z, the side shown in the elevation. Toe on Y = 0."),
      fact("CE adoption", "BV-only study. Not placed in towns."),
      fact("View", "Orbit continues below the horizon on this study, and the ground disc stays hidden."),
      fact("Note", FLINTLOCK_MUSKET.note, "Musket")
    );
    view.appendPartsPanel(model);
  };
  // The author pane offers every quality again while this click is still bubbling, so show after that.
  button.addEventListener("click", () => queueMicrotask(show));
  authors.register(id, { author: FLINTLOCK_MUSKET.author, primary: true, quality: true, show });
}
