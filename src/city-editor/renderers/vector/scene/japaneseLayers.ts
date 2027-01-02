import * as THREE from "three";
import { fortificationPartsAvailable } from "@/city3d/three/fortificationAssets";
import {
  createJapaneseTownModels,
  type JapaneseTownModels,
  type JapaneseTownSite,
  japaneseTownPartsLoaded,
  loadJapaneseTownParts
} from "@/city3d/three/japaneseTownMeshes";
import type { RackPlace } from "@/city3d/three/paddyPlan";
import { GATE_ROLE } from "../earthBanks";
import { PRIVY_ROLE } from "../privies";
import type { VectorRenderData } from "../renderDataTypes";
import { WAYSIDE_ROLE } from "../waysides";
import type { MassingHouse } from "./sceneBuildings";
import { RELIEF_LIFT_METERS, type SceneContext, type VectorSceneLayer } from "./sceneContext";

type Layer = Omit<VectorSceneLayer, "stamp">;

/** The buildings of a Japanese town as their Blender-built models (docs/plan/ce-japanese-town-models.md); their massing
 * stands for them until the models have loaded. */
export function addJapaneseHouses(ctx: SceneContext, houses: readonly MassingHouse[], massing: () => Layer): void {
  ctx.layer("japanese-houses", [houses, ctx.urbanLod], () =>
    townModels(
      ctx,
      houses.flatMap(house => house.models ?? []),
      { kind: "building", buildingKind: "housing", representation: "japanese-town" },
      massing
    )
  );
}

/** The street wells of a Japanese town, each under its little roof. */
export function addJapaneseWells(ctx: SceneContext, wells: NonNullable<VectorRenderData["wells"]>): void {
  ctx.layer("japanese-wells", [wells, ctx.urbanLod], () => {
    const { resolve: _, ...layer } = townModels(
      ctx,
      wells.map(({ id, point, elevationMeters }) => ({
        id,
        part: "jp.well",
        center: point,
        angle: 0,
        scale: [1, 1, 1],
        elevation: elevationMeters - ctx.datum,
        shade: 1
      })),
      { kind: "feature", featureKind: "well", representation: "japanese-well" }
    );
    return layer;
  });
}

/** The plans of a capital's walls, fences and gates, of the hedges and banks round plots, and of the
 * privies in them, which their models stand for (`capitalWalls`, `plotEnclosures`, `cellPrivies`). */
export const STREET_WALL_ROLES: ReadonlySet<string> = new Set([
  "street-wall",
  "street-gate",
  GATE_ROLE,
  "plot-fence",
  "plot-hedge",
  "plot-earth-wall",
  PRIVY_ROLE,
  WAYSIDE_ROLE
]);
export const drawsStreetWalls = (data: VectorRenderData): boolean =>
  !!data.streetWalls?.length && fortificationPartsAvailable();

/** The walls, fences and gates of a capital's blocks, and the hedges round plots. */
export function addJapaneseWalls(ctx: SceneContext, walls: NonNullable<VectorRenderData["streetWalls"]>): void {
  ctx.layer("japanese-walls", [walls, ctx.urbanLod], () => {
    const { resolve: _, ...layer } = townModels(
      ctx,
      walls.map(({ model, elevationMeters, slope }, i) => ({
        ...model,
        id: `street-wall:${i}`,
        elevation: elevationMeters - ctx.datum,
        slope
      })),
      { kind: "feature", featureKind: "burgage", representation: "japanese-street-wall" }
    );
    return layer;
  });
}

/** The model's colours, held below 1 in its file, are this much lighter (assets-src/japanese-town/fields.py). */
const RACK_LIGHT = 2.3;

/** The racks the reaped rice dries on, in the paddies. */
export function addRiceRacks(ctx: SceneContext, racks: readonly RackPlace[]): void {
  if (!racks.length) return;
  // The paddies' levels are over the lifted surfaces already.
  const lift = ctx.onRelief ? RELIEF_LIFT_METERS : 0;
  ctx.layer("rice-racks", [racks, ctx.outskirtsLod], () => {
    const { resolve: _, ...layer } = townModels(
      ctx,
      racks.map(({ center, angle, level }, i) => ({
        id: `rice-rack:${i}`,
        part: "jp.rice-rack",
        center,
        // A rack looks the same from both sides, but for its sheaves.
        angle: angle + (i % 2 ? Math.PI : 0),
        scale: [1, 0.96 + 0.08 * ((i * 0.618) % 1), 1],
        elevation: level - ctx.datum - lift,
        shade: RACK_LIGHT * (0.92 + 0.16 * ((i * 0.381966) % 1))
      })),
      { kind: "feature", featureKind: "farm", representation: "japanese-rice-rack" }
    );
    return layer;
  });
}

function townModels(
  { data, quality, urbanLod, onRelief, onPartsLoaded }: SceneContext,
  sites: readonly JapaneseTownSite[],
  userData: Record<string, string>,
  standInFor?: () => Layer
): Layer {
  const holder = new THREE.Group();
  let models: JapaneseTownModels | undefined,
    standIn: Layer | undefined,
    disposed = false,
    /** Whether the models came after the scene was lit. */
    late = false;
  const show = () => {
    models = createJapaneseTownModels(sites, { simplify: urbanLod, finest: quality === "low" ? 1 : 0 });
    // On relief the ground surfaces ride over the ground: the floors rise with them.
    models.group.position.set(-data.center[0], onRelief ? RELIEF_LIFT_METERS : 0, data.center[1]);
    for (const mesh of models.pickables) mesh.userData = userData;
    holder.add(models.group);
  };
  if (japaneseTownPartsLoaded(sites)) show();
  else {
    standIn = standInFor?.();
    if (standIn) holder.add(standIn.object);
    loadJapaneseTownParts(sites).then(
      () => {
        if (disposed) return;
        standIn?.object.removeFromParent();
        standIn?.dispose();
        standIn = undefined;
        show();
        late = true;
        onPartsLoaded?.();
      },
      error => console.warn("Japanese town parts:", error)
    );
  }
  return {
    object: holder,
    dispose: () => {
      disposed = true;
      standIn?.dispose();
      models?.dispose();
      holder.clear();
    },
    cameraUpdate: (camera, height) => {
      if (!models) return standIn?.cameraUpdate?.(camera, height) ?? { changed: false, pending: false };
      const changed = models.update(camera),
        laid = late ? holder : undefined;
      late = false;
      return { changed: changed || !!laid, pending: false, detailedHouses: models.detailed, laid };
    },
    resolve: hit => models?.resolve(hit)?.id ?? standIn?.resolve?.(hit)
  };
}
