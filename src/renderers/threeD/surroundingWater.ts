import * as THREE from "three";
import { worldContext } from "@/context/worldContext";
import type { ThreeDView } from "./threeDView";

/** The sky, the haze and the sea around the map ("Extend water and sky"). */
export class SurroundingWater {
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined;

  constructor(private readonly view: ThreeDView) {}

  add(): void {
    const scene = this.view.scene!;
    const { skyColor, waterColor } = this.view.options;
    // Turning the sky off only detaches the water mesh, so turning it on again replaces it here.
    this.dispose();
    scene.background = new THREE.Color(skyColor);
    scene.fog = new THREE.Fog(scene.background, 500, 3000);

    const { graphWidth, graphHeight } = worldContext;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(graphWidth * 10, graphHeight * 10, 1),
      new THREE.MeshBasicMaterial({ color: waterColor })
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y -= 3;
    scene.add(this.mesh);
  }

  /** Takes sky and sea off the scene; the sea stays ready for its colour to change. */
  detach(): void {
    const scene = this.view.scene!;
    scene.background = null;
    scene.fog = null;
    if (this.mesh) scene.remove(this.mesh);
  }

  setVisible(visible: boolean): void {
    if (this.mesh) this.mesh.visible = visible;
  }

  setColors(sky: string, water: string): void {
    const scene = this.view.scene!;
    scene.background = (scene.fog as THREE.Fog).color = new THREE.Color(sky);
    this.mesh!.material.color = new THREE.Color(water);
  }

  dispose(): void {
    if (!this.mesh) return;
    this.view.scene?.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh = undefined;
  }
}
