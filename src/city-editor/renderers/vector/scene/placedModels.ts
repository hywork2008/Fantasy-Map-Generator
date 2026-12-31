import * as THREE from "three";
import { opusWorkhomeModel } from "@/buildings/medieval/opusWorkhomeProfiles";
import { type StreetHouseExterior, streetHouseEnvelope } from "@/buildings/medieval/streetHouses";
import { placeableObject } from "@/buildings/placeableObjects";
import { placementDefinition, placementFootprint, placementHeight } from "@/buildings/placementModels";
import { vectorTownCulture } from "@/city-editor/generators/vector/generation/housingCulture";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import type { CityElement } from "@/city-editor/types/document";
import type { BvDefinition } from "@/city3d/three/bvInstances";
import { createTownObjects, townObjectModels } from "@/city3d/three/objectMeshes";
import type { VectorRenderSurface } from "../renderDataTypes";
import { placedStreetHouseSides, type streetHouseSideNeighbours } from "../streetHouseSides";
import { layLater } from "./laterModels";
import type { ObjectMarker, SceneBuildings } from "./sceneBuildings";
import type { SceneContext } from "./sceneContext";

/** Stands for the height of a model until it is built, where the catalogue does not know it. */
const UNMEASURED_METERS = 6;

type Placement = NonNullable<VectorRenderSurface["placement"]>;

/** The buildings a street house's side walls may stand against (docs/plan/ce-workhome-exposed-sides.md §3.2). */
export type SideNeighbours = ReturnType<typeof streetHouseSideNeighbours>;

/** The plan box of a plot-fitted street house, rounded as measured footprints are. */
function workhomeFootprint(modelId: string, exterior: StreetHouseExterior) {
  const [width, depth] = streetHouseEnvelope(modelId, exterior);
  return {
    halfX: Math.fround(width / 2),
    halfZ: Math.fround(depth / 2),
    centerX: 0,
    centerZ: 0,
    groundY: 0
  };
}

function sameFootprint(a: { halfX: number; halfZ: number } | null, b: { halfX: number; halfZ: number } | null) {
  return !!a && !!b && Math.abs(a.halfX - b.halfX) < 0.005 && Math.abs(a.halfZ - b.halfZ) < 0.005;
}

/** The model a placement stands for at its display quality, with the plan box it must fill. */
function placedModel(ctx: SceneContext, p: Placement, elevationMeters: number, sideNeighbours: SideNeighbours) {
  const { data, placementQuality } = ctx;
  // Pieces laid by the generator draw at the viewer's quality; a hand-set placement keeps its own.
  const saved = p.appearance?.quality ?? "low",
    // A facility the generator placed (facility mode) was sized on its Low model; it draws at the viewer's
    // quality wherever that model keeps the same envelope, as the BV town-trade models do.
    generated =
      p.origin === "automatic" &&
      p.building?.kind === "facility" &&
      !p.appearance?.quality &&
      sameFootprint(placementFootprint(p.modelId, placementQuality), placementFootprint(p.modelId, saved)),
    level = p.display?.provenance === "copied" || generated ? placementQuality : saved,
    // A trade workhome draws its saved street front; one saved before it had one keeps its Codex study.
    // The housing culture is display-only: the town's current one replaces the culture saved at generation.
    front =
      p.exterior && data.wallProfile ? { ...p.exterior, culture: vectorTownCulture(data.wallProfile) } : p.exterior,
    // Side walls no neighbour hides are drawn as seen (docs/plan/ce-workhome-exposed-sides.md): display-only.
    sides = front && placedStreetHouseSides(p, front, elevationMeters, sideNeighbours),
    workhome =
      (front && sides ? { ...front, sides } : front) ?? (opusWorkhomeModel(p.modelId) ? ("codex" as const) : undefined),
    definition =
      placementDefinition(p.modelId, level, p.appearance?.palette, {
        activity: p.appearance?.activity,
        workhome
      }) ?? placeableObject(p.modelId),
    // A street house fitted to its plot (W4, W5b) stands on its own envelope, not its preset's.
    footprint = front?.widthMeters ? workhomeFootprint(p.modelId, front) : placementFootprint(p.modelId, level);
  return definition && footprint ? { definition, footprint, level, workhome } : undefined;
}

/** Whether the surface's plan is the `footprint` at the placement's position and facing. */
function fillsFootprint(
  surface: VectorRenderSurface,
  p: Placement,
  angle: number,
  footprint: { halfX: number; halfZ: number }
): boolean {
  const expected = footprint.halfX * 2 * (footprint.halfZ * 2),
    area = surface.polygons.reduce((n, r) => n + regionArea(r), 0),
    c = Math.cos(angle),
    s = Math.sin(angle),
    local = surface.polygons
      .flatMap(r => r.outer)
      .map(v => {
        const x = v[0] - p.position[0],
          y = v[1] - p.position[1];
        return [x * c + y * s, -x * s + y * c];
      }),
    width = Math.max(...local.map(p => p[0])) - Math.min(...local.map(p => p[0])),
    depth = Math.max(...local.map(p => p[1])) - Math.min(...local.map(p => p[1]));
  return (
    Math.abs(area - expected) < 0.01 &&
    Math.abs(width - footprint.halfX * 2) < 0.01 &&
    Math.abs(depth - footprint.halfZ * 2) < 0.01
  );
}

/** A model's height, measured once per view; the measured model goes on to the prototype cache's bake. Undefined while
 * the model is left for a later frame. */
function measuredHeight(ctx: SceneContext, definition: BvDefinition, modelId: string): number | undefined {
  const known = ctx.modelHeights.get(definition);
  if (known !== undefined) return known;
  // A placeable object is measured on its own model, not on the edition the objects layer bakes.
  if (ctx.modelsLater && !placeableObject(modelId)) return undefined;
  const model = definition.create(),
    bounds = new THREE.Box3().setFromObject(model.group, true),
    height = bounds.max.y - bounds.min.y;
  ctx.modelHeights.set(definition, height);
  // The objects layer bakes this same model rather than building it a second time.
  ctx.prototypes.offer(definition, model);
  return height;
}

/**
 * Has the object layer draw a building's authored model, if its envelope still matches the adopted footprint. The
 * footprint is the authority: any other building keeps its massing, and is named in the warnings. The height is the
 * model's own and is not compared with a saved one (docs/plan/ce-building-height-from-model.md).
 */
export function placeBuildingModel(
  ctx: SceneContext,
  surface: VectorRenderSurface,
  p: Placement,
  buildings: SceneBuildings,
  sideNeighbours: SideNeighbours
): boolean {
  const { datum } = ctx;
  const placed = placedModel(ctx, p, surface.elevationMeters, sideNeighbours);
  if (!placed) return false;
  const { definition, footprint, level, workhome } = placed;
  const angle = (p.facingDegrees * Math.PI) / 180;
  // Pieces laid by the mesh editor's own rules (market stalls, the civic church) are its models: they stand
  // at their position and facing even where the saved plot is the layout's, not the catalogue envelope (P2d-4).
  const laid = p.display?.provenance === "copied" && !p.building;
  if (!laid && !fillsFootprint(surface, p, angle, footprint)) return false;
  const modelHeight = measuredHeight(ctx, definition, p.modelId);
  buildings.objectItems.push({
    id: p.id,
    kind: "object",
    point: [p.position[0], p.position[1]],
    objectType: p.modelId,
    objectQuality: level,
    ...(p.appearance?.palette ? { objectPalette: p.appearance.palette } : {}),
    ...(p.appearance?.activity ? { objectMarketActivity: p.appearance.activity } : {}),
    ...(p.mirrored ? { objectMirrored: true } : {}),
    ...(workhome ? { objectWorkhome: workhome } : {}),
    rotation: angle,
    locked: false
  } as CityElement);
  buildings.objectHeights.set(p.id, surface.elevationMeters);
  buildings.objectMarkers.push({
    id: p.id,
    modelId: p.modelId,
    position: p.position,
    angle,
    elevation: surface.elevationMeters - datum,
    width: footprint.halfX * 2,
    depth: footprint.halfZ * 2,
    height: modelHeight ?? placementHeight(p.modelId, level) ?? UNMEASURED_METERS,
    ...(modelHeight === undefined ? { unmeasured: definition } : {})
  });
  return true;
}

/** Bakes the objects' models one by one, then has them placed together. */
function bakeAhead(ctx: SceneContext, items: readonly CityElement[], holder: THREE.Object3D, place: () => void) {
  const { prototypes, modelHeights, lateHeights } = ctx,
    models = townObjectModels(items, { lod: true }),
    leases: { release(): void }[] = [];
  const bake = ({ definition, plain }: (typeof models)[number]) => {
    const prototype = prototypes.acquire(definition);
    if (!prototype) return;
    leases.push(prototype);
    if (!modelHeights.has(plain)) lateHeights.setHeight(plain, prototype.bounds.max.y - prototype.bounds.min.y);
  };
  // The models the town before had are held at once, before its layer lets them go.
  const missing = models.filter(model => !prototypes.has(model.definition));
  for (const model of models) if (!missing.includes(model)) bake(model);
  const steps = function* () {
    for (const model of missing) {
      bake(model);
      yield;
    }
    place();
  };
  return layLater(ctx.fieldTurns, holder, steps(), () => {
    for (const lease of leases) lease.release();
  });
}

/** The catalogue placements, instanced by model, market stalls by the camera. */
export function addObjects(ctx: SceneContext, { objectItems, objectHeights }: SceneBuildings): void {
  const { data, datum, prototypes, layer } = ctx;
  if (objectItems.length)
    layer("objects", [objectItems, [...objectHeights]], () => {
      const heights = new Map(objectItems.map(item => [item.point!.join(","), objectHeights.get(item.id)! - datum])),
        holder = new THREE.Group(),
        modelOf = new Map(objectItems.map(item => [item.id, item.objectType!]));
      holder.position.set(-data.center[0], 0, data.center[1]);
      let objects: ReturnType<typeof createTownObjects> | undefined;
      const place = () => {
        objects = createTownObjects(objectItems, point => heights.get(point.join(",")) ?? 0, prototypes, {
          lod: true
        });
        holder.add(objects.group);
        // Each instanced batch is one model: keep the catalogue id on it for the scene's readers.
        for (const mesh of objects.pickables) {
          const site = objects.resolve({ object: mesh, instanceId: 0 });
          mesh.userData = {
            ...mesh.userData,
            representation: "bv-instances",
            modelId: site && modelOf.get(site.id)
          };
        }
      };
      let later: ReturnType<typeof layLater> | undefined;
      if (ctx.modelsLater) later = bakeAhead(ctx, objectItems, holder, place);
      else place();
      return {
        object: holder,
        dispose: () => {
          later?.cancel();
          objects?.dispose();
        },
        cameraUpdate: (camera, height) => {
          const laying = later?.cameraUpdate(camera, height);
          return {
            ...laying,
            changed: !!objects?.update(camera, height) || !!laying?.changed,
            pending: !!laying?.pending
          };
        },
        finish: () => later?.finish(),
        resolve: hit => objects?.resolve(hit)?.id
      };
    });
}

/**
 * Each placement keeps an owner node with its id: an invisible envelope that the pick ray and the selection outline
 * find, while the instanced models draw it.
 */
export function addObjectMarkers(ctx: SceneContext, objectMarkers: ObjectMarker[]): void {
  const { data, group, disposers } = ctx;
  if (!objectMarkers.length) return;
  const box = new THREE.BoxGeometry(1, 1, 1),
    hidden = new THREE.MeshBasicMaterial();
  disposers.push(() => {
    box.dispose();
    hidden.dispose();
  });
  for (const m of objectMarkers) {
    const owner = new THREE.Group(),
      envelope = new THREE.Mesh(box, hidden);
    const rise = (height: number) => {
      envelope.scale.set(m.width, height, m.depth);
      envelope.position.y = height / 2;
    };
    // The model may have been held for this scene since its height was asked for.
    rise((m.unmeasured && ctx.modelHeights.get(m.unmeasured)) ?? m.height);
    if (m.unmeasured && !ctx.modelHeights.has(m.unmeasured)) ctx.lateHeights.onHeight(m.unmeasured, rise);
    envelope.visible = false;
    owner.add(envelope);
    owner.position.set(m.position[0] - data.center[0], m.elevation, -m.position[1] + data.center[1]);
    owner.rotation.y = m.angle;
    owner.userData = {
      id: m.id,
      kind: "building",
      representation: "bv",
      modelId: m.modelId
    };
    group.add(owner);
  }
}
