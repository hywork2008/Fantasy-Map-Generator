import * as THREE from "three";
import type { BurgIcons } from "./burgIcons";
import type { ThreeDView } from "./threeDView";

interface PointerStart {
  pointerId: number;
  clientX: number;
  clientY: number;
}

/** Reports the burg whose icon is clicked, as `fmg:3d-burg-select`. */
export class BurgPicking {
  private canvas: HTMLCanvasElement | null = null;
  private pointerStart: PointerStart | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  constructor(
    private readonly view: ThreeDView,
    private readonly icons: BurgIcons
  ) {}

  attach(canvas: HTMLCanvasElement): void {
    this.detach();
    this.canvas = canvas;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerCancel);
  }

  detach(): void {
    if (!this.canvas) return;
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerCancel);
    this.canvas = null;
    this.pointerStart = null;
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.pointerStart = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
  };

  private onPointerUp = (event: PointerEvent): void => {
    const pointerStart = this.pointerStart;
    this.pointerStart = null;
    if (!pointerStart || pointerStart.pointerId !== event.pointerId || event.button !== 0) return;
    // MapControls uses the same canvas for drag panning. Treat only a stationary primary-button
    // gesture as a burg selection so releasing after a camera move never opens an editor.
    if (Math.hypot(event.clientX - pointerStart.clientX, event.clientY - pointerStart.clientY) > 5) return;
    this.pickAt(event.clientX, event.clientY);
  };

  private onPointerCancel = (): void => {
    this.pointerStart = null;
  };

  private pickAt(clientX: number, clientY: number): void {
    const canvas = this.canvas;
    const { camera } = this.view;
    if (!canvas || !camera || !this.icons.batches.length) return;

    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    this.pointer.set(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1
    );
    this.raycaster.setFromCamera(this.pointer, camera);

    for (const intersection of this.raycaster.intersectObjects(this.icons.batches, false)) {
      const instanceId = intersection.instanceId;
      if (instanceId === undefined) continue;
      const burgIds: unknown = intersection.object.userData.burgIds;
      if (!Array.isArray(burgIds)) continue;
      const burgId = burgIds[instanceId];
      if (!Number.isInteger(burgId) || burgId <= 0) continue;
      document.dispatchEvent(new CustomEvent<{ burgId: number }>("fmg:3d-burg-select", { detail: { burgId } }));
      return;
    }
  }
}
