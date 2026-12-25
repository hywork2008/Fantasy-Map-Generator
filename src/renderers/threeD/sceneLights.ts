import * as THREE from "three";
import { worldContext } from "@/context/worldContext";
import { getNightscapeBeamPose } from "../nightscapeGlow";
import type { ThreeDView } from "./threeDView";

// Scene +z is south. The sun's stored z is the northern-hemisphere (south-side) value;
// on a southern-hemisphere map the sun stands to the north, so mirror it.
function hemisphereSunZ(z: number): number {
  const { latN, latS } = worldContext.mapCoordinates;
  const isSouthern = latN !== undefined && latS !== undefined && (latN + latS) / 2 < 0;
  return isSouthern ? -Math.abs(z) : z;
}

/** Lights of the mesh view: the sun and its ambient term, or in Nightscape a beam along the camera's view. */
export class SceneLights {
  private readonly ambient: THREE.AmbientLight;
  private readonly sun: THREE.SpotLight;
  private readonly beam = new THREE.SpotLight("#dcecff", 4.2, 0, 0.8, 0.88, 0);
  private readonly beamTarget = new THREE.Object3D();
  private readonly beamDirection = new THREE.Vector3();

  constructor(
    private readonly view: ThreeDView,
    private readonly scene: THREE.Scene
  ) {
    const { options } = view;
    this.ambient = new THREE.AmbientLight(0xcccccc, options.lightness * Math.PI);
    this.sun = new THREE.SpotLight(options.sunColor, 0.8 * Math.PI, 2000, 0.8, 0, 0);
    this.placeSun();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.width = 2048;
    this.sun.shadow.mapSize.height = 2048;
    this.beam.castShadow = false;
    this.beam.visible = false;
    this.beam.target = this.beamTarget;
    scene.add(this.ambient, this.sun, this.beam, this.beamTarget);
  }

  /** Puts the sun where the options say. */
  placeSun(): void {
    const { x, y, z } = this.view.options.sun;
    this.sun.position.set(x, y, hemisphereSunZ(z));
  }

  setSunColor(color: string): void {
    this.sun.color = new THREE.Color(color);
  }

  /** Switches between day and Nightscape, and follows the lightness. */
  sync(): void {
    const { lightness, nightscapeBeamEnabled, sceneOnly } = this.view.options;
    const ambientIntensity = lightness * Math.PI;
    // A nearly black ambient term leaves the camera-aligned beam responsible for visible facets.
    this.ambient.intensity = sceneOnly ? Math.min(ambientIntensity, 0.12) : ambientIntensity;
    this.sun.visible = !sceneOnly;
    this.beam.visible = sceneOnly && nightscapeBeamEnabled;
    this.updateBeam();
  }

  /** Aims the Nightscape beam along the camera's view. */
  updateBeam(): void {
    const { camera, options } = this.view;
    if (!options.sceneOnly || !options.nightscapeBeamEnabled || !camera) return;

    camera.getWorldDirection(this.beamDirection);
    const pose = getNightscapeBeamPose(
      [camera.position.x, camera.position.y, camera.position.z],
      [this.beamDirection.x, this.beamDirection.y, this.beamDirection.z],
      worldContext.graphWidth,
      worldContext.graphHeight,
      camera.fov,
      camera.aspect,
      options.nightscapeBeamReversed
    );
    this.beam.position.set(...pose.source);
    this.beam.angle = pose.angle;
    this.beamTarget.position.set(...pose.target);
    this.beamTarget.updateMatrixWorld();
  }

  dispose(): void {
    this.scene.remove(this.ambient, this.sun, this.beam, this.beamTarget);
  }
}
