import * as THREE from "three";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { cherryGroves } from "@/city-editor/generators/vegetationRegions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { createCropFields } from "@/city3d/three/cropFields";
import { type CropHabit, cropHabit, type FieldKind, SPRING_CROPS } from "@/city3d/three/cropPeriod";
import type { CropFurlong } from "@/city3d/three/cropStrips";
import { createForestFloor } from "@/city3d/three/forestFloor";
import type { GroundCover } from "@/city3d/three/forestGroundTexture";
import { createTownForest, type Forest3dQuality } from "@/city3d/three/forestMeshes";
import { insideAny } from "@/city3d/three/headlandPlan";
import { dryMonth } from "@/city3d/three/japaneseFields";
import { createTownOpenSpaces } from "@/city3d/three/openSpaceMeshes";
import { paddyCrop } from "@/city3d/three/paddyPlan";
import { fallowGreenness } from "@/city3d/three/springCrops";
import {
  ARABLE_ELEVATION_METERS,
  ARABLE_ROLE,
  FURLONG_ELEVATION_METERS,
  FURLONG_ROLES,
  MEADOW_ROLE,
  TRODDEN_ROLE
} from "../groundUseSurfaces";
import { createVectorLandscapeTrees } from "../landscapeTrees";
import type { VectorRenderData } from "../renderDataTypes";
import { forestSceneDocument, woodlandSpecies } from "./forestScene";
import type { GroundPaint } from "./ground";
import { addPaddies, paddyStates } from "./paddyLayers";
import { groundOffsetUnits, RELIEF_LIFT_METERS, type SceneContext, type VectorSceneLayer } from "./sceneContext";

/** The single trees of the landscape, but for those of the cemeteries: the open spaces draw them with their own tiers. */
export function addLandscapeTrees(ctx: SceneContext): void {
  const { data, datum, season, outskirtsLod, onPartsLoaded, layer } = ctx;
  if (data.landscapeTrees?.length)
    layer("landscape-trees", [data.landscapeTrees, data.openSpaces, season, outskirtsLod], () => {
      const drawn = new Set(data.openSpaces?.sites.map(site => site.point.join()));
      const single = data.landscapeTrees!.filter(tree => !drawn.has(tree.point.join()));
      const trees = createVectorLandscapeTrees(single, data.center, datum, season, onPartsLoaded, outskirtsLod);
      return {
        object: trees.group,
        dispose: () => trees.dispose(),
        cameraUpdate: (camera, height) => ({ changed: trees.update(camera, height), pending: false })
      };
    });
}

type Tint = readonly [number, number, number];
/**
 * Tints of neighbouring holders' crops, linear multipliers on the crop's pictures: ripe gold, paler and browner straw.
 * They carry the pictures towards the pale gold a ripe field has from the air, beside the plan's colours. The spring
 * corn's are paler and greener, and the ploughed soil's follow how long it has lain dry.
 */
const TINTS: Readonly<Record<FieldKind, readonly Tint[]>> = {
  wheat: [
    [1.12, 1.24, 1.4],
    [1.22, 1.33, 1.56],
    [1.04, 1.13, 1.22],
    [1.17, 1.22, 1.26],
    [1.1, 1.2, 1.46]
  ],
  barley: [
    [1.18, 1.17, 1.14],
    [1.26, 1.26, 1.26],
    [1.1, 1.08, 1.0],
    [1.22, 1.19, 1.1],
    [1.14, 1.15, 1.16]
  ],
  oats: [
    [1.28, 1.18, 0.98],
    [1.36, 1.27, 1.12],
    [1.18, 1.13, 0.88],
    [1.32, 1.2, 0.94],
    [1.24, 1.18, 1.02]
  ],
  beans: [
    [1.2, 1.18, 1.1],
    [1.32, 1.26, 1.12],
    [1.12, 1.15, 1.1],
    [1.36, 1.24, 1.0],
    [1.2, 1.22, 1.18]
  ],
  rice: [
    [1.0, 1.0, 1.0],
    [1.1, 1.08, 1.04],
    [0.94, 0.9, 0.84],
    [1.06, 1.0, 0.9],
    [1.0, 1.05, 1.0]
  ],
  greenrice: [
    [1.2, 0.92, 1.3],
    [1.34, 0.98, 1.4],
    [1.08, 0.86, 1.2],
    [1.3, 0.92, 1.15],
    [1.14, 0.95, 1.5]
  ],
  fallow: [
    [1.0, 1.0, 1.0],
    [1.14, 1.15, 1.16],
    [0.9, 0.89, 0.88],
    [1.08, 1.05, 1.0],
    [1.02, 1.05, 1.1]
  ],
  headland: [[1, 1, 1]],
  meadow: [[1, 1, 1]],
  trodden: [[1, 1, 1]]
};

/** The strips of one bundle together again, whatever a European holder would have sown on each. */
function joinedBundles(lists: readonly (readonly CropFurlong[])[]): CropFurlong[] {
  const bundles = new Map<string, CropFurlong>();
  for (const furlong of lists.flat()) {
    const known = bundles.get(furlong.id);
    bundles.set(furlong.id, known ? { ...known, strips: [...known.strips, ...furlong.strips] } : furlong);
  }
  return [...bundles.values()];
}

/**
 * The open fields in 3D (docs/plan/ce-meshless-crop-fields.md): wheat, each spring crop, the fallow and the headlands' grass,
 * one layer each. In the winter no corn stands: its strips are ground like any other (`groundLooks.ts`). Returns the roles
 * of the flat surfaces it takes the place of, and what hides them under those that are drawn.
 */
export function addOpenFields(ctx: SceneContext): { roles: ReadonlySet<string>; cover: () => void } {
  const { data, datum, group, onRelief, onPartsLoaded, drawsOn, layer } = ctx,
    covers: { roles: string[]; cover: NonNullable<VectorSceneLayer["cover"]> }[] = [],
    fields = data.openFields,
    ploughed = [data.wheat ?? [], ...SPRING_CROPS.map(crop => fields?.spring[crop] ?? []), fields?.fallow ?? []].flat();
  // Sorted out once for all the crops, and only when one of them is laid.
  let sorted: ReturnType<typeof insideAny> | undefined;
  const onPloughed = (x: number, y: number) => {
    sorted ??= insideAny(ploughed.flatMap(f => f.strips));
    return sorted(x, y);
  };
  if (!drawsOn) return { roles: new Set(), cover: () => {} };
  const standing = ctx.unpainted || ctx.winter < 1;
  const add = (
    kind: FieldKind,
    furlongs: readonly CropFurlong[],
    roles: string[],
    habit?: CropHabit,
    arable?: readonly VectorPolygon[],
    {
      key = kind,
      tint = [1, 1, 1],
      paddy = false
    }: {
      key?: string;
      tint?: Tint /** On the beds of the paddies, which have a ground of their own. */;
      paddy?: boolean;
    } = {}
  ) => {
    const tints = TINTS[kind].map((own): Tint => [own[0] * tint[0], own[1] * tint[1], own[2] * tint[2]]),
      { cover, setWinter } = layer(key, [furlongs, habit, arable, fields, tint, onRelief ? data.revision : 0], () => {
        const made = createCropFields(kind, furlongs, {
          tintOf: strip => tints[(strip * 7 + ((strip * strip) % 5)) % tints.length],
          // On the ground surfaces it stands among, which would cover its soil otherwise.
          heightAt: onRelief && (point => onRelief.heightAt(point) + RELIEF_LIFT_METERS),
          groundOffset: onRelief ? groundOffsetUnits(arable ? ARABLE_ELEVATION_METERS : FURLONG_ELEVATION_METERS) : 0,
          origin: data.center,
          datum,
          habit,
          weediness: fallowGreenness,
          floorless: paddy,
          arable,
          ploughed: onPloughed,
          turns: ctx.fieldTurns,
          onLoaded: onPartsLoaded
        });
        return {
          object: made.group,
          dispose: () => made.dispose(),
          cameraUpdate: camera => made.update(camera),
          cover: flat => made.cover(flat),
          setWinter: share => made.setWinter(share)
        };
      });
    setWinter?.(ctx.winter);
    if (cover) covers.push({ roles, cover });
  };
  const month = ctx.japaneseMonth;
  if (month && !ctx.unpainted) {
    for (const [course, own] of [
      ["winter", data.wheat ?? []],
      ["spring", joinedBundles(Object.values(fields?.spring ?? {}))]
    ] as const) {
      const { crop } = dryMonth(month, course);
      if (crop && own.length)
        add(crop.kind, own, [FURLONG_ROLES[course]], crop.habit, undefined, { key: `dry-${course}`, tint: crop.tint });
    }
    const states = paddyStates(ctx, month);
    addPaddies(ctx, states);
    for (const { key, month: state, bundles } of states)
      if (state.crop)
        add(state.crop.kind, bundles.map(paddyCrop), [], state.crop.habit, undefined, {
          key: `${key}-rice`,
          tint: state.crop.tint,
          paddy: true
        });
    if (states.length)
      covers.push({
        roles: [FURLONG_ROLES.paddy],
        cover: flat => {
          for (const object of flat) object.visible = false;
        }
      });
  } else if (data.wheat?.length && standing)
    add("wheat", data.wheat, [FURLONG_ROLES.winter], cropHabit("wheat", data.wallPeriod));
  if (fields) {
    const { spring, fallow, arable } = fields;
    for (const crop of SPRING_CROPS)
      if (spring[crop] && standing && (!month || ctx.unpainted))
        add(crop, spring[crop], [FURLONG_ROLES.spring], cropHabit(crop, data.wallPeriod));
    if (fallow.length) add("fallow", fallow, [FURLONG_ROLES.fallow]);
    add("headland", ploughed, [ARABLE_ROLE], undefined, arable);
  }
  if (data.grassland) {
    const { meadow, trodden } = data.grassland;
    if (meadow.length) add("meadow", [], [MEADOW_ROLE], undefined, meadow);
    if (trodden.length) add("trodden", [], [TRODDEN_ROLE], undefined, trodden);
  }
  return {
    roles: new Set(covers.flatMap(({ roles }) => roles)),
    cover: () => {
      for (const { roles, cover } of covers) cover(group.children.filter(c => roles.includes(c.userData.pieceRole)));
    }
  };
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

/** The woodland's own floors on level ground. */
const flatFloors = (forest: THREE.Object3D) => {
  const floors: THREE.Object3D[] = [];
  forest.traverse(o => {
    if (o.name.startsWith("forest-floor-")) floors.push(o);
  });
  return floors;
};

/** The textured floor under the woodland, with its boulders and undergrowth: a layer of its own, kept from month to month. */
function addForestFloor(
  { data, datum, season, onRelief, onPartsLoaded, layer }: SceneContext,
  forest: NonNullable<VectorRenderData["forest"]>,
  meshes: readonly THREE.Object3D[],
  painted: boolean,
  land: GroundCover | undefined
): void {
  if (!woodlandSpecies(forest).length) return;
  const { cover, setSeason } = layer("forest-floor", [forest, data.extentMeters, onRelief ? data.revision : 0], () => {
    const floor = createForestFloor({
        regions: forest.regions,
        density: forest.density,
        species: woodlandSpecies(forest),
        groves: cherryGroves({ ...forest.climate, seed: forest.seed }),
        season,
        seed: forest.seed,
        center: data.center,
        extentMeters: data.extentMeters,
        heightAt: onRelief?.heightAt,
        onLoaded: onPartsLoaded
      }),
      holder = new THREE.Group();
    holder.position.set(-data.center[0], -datum, data.center[1]);
    holder.add(floor.group);
    return {
      object: holder,
      dispose: () => floor.dispose(),
      cameraUpdate: camera => floor.update(camera),
      cover: (flat, around) => floor.cover(flat, painted, around),
      setSeason: next => floor.setSeason(next)
    };
  });
  setSeason?.(season);
  cover?.(meshes, land);
}

/**
 * Woodland as the mesh editor's forest (P2d-6): floor, far crowns and near trees by the camera, in the town's climate and
 * the settings' density. Its flat surface stays in the 2D plan only; the relief's `ground` shows its floor. Returns the switch of its detail.
 */
export function addForest(
  ctx: SceneContext,
  { ground, forestCover, land }: GroundPaint
): VectorSceneLayer["setQuality"] {
  const { data, datum, season, outskirtsLod, onRelief, onPartsLoaded, drawsOn, layer } = ctx;
  if (!data.forest || !drawsOn) return undefined;
  const { object, setQuality } = layer(
    "forest",
    [data.forest, season, outskirtsLod, onRelief ? data.revision : 0, forestCover],
    () => {
      const f = data.forest!,
        forestDocument = forestSceneDocument(f),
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
  addForestFloor(ctx, data.forest, forestCover ? [ground] : flatFloors(object), forestCover, land);
  if (ctx.forestQuality) setQuality?.(ctx.forestQuality);
  return setQuality;
}
