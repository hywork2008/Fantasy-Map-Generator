import * as THREE from "three";
import { BANK_ROLE } from "../earthBanks";
import type { VectorRenderData, VectorRenderSurface } from "../renderDataTypes";
import { markCover } from "./groundCovers";
import { bankLook } from "./groundLooks";
import { RELIEF_LIFT_METERS, type SceneContext } from "./sceneContext";

/** Whether a surface is the plan of a bank that `addEarthBanks` raises. */
export const isRaisedBank = ({ pieceRole }: VectorRenderSurface, data: VectorRenderData): boolean =>
  pieceRole === BANK_ROLE && !!data.earthBanks?.length;

/** One skin over all the cross-sections, its creases rounded by the normals shared along them. */
function skin(
  banks: NonNullable<VectorRenderData["earthBanks"]>,
  [cx, cy]: readonly number[],
  datum: number
): THREE.BufferGeometry {
  const positions: number[] = [],
    index: number[] = [];
  for (const { sections } of banks) {
    const first = positions.length / 3,
      across = sections[0].length;
    for (const section of sections) for (const [x, y, h] of section) positions.push(x - cx, h - datum, cy - y);
    for (let i = 0; i + 1 < sections.length; i++)
      for (let j = 0; j + 1 < across; j++) {
        const a = first + i * across + j,
          b = a + across;
        index.push(a, b, b + 1, a, b + 1, a + 1);
      }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The grassy banks along a Japanese town's moat (docs/plan/ce-meshless-japanese-plot-patterns.md §5.8). */
export function addEarthBanks(ctx: SceneContext): void {
  const { data, datum, onRelief, ground, covers, layer } = ctx,
    banks = data.earthBanks;
  if (!banks?.length) return;
  const look = ground?.index(bankLook(ground.land, ground.winter));
  layer("earth-banks", [banks, look], () => {
    const geometry = skin(banks, data.center, datum),
      own = look === undefined ? new THREE.MeshStandardMaterial({ color: "#8f9365", roughness: 0.95 }) : undefined;
    if (look !== undefined) markCover(geometry, look);
    const mesh = new THREE.Mesh(geometry, own ?? covers.material("soil"));
    mesh.name = "ce-earth-banks";
    mesh.position.y = onRelief ? RELIEF_LIFT_METERS : 0;
    mesh.receiveShadow = true;
    mesh.userData = { kind: "feature", featureKind: "burgage", representation: "earth-bank" };
    return {
      object: mesh,
      dispose: () => {
        geometry.dispose();
        own?.dispose();
      }
    };
  });
}
