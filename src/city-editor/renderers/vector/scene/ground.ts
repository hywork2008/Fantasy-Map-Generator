import * as THREE from "three";
import type { TownWaterPart } from "@/city-editor/generators/townWater";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import type { CityDocument } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandUseClass } from "@/city-editor/types/vector/landUse";
import { LAND_Y } from "@/city3d/core/waterGeometry";
import { forestFloorLook, forestFloorPlain } from "@/city3d/three/forestFloorLook";
import {
  applyForestGroundTexture,
  createForestGroundTexture,
  createLandCover,
  type GroundCover
} from "@/city3d/three/forestGroundTexture";
import { createShoreMap } from "@/city3d/three/shoreMap";
import { createTownWaterParts } from "@/city3d/three/waterMeshes";
import { castleGreens } from "../castleGrass";
import { ARABLE_ROLE, MEADOW_ROLE, PAINTED_ROLES, TRODDEN_ROLE } from "../groundUseSurfaces";
import type { VectorRenderData } from "../renderDataTypes";
import { woodlandSpecies } from "./forestScene";
import { markCover } from "./groundCovers";
import { GROUND_TONES, townEarthLook, turfLook } from "./groundLooks";
import type { SceneContext } from "./sceneContext";
import { shape } from "./sceneGeometry";

/** Level ground lies just under the plan's surfaces, the turf far enough under the town's earth to stay under it from
 * afar. */
const TOWN_EARTH_Y = -0.01;
const TURF_Y = -0.03;

/** The land painted on a relief, as mixtures of its summer grass and its earth: pictures and season come over them. */
function paintedTones(land: VectorLandUseClass) {
  const { grass, earth, growth } = GROUND_TONES[land],
    grown = (share: number) => `#${new THREE.Color(earth).lerp(new THREE.Color(grass), share).getHexString()}`;
  return { grass, trodden: earth, open: grown(growth), town: grown(0.45 * growth) };
}

/** The drawn water of a flat site as the mesh editor's water parts; relief keeps its own water surfaces. */
function flatWaterParts(data: VectorRenderData): TownWaterPart[] {
  // Flat water uses the mesh editor's water tops and bank skirts, sunk below a ground cut open for it.
  return data.terrain
    ? []
    : (data.water ?? []).flatMap(w =>
        w.polygons.flatMap(p => {
          if (!p.holes.length)
            return [
              {
                kind: w.kind,
                polygon: p.outer.map(q => [q[0], q[1]] as Point)
              }
            ];
          // Parts are plain rings; an island splits the water into its triangles, which share unskirted edges.
          const vertices = [p.outer, ...p.holes].flat();
          return THREE.ShapeUtils.triangulateShape(
            p.outer.map(q => new THREE.Vector2(...q)),
            p.holes.map(h => h.map(q => new THREE.Vector2(...q)))
          ).map(t => ({
            kind: w.kind,
            polygon: t.map(i => [vertices[i][0], vertices[i][1]] as Point)
          }));
        })
      );
}

/** The drawn square. */
const sheet = ({ center: [x, y], extentMeters }: VectorRenderData): VectorPolygon => {
  const half = extentMeters / 2;
  return {
    outer: [
      [x - half, y - half],
      [x + half, y - half],
      [x + half, y + half],
      [x - half, y + half]
    ],
    holes: []
  };
};

/** The town's trodden earth on level ground, with `cutouts` left open; none when its outlines cannot be joined. Only on
 * the sheet: towns saved before their built-up land was cut to the map still hold the land beyond it. */
function flatTownEarth(data: VectorRenderData, cutouts: VectorPolygon[]): VectorPolygon[] {
  const base = data.baseGround;
  if (!base?.town.length) return [];
  const land = base.town.flat(),
    half = data.extentMeters / 2 + 1e-3,
    past = land.some(({ outer }) =>
      outer.some(p => Math.max(Math.abs(p[0] - data.center[0]), Math.abs(p[1] - data.center[1])) > half)
    );
  try {
    const joined = regionBoolean(land, [], "union", false);
    return regionBoolean(
      past ? regionBoolean(joined, [sheet(data)], "intersection", false) : joined,
      [...castleGreens(base.castles), ...cutouts],
      "difference",
      false
    );
  } catch {
    return [];
  }
}

/** The flat land, with `cutouts` left open. */
function flatGroundGeometry(data: VectorRenderData, cutouts: VectorPolygon[]): THREE.BufferGeometry {
  if (!cutouts.length) return new THREE.PlaneGeometry(data.extentMeters, data.extentMeters);
  return levelGeometry(data, regionBoolean([sheet(data)], cutouts, "difference"));
}

function levelGeometry(data: VectorRenderData, polygons: VectorPolygon[]): THREE.BufferGeometry {
  const geometry = new THREE.ShapeGeometry(polygons.map(p => shape(p, data.center)));
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

/** The relief's surface about the scene's centre and datum, in the plan's ground colours. */
function reliefGeometry(
  terrain: NonNullable<VectorRenderData["terrain"]>,
  center: readonly [number, number],
  datum: number
): THREE.BufferGeometry {
  const groundGeometry = new THREE.BufferGeometry();
  groundGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      terrain.points.flatMap(p => [p[0] - center[0], p[1] - datum, -p[2] + center[1]]),
      3
    )
  );
  groundGeometry.setIndex(terrain.indices);
  if (terrain.colors) {
    // The plan's colours are sRGB; vertex colours are linear.
    const linear = new THREE.Color(),
      colors = terrain.colors.slice();
    for (let i = 0; i < colors.length; i += 3) {
      linear.setRGB(colors[i], colors[i + 1], colors[i + 2], THREE.SRGBColorSpace);
      colors[i] = linear.r;
      colors[i + 1] = linear.g;
      colors[i + 2] = linear.b;
    }
    groundGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }
  groundGeometry.computeVertexNormals();
  return groundGeometry;
}

/**
 * On relief the open grassland, the rivers' shores and the woodland's floor are painted on the ground rather than laid over it as polygons, which
 * its ridges would cut through (P9j-4). Ground positions are about the centre. The woodland's paint is the plain
 * stand-in of the textured floor (`addForest`), in the crowns' colour of the month.
 */
function paintGround(ctx: SceneContext, reliefMaterial: THREE.MeshStandardMaterial): Omit<GroundPaint, "ground"> {
  const { data, season, disposers } = ctx,
    [cx, cy] = data.center,
    about = (ring: readonly Point[]) => ring.map((p): Point => [p[0] - cx, p[1] - cy]),
    extent = data.extentMeters + 2 * Math.max(Math.abs(cx), Math.abs(cy)),
    open = ctx.unpainted ? [] : data.surfaces.filter(s => PAINTED_ROLES.includes(s.pieceRole ?? "")),
    shore = ctx.unpainted || !data.shores ? undefined : createShoreMap(data.shores, data.center, data.extentMeters),
    regions = (polygons: readonly VectorPolygon[]) =>
      polygons.map(p => ({ outer: about(p.outer), holes: p.holes.map(about) })),
    forest = data.forest?.regions.length ? data.forest : undefined,
    base = ctx.unpainted ? undefined : data.baseGround,
    tones = paintedTones(data.baseGround?.landClass ?? "temperate"),
    toneOf = (role: string | undefined) =>
      role === MEADOW_ROLE ? tones.grass : role === TRODDEN_ROLE ? tones.trodden : tones.open,
    land: GroundCover | undefined =
      open.length || shore || base
        ? {
            ...createLandCover(
              open.map(s => ({ regions: regions(s.polygons), color: toneOf(s.pieceRole) })),
              extent,
              regions([
                ...(forest?.regions ?? []),
                ...data.surfaces.flatMap(s => (s.pieceRole === ARABLE_ROLE ? s.polygons : []))
              ]),
              base && [
                { regions: regions(castleGreens(base.castles)), color: tones.grass },
                ...base.town.map(land => ({ regions: regions(land), color: tones.town })),
                { regions: regions([sheet(data)]), color: tones.open }
              ]
            ),
            shore,
            detail: ctx.covers.detail
          }
        : undefined;
  let cover = land?.map;
  if (forest) {
    const woods = forest.regions.map((r, i) => {
      const outer = about(r.outer),
        xs = outer.map(p => p[0]),
        ys = outer.map(p => p[1]);
      return {
        id: `environment:forest:${i}`,
        outer,
        holes: r.holes.map(about),
        sourceFaceIds: [],
        areaM2: regionArea(r),
        bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number]
      };
    });
    cover = createForestGroundTexture(
      {
        frame: { extentMeters: extent },
        forestSettings: { density: forest.density }
      } as unknown as CityDocument,
      { regions: woods, forestFaceIds: [], areaM2: 0, protectedFarmCount: 0, protectedFarmAreaM2: 0 },
      forestFloorPlain(forestFloorLook(woodlandSpecies(forest), season)),
      land
    );
  }
  if (cover)
    applyForestGroundTexture(
      reliefMaterial as unknown as THREE.MeshLambertMaterial,
      cover,
      extent,
      "colour",
      shore,
      land?.detail
    );
  if (land) ctx.covers.shownBy(reliefMaterial);
  disposers.push(() => {
    cover?.dispose();
    land?.map.dispose();
    shore?.map.dispose();
  });
  return { forestCover: !!forest, land };
}

/** The ground, and what is painted on it. */
export interface GroundPaint {
  ground: THREE.Mesh;
  forestCover: boolean;
  /** The open land and the shores, whose surfaces are then not drawn. */
  land?: GroundCover;
}

/** The ground of the scene: the relief, or the flat land with its water cut out and laid in. */
export function layGround(ctx: SceneContext): GroundPaint & { hasWaterParts: boolean } {
  const { data, datum, group, disposers, material, layer } = ctx;
  const waterParts = flatWaterParts(data);
  const cutouts = [
    ...(data.groundCutouts ?? []),
    ...(waterParts.length ? (data.water ?? []).flatMap(w => w.polygons) : [])
  ];
  const groundGeometry = data.terrain
    ? reliefGeometry(data.terrain, data.center, datum)
    : flatGroundGeometry(data, cutouts);
  const reliefMaterial = data.terrain?.colors
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide })
    : undefined;
  if (reliefMaterial) disposers.push(() => reliefMaterial.dispose());
  const paint = reliefMaterial ? paintGround(ctx, reliefMaterial) : { forestCover: false };
  // Level ground lies flat from the start, so that its vertices are plan metres to the pictures.
  if (!data.terrain && !cutouts.length) groundGeometry.rotateX(-Math.PI / 2);
  const covers = data.terrain || !data.baseGround ? undefined : ctx.ground,
    ground = new THREE.Mesh(
      covers ? markCover(groundGeometry, covers.index(turfLook(covers.land, covers.winter))) : groundGeometry,
      reliefMaterial ?? covers?.material("soil") ?? material(data.baseGround?.turf ?? "#ece6d9")
    );
  ground.userData.hasReliefTerrain = Boolean(data.terrain);
  if (!data.terrain) {
    ground.position.set(0, data.baseGround ? TURF_Y : TOWN_EARTH_Y, 0);
  }
  group.add(ground);
  disposers.push(() => ground.geometry.dispose());
  const earth = data.terrain ? [] : flatTownEarth(data, cutouts);
  if (earth.length) {
    const geometry = levelGeometry(data, earth),
      laid = new THREE.Mesh(
        covers ? markCover(geometry, covers.index(townEarthLook(covers.land, covers.winter))) : geometry,
        covers?.material("soil") ?? material(data.baseGround!.earth)
      );
    laid.position.y = TOWN_EARTH_Y;
    laid.name = "ce-town-earth";
    // Not picked: the ground it lies on is.
    laid.raycast = () => {};
    group.add(laid);
    disposers.push(() => laid.geometry.dispose());
  }
  if (waterParts.length)
    layer("water", [waterParts], () => {
      const water = createTownWaterParts(waterParts),
        holder = new THREE.Group();
      // The mesh editor's land lies at LAND_Y; here the land is at the datum.
      holder.position.set(-data.center[0], -datum - LAND_Y, data.center[1]);
      holder.add(water.parent);
      return { object: holder, dispose: () => water.dispose() };
    });
  return { ground, hasWaterParts: waterParts.length > 0, ...paint };
}
