import * as THREE from "three";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import type { CityDocument } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import { createTownForest, type Forest3dQuality } from "@/city3d/three/forestMeshes";
import { createTownOpenSpaces } from "@/city3d/three/openSpaceMeshes";
import { createWheatFields, type WheatFields } from "@/city3d/three/wheatFields";
import { wheatHabit } from "@/city3d/three/wheatPeriod";
import { FURLONG_ELEVATION_METERS, WINTER_FURLONG_ROLE } from "../groundUseSurfaces";
import { createVectorLandscapeTrees } from "../landscapeTrees";
import { groundOffsetUnits, type SceneContext, type VectorSceneLayer } from "./sceneContext";

/** The single trees of the landscape. */
export function addLandscapeTrees(ctx: SceneContext): void {
  const { data, datum, season, layer } = ctx;
  if (data.landscapeTrees?.length)
    layer("landscape-trees", [data.landscapeTrees, season], () => {
      const trees = createVectorLandscapeTrees(data.landscapeTrees!, data.center, datum, season);
      return { object: trees.group, dispose: () => trees.dispose() };
    });
}

/**
 * Tints of neighbouring holders' wheat, linear multipliers on the crop's pictures: ripe gold, paler and browner straw.
 * They carry the pictures towards the pale gold a ripe field has from the air, beside the plan's colours.
 */
const WHEAT_TINTS = [
  [1.12, 1.24, 1.4],
  [1.22, 1.33, 1.56],
  [1.04, 1.13, 1.22],
  [1.17, 1.22, 1.26],
  [1.1, 1.2, 1.46]
] as const;

/** Standing wheat on the field in winter corn. Returns what hides the flat strips, once they are drawn. */
export function addWheat(ctx: SceneContext): (() => void) | undefined {
  const { data, datum, group, onRelief, onPartsLoaded, drawsOn, layer } = ctx;
  if (!data.wheat?.length || !drawsOn) return undefined;
  const habit = wheatHabit(data.wallPeriod);
  const { cover } = layer("wheat", [data.wheat, habit, onRelief ? data.revision : 0], () => {
    const fields: WheatFields = createWheatFields(data.wheat!, {
      tintOf: strip => WHEAT_TINTS[(strip * 7 + ((strip * strip) % 5)) % WHEAT_TINTS.length],
      heightAt: onRelief?.heightAt,
      groundOffset: onRelief ? groundOffsetUnits(FURLONG_ELEVATION_METERS) : 0,
      origin: data.center,
      datum,
      habit,
      onLoaded: onPartsLoaded
    });
    return {
      object: fields.group,
      dispose: () => fields.dispose(),
      cameraUpdate: camera => fields.update(camera),
      cover: flat => fields.cover(flat)
    };
  });
  return () => cover?.(group.children.filter(child => child.userData.pieceRole === WINTER_FURLONG_ROLE));
}

/** Cemeteries' graves, markers, chapels, walls and trees (P2d-5). */
export function addOpenSpaces(ctx: SceneContext): void {
  const { data, datum, season, outskirtsLod, onRelief, onPartsLoaded, drawsOn, layer } = ctx;
  if (data.openSpaces && drawsOn)
    layer("open-spaces", [data.openSpaces, season, outskirtsLod, onRelief ? data.revision : 0], () => {
      const spaces = createTownOpenSpaces(data.openSpaces!, onRelief, outskirtsLod, season, onPartsLoaded),
        holder = new THREE.Group();
      holder.position.set(-data.center[0], -datum, data.center[1]);
      holder.userData = {
        kind: "feature",
        featureKind: "cemetery",
        representation: "bv-open-space"
      };
      holder.add(spaces.group);
      return {
        object: holder,
        dispose: () => spaces.dispose(),
        cameraUpdate: (camera, height) => ({
          changed: spaces.update(camera, height),
          pending: false
        }),
        bvKinds: ["cemetery"]
      };
    });
}

/**
 * Woodland as the mesh editor's forest (P2d-6): floor, far crowns and near trees by the camera, in the town's climate and
 * the settings' density. Its flat surface stays in the 2D plan only. Returns the switch of its detail.
 */
export function addForest(ctx: SceneContext, forestCover: boolean): VectorSceneLayer["setQuality"] {
  const { data, datum, season, outskirtsLod, onRelief, onPartsLoaded, drawsOn, layer } = ctx;
  if (!data.forest || !drawsOn) return undefined;
  const { setQuality } = layer(
    "forest",
    [data.forest, season, outskirtsLod, onRelief ? data.revision : 0, forestCover],
    () => {
      const f = data.forest!,
        forestDocument = {
          format: "vector-forest",
          generationSeed: f.seed,
          forestSettings: { density: f.density },
          ...(f.climate.biome ? { biome: f.climate.biome } : {}),
          buildingAppearanceContext: {
            temperatureC: f.climate.temperatureC
          },
          fabric: {
            generation: {
              settings: {
                descriptor: {
                  climate: { biomeKey: f.climate.climateBiomeKey }
                }
              }
            }
          }
        } as unknown as CityDocument,
        regions = f.regions.map((r, i) => {
          const xs = r.outer.map(p => p[0]),
            ys = r.outer.map(p => p[1]);
          return {
            id: `environment:forest:${i}`,
            outer: r.outer as Point[],
            holes: r.holes as Point[][],
            sourceFaceIds: [],
            areaM2: regionArea(r),
            bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [
              number,
              number,
              number,
              number
            ]
          };
        }),
        forest = createTownForest(
          forestDocument,
          {
            regions,
            forestFaceIds: [],
            areaM2: regions.reduce((n, r) => n + r.areaM2, 0),
            protectedFarmCount: 0,
            protectedFarmAreaM2: 0
          },
          onRelief,
          // The forest has its own quality in the mesh editor, automatic by default.
          ctx.forestQuality ?? "standard",
          outskirtsLod,
          season,
          forestCover,
          onPartsLoaded
        ),
        holder = new THREE.Group();
      holder.position.set(-data.center[0], -datum, data.center[1]);
      holder.userData = {
        id: "environment:forest",
        kind: "feature",
        featureKind: "forest",
        representation: "bv-forest"
      };
      holder.add(forest.group);
      return {
        object: holder,
        dispose: () => forest.dispose(),
        cameraUpdate: (camera, height) => ({
          changed: !!forest.update(camera, height),
          pending: false
        }),
        setQuality: (next: Forest3dQuality) => forest.setQuality(next),
        bvKinds: ["forest"]
      };
    }
  );
  if (ctx.forestQuality) setQuality?.(ctx.forestQuality);
  return setQuality;
}
