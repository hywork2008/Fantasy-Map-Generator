import * as THREE from "three";
import { opusWorkhomeModel } from "@/buildings/medieval/opusWorkhomeProfiles";
import { type StreetHouseExterior, streetHouseEnvelope } from "@/buildings/medieval/streetHouses";
import { placeableObject } from "@/buildings/placeableObjects";
import { placementDefinition, placementFootprint } from "@/buildings/placementModels";
import { vectorTownCulture } from "@/city-editor/generators/vector/generation/housingCulture";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import type { CityElement } from "@/city-editor/types/document";
import type { BvDefinition } from "@/city3d/three/bvInstances";
import { createTownObjects } from "@/city3d/three/objectMeshes";
import type { VectorRenderSurface } from "../renderDataTypes";
import { placedStreetHouseSides, type streetHouseSideNeighbours } from "../streetHouseSides";
import type { ObjectMarker, SceneBuildings } from "./sceneBuildings";
import type { SceneContext } from "./sceneContext";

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
    recultured = !!front && front.culture !== p.exterior?.culture,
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
  return definition && footprint ? { definition, footprint, level, workhome, recultured } : undefined;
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

/** Model heights of a scene by definition, measured once; the measured model goes on to the prototype cache's bake. */
export type ModelHeights = Map<string, number>;

function measuredHeight(ctx: SceneContext, modelHeights: ModelHeights, definition: BvDefinition): number {
  const known = modelHeights.get(definition.id);
  if (known !== undefined) return known;
  const model = definition.create(),
    bounds = new THREE.Box3().setFromObject(model.group, true),
    height = bounds.max.y - bounds.min.y;
  modelHeights.set(definition.id, height);
  // The objects layer bakes this same model rather than building it a second time.
  ctx.prototypes.offer(definition, model);
  return height;
}

/**
 * Has the object layer draw a building's authored model, if its envelope still matches the adopted footprint. The
 * footprint is the authority: any other building keeps its massing, and is named in the warnings.
 */
export function placeBuildingModel(
  ctx: SceneContext,
  surface: VectorRenderSurface,
  p: Placement,
  buildings: SceneBuildings,
  modelHeights: ModelHeights,
  sideNeighbours: SideNeighbours
): boolean {
  const { datum, warnings } = ctx;
  const placed = placedModel(ctx, p, surface.elevationMeters, sideNeighbours);
  if (!placed) return false;
  const { definition, footprint, level, workhome, recultured } = placed;
  const angle = (p.facingDegrees * Math.PI) / 180;
  // Pieces laid by the mesh editor's own rules (market stalls, the civic church) are its models: they stand
  // at their position and facing even where the saved plot is the layout's, not the catalogue envelope (P2d-4).
  const laid = p.display?.provenance === "copied" && !p.building;
  if (!laid && !fillsFootprint(surface, p, angle, footprint)) return false;
  const modelHeight = measuredHeight(ctx, modelHeights, definition);
  // A laid piece's display height is the plan's estimate; the model is the authority.
  const savedHeight = laid || recultured ? undefined : (p.building?.heightMeters ?? p.display?.heightMeters);
  if (savedHeight !== undefined && Math.abs(modelHeight - savedHeight) > 0.01) {
    warnings.push(`model-height-mismatch:${p.id}`);
    return false;
  }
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
    height: modelHeight
  });
  if (savedHeight === undefined && !laid) warnings.push(`height-unverified:${p.id}`);
  return true;
}

/** The catalogue placements, instanced by model, market stalls by the camera. */
export function addObjects(ctx: SceneContext, { objectItems, objectHeights }: SceneBuildings): void {
  const { data, datum, prototypes, layer } = ctx;
  if (objectItems.length)
    layer("objects", [objectItems, [...objectHeights]], () => {
      const heights = new Map(objectItems.map(item => [item.point!.join(","), objectHeights.get(item.id)! - datum])),
        objects = createTownObjects(objectItems, point => heights.get(point.join(",")) ?? 0, prototypes, {
          lod: true
        }),
        holder = new THREE.Group(),
        modelOf = new Map(objectItems.map(item => [item.id, item.objectType!]));
      holder.position.set(-data.center[0], 0, data.center[1]);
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
      return {
        object: holder,
        dispose: () => objects.dispose(),
        cameraUpdate: (camera, height) => ({
          changed: objects.update(camera, height),
          pending: false
        }),
        resolve: hit => objects.resolve(hit)?.id
      };
    });
}

/**
 * Each placement keeps an owner node with its id: an invisible envelope that the pick ray and the selection outline
 * find, while the instanced models draw it.
 */
export function addObjectMarkers({ data, group, disposers }: SceneContext, objectMarkers: ObjectMarker[]): void {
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
    envelope.scale.set(m.width, m.height, m.depth);
    envelope.position.y = m.height / 2;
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
