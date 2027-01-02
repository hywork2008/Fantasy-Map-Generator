import * as THREE from "three";
import { monasteryContext } from "@/buildings/monasteries/monasteryComponents";
import { placementDefinition } from "@/buildings/placementModels";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import type { Point } from "@/city-editor/types/primitives";
import { LAND_Y, WATER_Y } from "@/city3d/core/waterGeometry";
import { createBvInstances } from "@/city3d/three/bvInstances";
import { createCastle, createWholeCastle } from "@/city3d/three/castleMeshes";
import { createFacilityLayer } from "@/city3d/three/facilityMeshes";
import { fortificationPartsAvailable } from "@/city3d/three/fortificationAssets";
import { townMonasterySteps } from "@/city3d/three/friaryMeshes";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { createTownWells } from "@/city3d/three/wellMeshes";
import type { VectorRenderSurface } from "../renderDataTypes";
import { addEarthBanks } from "./bankLayers";
import { addJapaneseWalls, addJapaneseWells, drawsStreetWalls } from "./japaneseLayers";
import { layLater } from "./laterModels";
import { RELIEF_LIFT_METERS, type SceneContext, type VectorSceneLayer } from "./sceneContext";
import { shape } from "./sceneGeometry";

/** The plain block shown while a show castle's model loads. */
const STAND_IN_METERS = 12;

/** Inns, guild halls and yards, windmills and gallows as the mesh editor's BV facilities (P2d-4). Their raised massing gives
 * way; ground pieces stay under the models. */
export function addFacilities(ctx: SceneContext): void {
  const { data, datum, quality, onRelief, drawsOn, prototypes, layer } = ctx;
  if (
    data.facilities &&
    (Object.values(data.facilities.aerial ?? {}).some(list => list?.length) ||
      data.facilities.watermills?.length ||
      data.facilities.leperHospitals?.length) &&
    drawsOn
  )
    layer("facilities", [data.facilities, onRelief ? data.revision : 0], () => {
      const facilities = createFacilityLayer(
          data.facilities!,
          prototypes,
          quality,
          onRelief,
          // A mill wheel turns in the river's water: on level ground a metre under the land (P9g-4).
          data.ground?.waterAt ?? (() => WATER_Y - LAND_Y)
        ),
        holder = new THREE.Group();
      holder.position.set(-data.center[0], -datum, data.center[1]);
      holder.userData = { kind: "feature", representation: "bv-facility" };
      holder.add(facilities.group);
      return {
        object: holder,
        dispose: () => facilities.dispose(),
        bvOwners: facilities.accepted.map(site => site.id)
      };
    });
}

/** Religious houses as the mesh editor's fitted friary assemblies (P2d-4). Their trees are among the landscape's. */
export function addMonasteries(ctx: SceneContext): void {
  const { data, datum, quality, onRelief, drawsOn, layer } = ctx;
  if (data.monasteries?.length && drawsOn)
    layer("monasteries", [data.monasteries, onRelief ? data.revision : 0], () => {
      const holder = new THREE.Group();
      let houses: CityStructureMeshes | undefined;
      const lay = function* () {
        houses = yield* townMonasterySteps(data.monasteries!, onRelief, quality, false);
        holder.add(houses.group);
      };
      holder.position.set(-data.center[0], -datum, data.center[1]);
      holder.userData = {
        kind: "feature",
        featureKind: "monastery",
        representation: "bv-monastery"
      };
      const later = ctx.modelsLater ? layLater(ctx.fieldTurns, holder, lay()) : undefined;
      if (!later) for (const _step of lay());
      return {
        object: holder,
        dispose: () => {
          later?.cancel();
          houses?.dispose();
        },
        cameraUpdate: later?.cameraUpdate,
        finish: later?.finish,
        bvKinds: ["monastery"]
      };
    });
}

/** Metres over the tops of the plain slabs a monastery's model lays (`monasteryPartFactories`). */
const OVER_MODEL_METERS = 0.012;

/** The precinct, the courts and the beds of the religious houses, over the plain slabs their models lay there. */
export function addMonasteryGround(ctx: SceneContext): void {
  const { data, datum, ground, onRelief, drawsOn, layer } = ctx;
  if (!ground || !data.monasteries?.length || !drawsOn) return;
  layer(
    "monastery-ground",
    [data.monasteries, ground.land, ground.winter, onRelief ? data.revision : 0],
    (): Omit<VectorSceneLayer, "stamp"> => {
      const holder = new THREE.Group();
      for (const house of data.monasteries!) {
        const { scale } = monasteryContext(house, 0, 0),
          floor = (onRelief?.foundationAt(house.precinct) ?? 0) - datum,
          lay = (id: string, pieceRole: string, ring: Point[], top: number) => {
            const surface: VectorRenderSurface = {
              id: `${house.id}:${id}`,
              kind: "feature",
              featureKind: "monastery",
              pieceRole,
              polygons: [{ outer: ring, holes: [] }],
              color: "",
              elevationMeters: 0,
              heightMeters: 0
            };
            const geometry = new THREE.ShapeGeometry(shape(surface.polygons[0], data.center)).rotateX(-Math.PI / 2);
            ground.add(surface, ring, geometry, floor + top + OVER_MODEL_METERS);
          };
        // On level ground the plan's own surface shows the precinct.
        if (onRelief) lay("precinct", "ground", house.precinct, 0);
        for (const [i, court] of house.courts.entries()) lay(`court:${i}`, court.kind, court.polygon, 0.04);
        for (const [i, bed] of house.beds.entries()) lay(`bed:${i}`, "garden", bed, 0.04 + 0.15 * scale);
      }
      const meshes = ground.meshes();
      holder.add(...meshes);
      return {
        object: holder,
        dispose: () => {
          for (const mesh of meshes) mesh.geometry.dispose();
        }
      };
    }
  );
}

/** The generated castle as the castle kit's parts (castle overhaul C6): its raised pieces give way; its court stays. */
export function addCastle(ctx: SceneContext): void {
  const { data, datum, onRelief, drawsOn, onPartsLoaded, layer } = ctx;
  if (data.castle && drawsOn)
    layer("castle", [data.castle, onRelief ? data.revision : 0, fortificationPartsAvailable()], () => {
      const castle = data.castle!,
        model = createCastle(castle.input, onPartsLoaded),
        holder = new THREE.Group();
      holder.position.set(-data.center[0], castle.baseMeters - datum, data.center[1]);
      holder.userData = { kind: "feature", featureKind: "castle", representation: "castle-kit" };
      holder.add(model.group);
      // The kit draws the castle's curtain: its path's flat wall prism, drawn where no massing does, gives way too.
      return {
        object: holder,
        dispose: () => model.dispose(),
        bvKinds: ["castle"],
        massed: [`${CASTLE_FEATURE_ID}:curtain`]
      };
    });
}

/** The scattered castle's outposts (scattered castle §7.1): one kit each, on its own floor. */
export function addCastleOutposts(ctx: SceneContext): void {
  const { data, datum, onRelief, drawsOn, onPartsLoaded, layer } = ctx;
  if (data.castleOutposts?.length && drawsOn)
    layer("castle-outposts", [data.castleOutposts, onRelief ? data.revision : 0, fortificationPartsAvailable()], () => {
      const holder = new THREE.Group(),
        models = data.castleOutposts!.map(outpost => {
          const model = createCastle(outpost.input, onPartsLoaded);
          model.group.position.y = outpost.baseMeters;
          holder.add(model.group);
          return model;
        });
      holder.position.set(-data.center[0], -datum, data.center[1]);
      holder.userData = { kind: "feature", featureKind: "castle", representation: "castle-kit" };
      return {
        object: holder,
        dispose: () => {
          for (const m of models) m.dispose();
        },
        bvKinds: ["castle"]
      };
    });
}

/** Show castles (docs/plan/ce-meshless-show-castles.md), one layer each, so each is picked as its own placement. */
export function addShowCastles(ctx: SceneContext): void {
  const { data, datum, onRelief, drawsOn, onPartsLoaded, material, layer } = ctx;
  if (!drawsOn || !fortificationPartsAvailable()) return;
  for (const castle of data.showCastles ?? []) {
    const surface = data.surfaces.find(s => s.id === castle.id);
    if (!surface) continue;
    layer(`show-castle:${castle.id}`, [castle, onRelief ? data.revision : 0], () => {
      const holder = new THREE.Group(),
        matrix = new THREE.Matrix4().makeRotationY((castle.facingDegrees * Math.PI) / 180),
        outline = new THREE.ExtrudeGeometry(
          surface.polygons.map(polygon => shape(polygon, castle.position)),
          { depth: STAND_IN_METERS, bevelEnabled: false }
        );
      outline.rotateX(-Math.PI / 2);
      const model = createWholeCastle(
        { part: castle.part, matrix },
        new THREE.Mesh(outline, material(surface.color)),
        onPartsLoaded
      );
      holder.position.set(
        castle.position[0] - data.center[0],
        castle.baseMeters - datum,
        data.center[1] - castle.position[1]
      );
      holder.userData = { id: castle.id, kind: "building", representation: "show-castle" };
      holder.add(model.group);
      return { object: holder, dispose: () => model.dispose(), bvOwners: [castle.id] };
    });
  }
}

/** A trading post's palisaded court as the castle kit's timber parts (burg-group plan G5): its raised pieces give way. */
export function addStockade(ctx: SceneContext): void {
  const { data, datum, onRelief, drawsOn, onPartsLoaded, layer } = ctx;
  if (data.stockade && drawsOn)
    layer("stockade", [data.stockade, onRelief ? data.revision : 0, fortificationPartsAvailable()], () => {
      const stockade = data.stockade!,
        model = createCastle(stockade.input, onPartsLoaded),
        holder = new THREE.Group();
      holder.position.set(-data.center[0], stockade.baseMeters - datum, data.center[1]);
      holder.userData = { kind: "feature", featureKind: "stockade", representation: "castle-kit" };
      holder.add(model.group);
      return { object: holder, dispose: () => model.dispose(), bvKinds: ["stockade"] };
    });
}

/** The walls, fences and gates of a capital's blocks. */
export function addStreetWalls(ctx: SceneContext): void {
  addEarthBanks(ctx);
  if (drawsStreetWalls(ctx.data)) addJapaneseWalls(ctx, ctx.data.streetWalls!);
}

/** The crosses and shrines by the roads of a Christian town. */
export function addRoadsideCrosses(ctx: SceneContext): void {
  const { data, datum, placementQuality, onRelief, prototypes, layer } = ctx;
  if (!data.roadsideCrosses?.length) return;
  layer("roadside-crosses", [data.roadsideCrosses, !!onRelief], () => {
    const crosses = createBvInstances(
      data.roadsideCrosses!.flatMap(({ modelId, center, angle, elevationMeters }, i) => {
        const definition = placementDefinition(modelId, placementQuality);
        if (!definition) return [];
        const matrix = new THREE.Matrix4().makeRotationY(angle);
        matrix.setPosition(
          center[0] - data.center[0],
          // On relief the ground surfaces ride over the ground.
          elevationMeters - datum + (onRelief ? RELIEF_LIFT_METERS : 0),
          data.center[1] - center[1]
        );
        return [{ id: `roadside-cross:${i}`, definition, matrix }];
      }),
      prototypes
    );
    crosses.group.userData = { kind: "feature", featureKind: "burgage", representation: "bv-roadside-cross" };
    return { object: crosses.group, dispose: () => crosses.dispose() };
  });
}

/** Wells and public basins. */
export function addWells(ctx: SceneContext): void {
  const { data, datum, prototypes, layer } = ctx;
  if (data.japaneseModels && data.wells?.length && fortificationPartsAvailable()) addJapaneseWells(ctx, data.wells);
  else if (data.wells?.length)
    layer("wells", [data.wells], () => {
      const local = data.wells!.map(w => ({
          id: w.id,
          point: [w.point[0] - data.center[0], w.point[1] - data.center[1]] as Point,
          kind: w.kind,
          y: w.elevationMeters - datum
        })),
        wells = createTownWells(
          local,
          p => local.find(w => w.point[0] === p[0] && w.point[1] === p[1])?.y ?? 0,
          prototypes
        );
      wells.group.userData = {
        kind: "feature",
        featureKind: "well",
        representation: "bv-well"
      };
      return { object: wells.group, dispose: () => wells.dispose() };
    });
}
