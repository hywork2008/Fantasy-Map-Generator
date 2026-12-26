import * as THREE from "three";
import type { ForestTreeTile } from "./forestTreeTiles";

/**
 * One drawn InstancedMesh filled with runs of packed tile matrices. Runs that match the previous frame are
 * neither copied nor uploaded again; from the first difference on, the rest of the buffer is rewritten.
 */
export class TreeInstanceBuffer {
  count = 0;
  private runs = 0;
  private dirtyFrom = -1;
  private readonly tiles: ForestTreeTile[] = [];
  private readonly starts: number[] = [];
  private readonly lengths: number[] = [];
  private readonly box = new THREE.Box3();

  constructor(
    public mesh: THREE.InstancedMesh,
    private readonly parent: THREE.Object3D
  ) {
    this.hide();
  }

  hide() {
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  begin() {
    this.count = this.runs = 0;
    this.dirtyFrom = -1;
  }

  append(tile: ForestTreeTile, start: number, length: number) {
    const at = this.count,
      run = this.runs++;
    this.count += length;
    if (this.count > this.mesh.instanceMatrix.count) this.grow(this.count, at);
    if (this.dirtyFrom < 0 && this.tiles[run] === tile && this.starts[run] === start && this.lengths[run] === length)
      return;
    if (this.dirtyFrom < 0) this.dirtyFrom = at;
    this.tiles[run] = tile;
    this.starts[run] = start;
    this.lengths[run] = length;
    const target = this.mesh.instanceMatrix.array;
    if (length > 4) target.set(tile.matrices.subarray(start * 16, (start + length) * 16), at * 16);
    else
      for (let k = 0, from = start * 16, to = at * 16; k < length * 16; k++) target[to + k] = tile.matrices[from + k];
  }

  /** Publishes the appended runs. `bottom` and `top` are the model's vertical extent at unit scale. */
  end(bottom: number, top: number) {
    const changed = this.dirtyFrom >= 0 || this.runs !== this.tiles.length;
    this.tiles.length = this.starts.length = this.lengths.length = this.runs;
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (!changed || !this.count) return;
    if (this.dirtyFrom >= 0) {
      const attribute = this.mesh.instanceMatrix;
      let from = this.dirtyFrom * 16;
      // A range is still listed when its frame was never drawn: keep that part in the next upload.
      for (const range of attribute.updateRanges) from = Math.min(from, range.start);
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(from, this.count * 16 - from);
      attribute.needsUpdate = true;
    }
    // Tile bounds enclose their trees, so no instance has to be visited. The model's crown radius is one.
    this.box.makeEmpty();
    for (const { baseBox, maxWidth, maxHeight } of this.tiles) {
      this.box.min.x = Math.min(this.box.min.x, baseBox.min.x - maxWidth);
      this.box.min.y = Math.min(this.box.min.y, baseBox.min.y + Math.min(0, bottom * maxHeight));
      this.box.min.z = Math.min(this.box.min.z, baseBox.min.z - maxWidth);
      this.box.max.x = Math.max(this.box.max.x, baseBox.max.x + maxWidth);
      this.box.max.y = Math.max(this.box.max.y, baseBox.max.y + top * maxHeight);
      this.box.max.z = Math.max(this.box.max.z, baseBox.max.z + maxWidth);
    }
    this.mesh.boundingBox = (this.mesh.boundingBox ?? new THREE.Box3()).copy(this.box);
    this.mesh.boundingSphere = this.box.getBoundingSphere(this.mesh.boundingSphere ?? new THREE.Sphere());
  }

  private grow(required: number, kept: number) {
    const old = this.mesh;
    const mesh = new THREE.InstancedMesh(old.geometry, old.material, Math.max(required, old.instanceMatrix.count * 2));
    mesh.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, kept * 16));
    mesh.name = old.name;
    mesh.userData = { ...old.userData };
    mesh.castShadow = old.castShadow;
    mesh.receiveShadow = old.receiveShadow;
    this.mesh = mesh;
    this.hide();
    old.removeFromParent();
    old.dispose();
    this.parent.add(mesh);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.tiles.length = 0;
  }
}
