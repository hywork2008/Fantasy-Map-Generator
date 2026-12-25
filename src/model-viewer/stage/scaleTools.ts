import * as THREE from "three";
import { createReferencePerson, fitStudyCamera, REFERENCE_PERSON_HEIGHT_METERS, studyBounds } from "../physicalScale";
import type { DisplayedModel } from "./displayedModel";
import type { ViewerStage } from "./viewerStage";

/** The human figure, the measured size of the model on show, and the toolbar that fits the camera to them. */
export function createScaleTools(stage: ViewerStage, model: DisplayedModel) {
  const { camera, canvas, controls, ground } = stage;
  const person = createReferencePerson();
  person.group.visible = false;
  stage.scene.add(person.group);
  const toolbar = document.createElement("div");
  toolbar.className = "bv-scale-toolbar";
  toolbar.hidden = true;
  const caption = document.createElement("label");
  const showHuman = document.createElement("input");
  showHuman.type = "checkbox";
  showHuman.checked = false;
  caption.append(showHuman, `Show human · ${REFERENCE_PERSON_HEIGHT_METERS.toFixed(2)} m`);
  const fitButton = document.createElement("button");
  fitButton.type = "button";
  fitButton.textContent = "Fit model";
  const humanScaleButton = document.createElement("button");
  humanScaleButton.type = "button";
  humanScaleButton.textContent = "Human scale";
  humanScaleButton.disabled = true;
  toolbar.append(caption, fitButton, humanScaleButton);
  stage.host.append(toolbar);
  let measured: THREE.Box3 | undefined;

  const fitModel = () => {
    if (!measured) return;
    const bounds = measured.clone();
    if (person.group.visible) bounds.union(new THREE.Box3().setFromObject(person.group, true));
    if (ground.visible) {
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      stage.setGroundRadius(Math.max(Math.hypot(size.x, size.z) * 0.55, 2));
      ground.position.set(center.x, -0.05, center.z);
    }
    const direction = camera.position.clone().sub(controls.target);
    if (direction.lengthSq() < 0.01) direction.set(1, 0.7, 1);
    controls.target.copy(fitStudyCamera(camera, bounds, direction));
    controls.update();
  };
  const placePerson = (event: MouseEvent) => {
    if (!event.shiftKey || !measured || !showHuman.checked) return;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, camera);
    const roots = model.roots();
    const visible = (hit: THREE.Intersection) => {
      for (let object: THREE.Object3D | null = hit.object; object; object = object.parent)
        if (!object.visible) return false;
      return true;
    };
    const hit = ray.intersectObjects(roots, true).find(visible);
    if (!hit) return;
    // Stand in front of the clicked wall, on the ground or a landing below it.
    const offset = new THREE.Vector3(-ray.ray.direction.x, 0, -ray.ray.direction.z).normalize().multiplyScalar(0.35);
    const feet = hit.point.clone().add(offset);
    const downward = new THREE.Raycaster(feet.clone().add(new THREE.Vector3(0, 0.05, 0)), new THREE.Vector3(0, -1, 0));
    const support = downward.intersectObjects(roots, true).find(visible);
    feet.y = support?.point.y ?? 0;
    person.group.position.copy(feet);
  };

  fitButton.addEventListener("click", fitModel);
  showHuman.addEventListener("change", () => {
    person.group.visible = showHuman.checked && measured !== undefined;
    humanScaleButton.disabled = !person.group.visible;
    fitModel();
  });
  humanScaleButton.addEventListener("click", () => {
    const target = person.group.position.clone().add(new THREE.Vector3(0, 0.9, 0));
    camera.position.copy(target).add(new THREE.Vector3(2.8, 1.1, 4.2));
    controls.target.copy(target);
    controls.update();
  });
  canvas.addEventListener("click", placePerson);

  return {
    fitModel,
    /** Measures the model on show and stands the figure beside it; undefined when there is nothing to measure. */
    measure(): THREE.Box3 | undefined {
      measured = studyBounds(model.roots());
      if (!measured) return;
      person.group.position.set(measured.min.x - 0.8, 0, measured.max.z + 0.2);
      person.group.visible = showHuman.checked;
      humanScaleButton.disabled = !showHuman.checked;
      toolbar.hidden = false;
      return measured;
    },
    reset(): void {
      measured = undefined;
      person.group.visible = false;
      toolbar.hidden = true;
    }
  };
}

export type ScaleTools = ReturnType<typeof createScaleTools>;
