import * as THREE from "three";
import type { BuildingLot } from "@/city-editor/generators/buildingLots.types";
import type { StructureMassing } from "@/city-editor/types/contracts/structureMassing";
import { buildingSurfaces } from "@/city3d/core/massingGeometry";
import { structureSurfaces } from "@/city3d/core/structureGeometry";
import { bvInstanceGeometry } from "@/city3d/three/bvInstances";
import { structureSelectionGeometry } from "@/city3d/three/selectionGeometry";
import { editorText } from "@/i18n/editorMessages";
import type { CityLayers } from "./cityLayers";
import { bridgeReadout, lotReadout, structureReadout } from "./pickReadout";

/** The picked building: its outline in the scene and its facts in the readout. */
export function createCitySelection({
  scene,
  layers,
  readout,
  requestRender
}: {
  scene: THREE.Scene;
  layers: CityLayers;
  readout: HTMLOutputElement;
  requestRender: () => void;
}) {
  let highlight: THREE.LineSegments | null = null;
  const datumMeters = () => layers.land.terrain?.datumMeters ?? 0;

  const clear = () => {
    if (!highlight) return;
    scene.remove(highlight);
    highlight.geometry.dispose();
    (highlight.material as THREE.Material).dispose();
    highlight = null;
    requestRender();
  };

  const outline = (positions: Float32Array) => {
    if (!positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    highlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: 0xf1cf55 })
    );
    geometry.dispose();
    scene.add(highlight);
    requestRender();
  };

  const show = (text: string) => {
    readout.hidden = false;
    readout.textContent = text;
  };
  const positionsOf = (geometry: THREE.BufferGeometry) => new Float32Array(geometry.getAttribute("position").array);
  const joined = (surfaces: { walls: { positions: Float32Array }; roofs: { positions: Float32Array } }) => {
    const positions = new Float32Array(surfaces.walls.positions.length + surfaces.roofs.positions.length);
    positions.set(surfaces.walls.positions);
    positions.set(surfaces.roofs.positions, surfaces.walls.positions.length);
    return positions;
  };

  /** Tells that the pointer met no building the view knows. */
  const showEmpty = () => {
    clear();
    show(editorText("cityEditor.messages.massingEmpty"));
  };

  const showStructure = (structure: StructureMassing | undefined, geometry?: THREE.BufferGeometry) => {
    if (!structure) return showEmpty();
    clear();
    const surfaces = geometry ? undefined : structureSurfaces(structure);
    if (!geometry && !surfaces) return;
    const positions = geometry ? positionsOf(geometry) : joined(surfaces!);
    const bounds = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(positions, 3));
    const line = structureReadout(structure.kind, structure.material, bounds, datumMeters());
    show(structure.name ? `${line}\n${structure.name}` : line);
    outline(positions);
  };

  const showLot = (lot: BuildingLot | undefined, geometry?: THREE.BufferGeometry) => {
    if (!lot?.massing) return showEmpty();
    clear();
    show(lotReadout(lot.massing));
    if (geometry) return outline(positionsOf(geometry));
    const surfaces = buildingSurfaces(lot.polygon, lot.massing);
    if (!surfaces) return;
    const positions = joined(surfaces);
    const elevation = layers.land.terrain?.foundationAt(lot.polygon) ?? 0;
    if (elevation) for (let i = 1; i < positions.length; i += 3) positions[i] += elevation;
    outline(positions);
  };

  /** Shows a model by its drawn triangles, which this releases. */
  const showModel = (geometry: THREE.BufferGeometry, text: string) => {
    clear();
    show(text);
    outline(positionsOf(geometry));
    geometry.dispose();
  };

  /** Runs `use` with a geometry made for it, and releases the geometry whatever happens. */
  const withGeometry = <T extends THREE.BufferGeometry | undefined>(geometry: T, use: (geometry: T) => void) => {
    try {
      use(geometry);
    } finally {
      geometry?.dispose();
    }
  };

  /** Shows the building a ray hit first. Each layer is asked in turn whether the hit is its own. */
  const showHit = (hit: THREE.Intersection & { face: THREE.Face }) => {
    const { walls, houses, special, facilities, wells, structures, structureList, fabric } = layers.buildings;
    const defense = walls?.resolve(hit);
    if (walls && defense)
      return withGeometry(structureSelectionGeometry(walls.pickables, walls.indexOf(hit)), geometry =>
        showStructure(defense, geometry)
      );
    const house = houses?.resolve(hit);
    if (house)
      return withGeometry(bvInstanceGeometry(hit), geometry => showLot(fabric?.buildings[house.lotIndex], geometry));
    const mesh = hit.object as THREE.Mesh;
    const bridge = layers.land.bridges?.resolve(hit);
    if (bridge)
      return showModel(
        bvInstanceGeometry(hit) ?? mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
        bridgeReadout(bridge)
      );
    const landmark = special?.resolve(hit);
    const facility = facilities?.resolve(hit);
    const well = wells?.resolve(hit);
    if (landmark || facility || well) {
      const geometry = bvInstanceGeometry(hit)!;
      const name = landmark?.structure.name ?? landmark?.id ?? facility?.name ?? well!.id;
      return showModel(
        geometry,
        `${structureReadout("landmark", "stone", geometry.boundingBox!, datumMeters())}\n${name}`
      );
    }
    const index = mesh.geometry.getAttribute("buildingIndex")?.getX(hit.face.a) ?? -1;
    if (structures?.pickables.includes(mesh))
      return withGeometry(structureSelectionGeometry(structures.pickables, index), geometry =>
        showStructure(structureList[index], geometry)
      );
    showLot(fabric?.buildings[index]);
  };

  return {
    clear,
    showEmpty,
    /** Shows what the pointer hit, or nothing. */
    pick(hit: THREE.Intersection | undefined): void {
      if (hit?.face) showHit(hit as THREE.Intersection & { face: THREE.Face });
      else {
        clear();
        readout.hidden = true;
      }
    }
  };
}
