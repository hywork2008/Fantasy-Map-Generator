import * as THREE from "three";
import { worldContext } from "@/context/worldContext";
import { mapSetting } from "@/simulation/mapOptions";
import { meshHeightFromIndex } from "@/utils/height";
import * as ErosionBake from "../erosion-bake";
import type { TerrainErosion } from "./terrainErosion";
import type { ThreeDView } from "./threeDView";
import { getWaterSurfaceHeight, SEA_LEVEL } from "./waterSurface";

/** Heights of the terrain on show, for the mesh itself and for what stands on it. */
export class TerrainSurface {
  private gridToPackCellMap = new Map<number, number>();
  private readonly raycaster = new THREE.Raycaster();

  constructor(
    private readonly view: ThreeDView,
    private readonly erosion: TerrainErosion
  ) {}

  /** Reads the packed cell of each grid cell again, for the world on show. */
  refreshCells(): void {
    this.gridToPackCellMap = new Map();
    if (worldContext.pack.cells?.g && worldContext.pack.cells?.i) {
      for (const packCellIndex of worldContext.pack.cells.i) {
        const gridCellIndex = worldContext.pack.cells.g[packCellIndex];
        if (!this.gridToPackCellMap.has(gridCellIndex)) {
          this.gridToPackCellMap.set(gridCellIndex, packCellIndex);
        }
      }
    }
  }

  /** Mesh height of a grid cell. */
  cellHeight(i: number): number {
    const height = worldContext.grid.cells.h[i];
    // Only the water cell itself sits on the water surface. A land cell that merely
    // touches the sea keeps its own height, so a coastal cliff stays as tall as its contours.
    const surface = height < SEA_LEVEL ? getWaterSurfaceHeight(worldContext, i, this.gridToPackCellMap) : height;
    return meshHeightFromIndex(surface, mapSetting("heightExponent"), this.view.options.scale);
  }

  /**
   * Height at arbitrary map coordinates without raycasting the dense terrain mesh: bilinearly
   * interpolates the same per-vertex heights the mesh geometry was built from (cellHeight),
   * or samples the erosion bake's own analytic field when that is the active height source —
   * mirroring erosion-bake.ts's heightAt(), which exists precisely to avoid raycasting the mesh.
   */
  heightAt(baseX: number, baseY: number): number {
    if (this.erosion.active) return ErosionBake.heightAt(baseX, baseY, this.view.options.scale);

    const cellsX = worldContext.grid.cellsX;
    const cellsY = worldContext.grid.cellsY;
    const fx = Math.min(Math.max((baseX / worldContext.graphWidth) * (cellsX - 1), 0), cellsX - 1);
    const fy = Math.min(Math.max((baseY / worldContext.graphHeight) * (cellsY - 1), 0), cellsY - 1);
    const col0 = Math.floor(fx);
    const row0 = Math.floor(fy);
    const col1 = Math.min(col0 + 1, cellsX - 1);
    const row1 = Math.min(row0 + 1, cellsY - 1);
    const tx = fx - col0;
    const ty = fy - row0;

    const topLeft = this.cellHeight(row0 * cellsX + col0);
    const topRight = this.cellHeight(row0 * cellsX + col1);
    const bottomLeft = this.cellHeight(row1 * cellsX + col0);
    const bottomRight = this.cellHeight(row1 * cellsX + col1);

    const top = topLeft * (1 - tx) + topRight * tx;
    const bottom = bottomLeft * (1 - tx) + bottomRight * tx;
    return top * (1 - ty) + bottom * ty;
  }

  /** Point and normal of the mesh on show under a map point. */
  surfaceAt(baseX: number, baseY: number): { position: THREE.Vector3; normal: THREE.Vector3 } {
    const position = new THREE.Vector3(baseX - worldContext.graphWidth / 2, 0, baseY - worldContext.graphHeight / 2);
    const normal = new THREE.Vector3(0, 1, 0);
    if (!this.view.mesh) return { position, normal };

    this.raycaster.set(new THREE.Vector3(position.x, 10_000, position.z), new THREE.Vector3(0, -1, 0));
    const intersection = this.raycaster.intersectObject(this.view.mesh, false)[0];
    if (!intersection) return { position, normal };

    position.copy(intersection.point);
    if (intersection.face) {
      normal.copy(intersection.face.normal).transformDirection(this.view.mesh.matrixWorld).normalize();
    }
    return { position, normal };
  }
}
