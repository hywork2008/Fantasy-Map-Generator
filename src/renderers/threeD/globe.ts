import * as THREE from "three";
import { cloudImage } from "@/assets/cloud-image";
import { worldContext } from "@/context/worldContext";
import { getMapURL } from "@/io/export";
import { rn } from "@/utils";
import type { ThreeDView } from "./threeDView";

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.src = src;
  });

/** Draws the map onto the globe's bitmap, over clouds where the map does not cover the world. False when the view closed meanwhile. */
export async function updateGlobeTexture(view: ThreeDView): Promise<boolean> {
  const { mapCoordinates, graphWidth, graphHeight } = worldContext;
  const world = (mapCoordinates.latT || 0) > 179;

  const scale = view.options.resolution;
  const height = 512 * scale;
  const width = 1024 * scale;

  const mapHeight = rn(((mapCoordinates.latT || 0) / 180) * height);
  const mapWidth = world ? mapHeight * 2 : rn((graphWidth / graphHeight) * mapHeight);
  const dy = world ? 0 : ((90 - (mapCoordinates.latN || 0)) / 180) * height;
  const dx = world ? 0 : mapWidth / 4;

  const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
  ctx.canvas.width = width;
  ctx.canvas.height = height;
  if (!world) ctx.drawImage(await loadImage(cloudImage), 0, 0, width, height);

  const map = await loadImage(await getMapURL("mesh", { noScaleBar: true, fullMap: true, noVignette: true }));
  if (!view.Renderer || !view.material) return false;
  ctx.drawImage(map, dx, dy, mapWidth, mapHeight);
  view.texture?.dispose();
  view.texture = new THREE.CanvasTexture(ctx.canvas);
  view.material.map = view.texture;
  return true;
}

export function addGlobeMesh(view: ThreeDView): void {
  view.geometry = new THREE.SphereGeometry(1, 64, 64);
  view.mesh = new THREE.Mesh(view.geometry, view.material);
  view.scene!.add(view.mesh);
}
