import type * as THREE from "three";
import type {
  BuildingMassing,
  FloorUse,
  RoofForm,
  RoofMaterial,
  WallMaterial
} from "@/city-editor/types/contracts/buildingMassing";
import type { StructureKind, StructureMaterial } from "@/city-editor/types/contracts/structureMassing";
import type { Point } from "@/city-editor/types/primitives";
import type { EditorMessageKey } from "@/i18n/editorMessages";
import { editorText } from "@/i18n/editorMessages";

const WALL_KEY: Record<WallMaterial, EditorMessageKey> = {
  "timber-frame": "cityEditor.messages.massingTimberFrame",
  stone: "cityEditor.messages.massingStone",
  brick: "cityEditor.messages.massingBrick",
  mudbrick: "cityEditor.messages.massingMudbrick",
  wattle: "cityEditor.messages.massingWattle",
  plaster: "cityEditor.messages.massingPlaster"
};
const ROOF_KEY: Record<RoofMaterial, EditorMessageKey> = {
  thatch: "cityEditor.messages.massingThatch",
  tile: "cityEditor.messages.massingTile",
  slate: "cityEditor.messages.massingSlate",
  shingle: "cityEditor.messages.massingShingle",
  lead: "cityEditor.messages.massingLead",
  turf: "cityEditor.messages.massingTurf"
};
const FORM_KEY: Record<RoofForm, EditorMessageKey> = {
  gable: "cityEditor.messages.massingGable",
  hip: "cityEditor.messages.massingHip",
  flat: "cityEditor.messages.massingFlat",
  "lean-to": "cityEditor.messages.massingLeanTo",
  pyramid: "cityEditor.messages.massingPyramid",
  conical: "cityEditor.messages.massingConical",
  dome: "cityEditor.messages.massingDome",
  spire: "cityEditor.messages.massingSpire"
};
const STRUCTURE_KEY: Record<StructureKind, EditorMessageKey> = {
  wall: "cityEditor.messages.massingStructureWall",
  tower: "cityEditor.messages.massingStructureTower",
  gate: "cityEditor.messages.massingStructureGate",
  bridge: "cityEditor.messages.massingStructureBridge",
  landmark: "cityEditor.messages.massingStructureLandmark"
};
const STRUCTURE_MATERIAL: Record<StructureMaterial, EditorMessageKey> = {
  stone: "cityEditor.messages.massingStone",
  wood: "cityEditor.messages.massingTimber"
};
const USE_KEY: Record<FloorUse, EditorMessageKey> = {
  residential: "cityEditor.messages.massingResidential",
  retail: "cityEditor.messages.massingRetail",
  craft: "cityEditor.messages.massingCraft",
  storage: "cityEditor.messages.massingStorage",
  stable: "cityEditor.messages.massingStable",
  civic: "cityEditor.messages.massingCivic",
  religious: "cityEditor.messages.massingReligious",
  military: "cityEditor.messages.massingMilitary",
  service: "cityEditor.messages.massingService"
};

/** A structure's kind, material, height and elevations; `datumMeters` is the height the view draws at zero. */
export function structureReadout(
  kind: StructureKind,
  material: StructureMaterial,
  bounds: THREE.Box3,
  datumMeters: number
): string {
  return `${editorText("cityEditor.messages.structureReadout", {
    value0: editorText(STRUCTURE_KEY[kind]),
    value1: editorText(STRUCTURE_MATERIAL[material]),
    value2: (bounds.max.y - bounds.min.y).toFixed(1)
  })}\n${editorText("cityEditor.messages.structureElevationReadout", {
    value0: (bounds.min.y + datumMeters).toFixed(1),
    value1: (bounds.max.y + datumMeters).toFixed(1)
  })}`;
}

/** A house's storeys, walls, roof and the use of its floors. */
export function lotReadout(mass: BuildingMassing): string {
  return `${editorText("cityEditor.messages.massingReadout", {
    value0: mass.storeys,
    value1: editorText(WALL_KEY[mass.wall]),
    value2: `${editorText(FORM_KEY[mass.roof.form])} · ${editorText(ROOF_KEY[mass.roof.material])}`,
    value3: mass.eaveHeightMeters.toFixed(1)
  })}\n${mass.floors.map(floor => editorText(USE_KEY[floor.use])).join(" / ")}`;
}

/** A bridge's name and length along its axis. */
export function bridgeReadout(bridge: { name: string; points: readonly Point[] }): string {
  const length = bridge.points.reduce(
    (sum, p, i) => (i ? sum + Math.hypot(p[0] - bridge.points[i - 1][0], p[1] - bridge.points[i - 1][1]) : 0),
    0
  );
  return `${bridge.name}\n${editorText(STRUCTURE_KEY.bridge)} · ${length.toFixed(1)} m`;
}
