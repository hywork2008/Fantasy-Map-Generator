import * as THREE from "three";
import { LoopSubdivision } from "three-subdivide";
import { worldContext } from "@/context/worldContext";
import type { TerrainSurface } from "./terrainSurface";

/** The whole world's ground on the grid cells. The plane lies in XY with its heights in Z, and is turned by the mesh. */
export function createCellGeometry(surface: TerrainSurface): THREE.PlaneGeometry {
  const { graphWidth, graphHeight, grid } = worldContext;
  const geometry = new THREE.PlaneGeometry(graphWidth, graphHeight, grid.cellsX - 1, grid.cellsY - 1);
  setCellHeights(geometry, surface);
  return geometry;
}

export function setCellHeights(geometry: THREE.BufferGeometry, surface: TerrainSurface): void {
  const vertices = geometry.getAttribute("position");
  for (let i = 0; i < vertices.count; i++) vertices.setZ(i, surface.cellHeight(i));
  geometry.setAttribute("position", vertices);
  geometry.computeVertexNormals();
}

/** The whole world's ground on the erosion bake, `detail` vertices along its longer side. */
export function createErodedGeometry(surface: TerrainSurface, detail: number): THREE.PlaneGeometry {
  const { graphWidth: width, graphHeight: height } = worldContext;
  const segX = width >= height ? detail : Math.max(2, Math.round((detail * width) / height));
  const segY = width >= height ? Math.max(2, Math.round((detail * height) / width)) : detail;
  const geometry = new THREE.PlaneGeometry(width, height, segX - 1, segY - 1);

  const vertices = geometry.getAttribute("position");
  for (let i = 0; i < vertices.count; i++) {
    const mapX = vertices.getX(i) + width / 2;
    const mapY = height / 2 - vertices.getY(i);
    vertices.setZ(i, surface.heightAt(mapX, mapY));
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function subdivided(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  return LoopSubdivision.modify(geometry, 1, {
    split: true,
    uvSmooth: false,
    preserveEdges: true,
    flatOnly: false,
    maxTriangles: Infinity
  });
}
