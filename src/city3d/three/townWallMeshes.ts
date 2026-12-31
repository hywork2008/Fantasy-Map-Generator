import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildingAppearanceProfile, normalizeBuildingAppearanceContext } from "@/buildings/appearance/resolver";
import { BUILDING_APPEARANCE_VERSION, type BuildingAppearanceProfile } from "@/buildings/appearance/types";
import { FORTIFICATION_MANIFEST } from "@/buildings/fortifications/fortificationManifest";
import {
  isTimberWallStyle,
  type TownWallStyle,
  timberWallStyle,
  townWallGatePart,
  townWallHasCurtain,
  townWallPartScale,
  townWallPartStyle,
  townWallStyle
} from "@/buildings/fortifications/townWallStyle";
import { TOWN_WALL_PART_VARIANTS } from "@/buildings/fortifications/townWallVariants";
import type { ModelQuality } from "@/buildings/modelQuality";
import { featureGroupVertices } from "@/city-editor/generators/features";
import { castleWallIds } from "@/city-editor/generators/fortifications";
import { gateCrossingFrame } from "@/city-editor/generators/passages";
import type { StructureMassing } from "@/city-editor/types/contracts/structureMassing";
import type { CityDocument } from "@/city-editor/types/document";
import { adopt, markVariant } from "@/city3d/adoption";
import { ribbonSidePoints } from "@/city3d/core/structureGeometry";
import type { BvDefinition, BvPrototypeCache } from "./bvInstances";
import {
  fortificationPartsAvailable,
  type LoadedFortificationPart,
  loadedFortificationMaterial,
  loadedFortificationPart,
  loadFortificationMaterial,
  loadFortificationPart
} from "./fortificationAssets";
import { PALISADE_PROFILES, PLAIN_PALISADE, palisadeGeometry } from "./townPalisade";
import { CURTAIN_PROFILES, curtainGeometry } from "./townWallCurtain";
import { placeWaterGate, type TownWaterGate } from "./townWaterGates";

const part = (name: "wall" | "bare" | "tower" | "gate") =>
  adopt(TOWN_WALL_PART_VARIANTS, `town-wall-part.${name}`, "default");
// Cache keys name the adopted variant, so a changed adoption never reuses a cached prototype.
const definition = (name: "wall" | "bare" | "tower" | "gate", id: string, profile?: BuildingAppearanceProfile) => ({
  id,
  cacheKey: profile ? `${part(name).id}:${profile}` : part(name).id,
  variant: part(name).id,
  create: () => part(name).create(profile)
});
const LEGACY_DEFINITIONS = {
  wall: definition("wall", "codex-town-wall"),
  bare: definition("bare", "codex-town-bare-wall"),
  tower: definition("tower", "codex-town-tower"),
  gate: definition("gate", "codex-town-gate")
} satisfies Record<string, BvDefinition>;

// Stable definition identities allow refreshes to reuse prototypes without sharing roof colors across cultures.
const CULTURE_DEFINITIONS = new Map<BuildingAppearanceProfile, typeof LEGACY_DEFINITIONS>();
function definitionsFor(profile: BuildingAppearanceProfile) {
  if (profile === "legacy") return LEGACY_DEFINITIONS;
  let definitions = CULTURE_DEFINITIONS.get(profile);
  if (!definitions) {
    definitions = {
      wall: LEGACY_DEFINITIONS.wall,
      bare: LEGACY_DEFINITIONS.bare,
      tower: definition("tower", `codex-town-tower:${profile}`, profile),
      gate: definition("gate", `codex-town-gate:${profile}`, profile)
    };
    CULTURE_DEFINITIONS.set(profile, definitions);
  }
  return definitions;
}

/** Camera distances in metres beyond which a glTF part drops to its next LOD. */
export const FORTIFICATION_LOD_DISTANCES = [150, 450] as const;

/**
 * Glb towers as one BatchedMesh: one draw call for every tower of the town, each instance switched to the LOD
 * of its distance from the camera just before the batch draws. A part's timberwork (`trim`) is a second batch of
 * the same instances in its own material.
 */
function fortificationInstances(
  part: LoadedFortificationPart,
  placements: readonly TowerPlacement[],
  lods: readonly THREE.BufferGeometry[] = part.lods,
  material: THREE.Material = part.material
) {
  const vertices = lods.reduce((sum, lod) => sum + lod.getAttribute("position").count, 0);
  const indices = lods.reduce((sum, lod) => sum + (lod.index?.count ?? 0), 0);
  const mesh = new THREE.BatchedMesh(placements.length, vertices, indices, material);
  mesh.name = lods === part.lods ? "fortification-towers" : "fortification-tower-trim";
  const ids = lods.map(lod => mesh.addGeometry(lod));
  const centres: THREE.Vector3[] = [];
  const current: number[] = [];
  for (const { matrix } of placements) {
    const instance = mesh.addInstance(ids[ids.length - 1]);
    mesh.setMatrixAt(instance, matrix);
    centres.push(new THREE.Vector3().setFromMatrixPosition(matrix));
    current.push(ids.length - 1);
  }
  // Picking reports the instance (`batchId`); selection outlines take the middle LOD of the picked instances.
  mesh.userData.structureIndices = placements.map(placement => placement.index);
  mesh.userData.selectionPositions = (index: number) => {
    const positions: number[] = [];
    const source = part.lods[Math.min(1, part.lods.length - 1)];
    const points = source.getAttribute("position");
    const vertex = new THREE.Vector3();
    placements.forEach((placement, instance) => {
      if (placement.index !== index) return;
      mesh.updateWorldMatrix(true, false);
      const world = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, placement.matrix);
      const count = source.index?.count ?? points.count;
      for (let i = 0; i < count; i++) {
        vertex.fromBufferAttribute(points, source.index?.getX(i) ?? i).applyMatrix4(world);
        positions.push(vertex.x, vertex.y, vertex.z);
      }
      void instance;
    });
    return positions;
  };
  const eye = new THREE.Vector3();
  const draw = mesh.onBeforeRender.bind(mesh);
  mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
    eye.setFromMatrixPosition(camera.matrixWorld);
    const [near, far] = FORTIFICATION_LOD_DISTANCES;
    for (let i = 0; i < centres.length; i++) {
      const distance = eye.distanceTo(centres[i]);
      const lod = Math.min(ids.length - 1, distance < near ? 0 : distance < far ? 1 : 2);
      if (lod === current[i]) continue;
      mesh.setGeometryIdAt(i, ids[lod]);
      current[i] = lod;
    }
    draw(renderer, scene, camera, geometry, material, group);
  };
  return mesh;
}

/**
 * Largest scale a gatehouse takes to clear a wide road: beyond it the drums would tower over the curtain, so a wider
 * road narrows to the passage at the gate, as roads did.
 */
const GATE_MAX_SCALE = 1.4;

/** Longest mitre offset, in wall half-widths, before a sharp corner is treated as a bevel. */
const MAX_MITER = 1.5;

/** A sampled ribbon maps BV stonework onto the exact CE miter offsets and terrain levels. */
function ribbon(part: StructureMassing) {
  const line = part.centerline;
  if (!line || line.length < 2 || !(part.widthMeters! > 0)) return;
  const offsets = ribbonSidePoints(line, 1, part.ribbonOffsets);
  if (!offsets) return;
  const cum = [0];
  for (let i = 1; i < line.length; i++)
    cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = cum[cum.length - 1];
  if (!(total > 0.1)) return;
  const anchor = part.anchor ?? [0, 0];
  // The outer side is the side facing away from the anchor over most of the run's length, so a meandering run
  // cannot flip on the strength of its first segment alone.
  let vote = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i];
    const away = -(b[1] - a[1]) * ((a[0] + b[0]) / 2 - anchor[0]) + (b[0] - a[0]) * ((a[1] + b[1]) / 2 - anchor[1]);
    vote += Math.sign(away) * Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const sign = vote < 0 ? -1 : 1;
  const at = (s: number) => {
    const target = Math.max(0, Math.min(total, s));
    let lo = 0,
      hi = line.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= target) lo = mid;
      else hi = mid;
    }
    const t = (target - cum[lo]) / Math.max(1e-8, cum[lo + 1] - cum[lo]);
    const lerp = (a: number, b: number) => a + (b - a) * t;
    const a = line[lo],
      b = line[lo + 1];
    const u = offsets[lo % offsets.length],
      v = offsets[(lo + 1) % offsets.length];
    // Interpolate the offset's direction and length apart: a straight lerp of two opposed mitre vectors shrinks
    // or shears the ribbon across a corner.
    let ox = lerp(u[0] - a[0], v[0] - b[0]),
      oy = lerp(u[1] - a[1], v[1] - b[1]);
    const olen = Math.hypot(ox, oy);
    if (olen > 1e-9) {
      const keep = Math.min(olen, MAX_MITER);
      ox = (ox / olen) * keep;
      oy = (oy / olen) * keep;
    }
    return {
      x: lerp(a[0], b[0]),
      z: -lerp(a[1], b[1]),
      nx: ox * sign,
      nz: -oy * sign,
      base: part.baseElevationsMeters
        ? lerp(part.baseElevationsMeters[lo], part.baseElevationsMeters[lo + 1])
        : part.baseElevationMeters,
      top: part.topElevationsMeters
        ? lerp(part.topElevationsMeters[lo], part.topElevationsMeters[lo + 1])
        : part.baseElevationMeters + part.heightMeters
    };
  };
  return { total, at, breaks: cum };
}

/**
 * Face normals of a non-indexed triangle soup, exactly as `BufferGeometry.computeVertexNormals` and
 * `normalizeNormals` write them (the cross product rounded to float, then normalised), without their per-vertex
 * accessors and vectors.
 */
function flatNormals(positions: Float32Array, normals: Float32Array): void {
  const whole = positions.length - (positions.length % 9);
  for (let i = 0; i < whole; i += 9) {
    const ax = positions[i],
      ay = positions[i + 1],
      az = positions[i + 2],
      bx = positions[i + 3],
      by = positions[i + 4],
      bz = positions[i + 5],
      cbx = positions[i + 6] - bx,
      cby = positions[i + 7] - by,
      cbz = positions[i + 8] - bz,
      abx = ax - bx,
      aby = ay - by,
      abz = az - bz;
    normals[i] = cby * abz - cbz * aby;
    normals[i + 1] = cbz * abx - cbx * abz;
    normals[i + 2] = cbx * aby - cby * abx;
    // Rounded to float as stored, then normalised from the stored values.
    const x = normals[i],
      y = normals[i + 1],
      z = normals[i + 2],
      scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1),
      nx = x * scale,
      ny = y * scale,
      nz = z * scale;
    for (let v = 0; v < 9; v += 3) {
      normals[i + v] = nx;
      normals[i + v + 1] = ny;
      normals[i + v + 2] = nz;
    }
  }
  normals.fill(0, whole);
}

/** A town gate's crossing: its centre, the wall's tangent and the inward normal, in plan metres. */
export interface TownWallGate {
  id: string;
  frame: { point: [number, number]; tangent: [number, number]; inward: [number, number] };
}

/**
 * High-quality town defenses only, the stone walls and the timber ones each in their style. The ordinary layer retains
 * every unaccepted part.
 */
export function createTownWalls(
  city: CityDocument,
  structures: readonly StructureMassing[],
  cache: BvPrototypeCache,
  quality: ModelQuality = "standard",
  onPartsLoaded?: () => void
) {
  const context =
    city.buildingAppearanceContext ??
    normalizeBuildingAppearanceContext({
      period: city.historicalPeriod,
      tradition: city.civilization?.tradition,
      biome: city.biome
    });
  const profile =
    city.buildingAppearanceVersion === BUILDING_APPEARANCE_VERSION
      ? buildingAppearanceProfile({ profile: city.buildingAppearanceProfile, context, rural: false })
      : "legacy";
  const castles = castleWallIds(city);
  const townWalls = city.featureGroups.flatMap(wall => (wall.kind === "wall" && !castles.has(wall.id) ? [wall] : []));
  const stoneIds = townWalls.filter(wall => wall.wallMaterial !== "wood").map(wall => wall.id);
  const timberIds = townWalls.filter(wall => wall.wallMaterial === "wood").map(wall => wall.id);
  const stone = createTownWallParts(structures, cache, quality, {
    profile,
    period: context.period,
    wallIds: stoneIds,
    gates: gatesOfWalls(city, stoneIds, quality),
    onPartsLoaded
  });
  if (!timberIds.length) return stone;
  const timber = createTownWallParts(structures, cache, quality, {
    profile,
    style: timberWallStyle(city.populationPlan?.settings.targetPopulation),
    wallIds: timberIds,
    gates: gatesOfWalls(city, timberIds, quality),
    onPartsLoaded
  });
  return stoneIds.length ? bothTownWalls(stone, timber, structures) : timber;
}

/** The town gates in the given walls, with their crossings at high quality. */
function gatesOfWalls(city: CityDocument, wallIds: readonly string[], quality: ModelQuality): TownWallGate[] {
  const gates: TownWallGate[] = [];
  for (const gate of city.gates ?? []) {
    if (gate.ownerCastleId || (gate.role && gate.role !== "town")) continue;
    if (
      !city.featureGroups.some(
        wall => wallIds.includes(wall.id) && featureGroupVertices(city, wall).includes(gate.vertexId)
      )
    )
      continue;
    const frame = quality === "high" ? gateCrossingFrame(city, gate.vertexId) : null;
    if (frame) gates.push({ id: gate.id, frame });
  }
  return gates;
}

/** A town with a stone wall and a timber one, as one layer. */
function bothTownWalls(
  stone: TownWallLayer,
  timber: TownWallLayer,
  structures: readonly StructureMassing[]
): TownWallLayer {
  const group = new THREE.Group();
  group.name = stone.group.name;
  group.userData.modelVariants = stone.group.userData.modelVariants;
  group.add(stone.group, timber.group);
  return {
    group,
    // Parts that load later join their own layer's list.
    get pickables() {
      return [...stone.pickables, ...timber.pickables];
    },
    replaced: new Set([...stone.replaced, ...timber.replaced]),
    indexOf: hit => Math.max(stone.indexOf(hit), timber.indexOf(hit)),
    resolve(hit) {
      const index = this.indexOf(hit);
      return index < 0 ? undefined : structures[index];
    },
    dispose() {
      stone.dispose();
      timber.dispose();
      group.clear();
    }
  };
}

/**
 * The BV models of town walls without cells: curtain runs of `wallIds` (ids `wall:<id>:…`), their curtain
 * towers (`tower-<id>-…`) and the gates' flank pair and lintel (`gate:<id>:…`) at the given crossings. Shared by
 * the mesh editor and the meshless editor (P2d-2).
 */
export function createTownWallParts(
  structures: readonly StructureMassing[],
  cache: BvPrototypeCache,
  quality: ModelQuality,
  town: {
    profile: BuildingAppearanceProfile;
    /** The town's historical period, for its wall style when no curtain tower names one. */
    period?: string;
    /** The town's wall style; by default the style of its Blender-built towers, else of `period`. */
    style?: TownWallStyle;
    wallIds: readonly string[];
    gates: readonly TownWallGate[];
    /** Rivers' crossings, drawn with the style's Blender-built water gate. */
    waterGates?: readonly TownWaterGate[];
    /** Called when glTF parts that were still loading have been added to the layer's group. */
    onPartsLoaded?: () => void;
  }
) {
  const { profile, wallIds } = town;
  const definitions = definitionsFor(profile);
  const group = new THREE.Group();
  group.name = "ce-codex-town-walls";
  const replaced = new Set<string>();
  const pieces: THREE.BufferGeometry[] = [];
  const curtains: THREE.BufferGeometry[] = [];
  const framed = structures.find(
    part => part.partFrame && wallIds.some(id => part.id.startsWith(`tower-${id}-`))
  )?.partFrame;
  const style = town.style ?? (framed ? townWallPartStyle(framed.part) : townWallStyle(town.period, ""));
  // Styles built in Blender replace the Codex modules only where a renderer can load their parts (never in tests).
  const modern = fortificationPartsAvailable();
  // Timber walls have no Codex modules: without a renderer the massing draws them.
  const timber = isTimberWallStyle(style);
  const material = timber ? "wood" : "stone";
  const palisade = modern && style ? PALISADE_PROFILES[style] : undefined;
  const curtainProfile = modern && townWallHasCurtain(style) && style ? CURTAIN_PROFILES[style] : undefined;
  const curtainMaterial = (curtainProfile ?? palisade)?.material;
  const gatePart = modern ? townWallGatePart(style) : undefined;
  // Blender-built towers (`partFrame`), by part id; drawn wherever a renderer can load them (never in tests, which
  // keep their massing).
  const towerPlacements = new Map<string, TowerPlacement[]>();
  const leases = new Map<BvDefinition, NonNullable<ReturnType<BvPrototypeCache["acquire"]>>>();
  const prototype = (definition: BvDefinition) => {
    let lease = leases.get(definition);
    if (!lease) {
      lease = cache.acquire(definition);
      if (lease) leases.set(definition, lease);
      if (lease && definition.variant) markVariant(group, definition.variant);
    }
    return lease;
  };
  const append = (
    definition: BvDefinition,
    index: number,
    map: (x: number, y: number, z: number, out: Point3) => void
  ) => {
    const source = prototype(definition);
    if (!source) return false;
    const geometry = source.geometry.clone();
    const p = geometry.getAttribute("position") as THREE.BufferAttribute;
    // A baked prototype is a plain non-indexed float soup: mapped and lit on its arrays, as computeVertexNormals would.
    const xyz = p.array as Float32Array;
    const out: Point3 = [0, 0, 0];
    for (let i = 0; i < xyz.length; i += 3) {
      map(xyz[i], xyz[i + 1], xyz[i + 2], out);
      xyz[i] = out[0];
      xyz[i + 1] = out[1];
      xyz[i + 2] = out[2];
    }
    const normal = geometry.getAttribute("normal") as THREE.BufferAttribute | undefined;
    if (normal && !geometry.index && normal.count === p.count && normal.array instanceof Float32Array)
      flatNormals(xyz, normal.array);
    else geometry.computeVertexNormals();
    geometry.setAttribute("buildingIndex", new THREE.Float32BufferAttribute(new Float32Array(p.count).fill(index), 1));
    pieces.push(geometry);
    return true;
  };
  if (quality === "high" && (modern || !timber)) {
    const walls = structures.filter(
      part =>
        part.kind === "wall" &&
        part.material === material &&
        !part.sections &&
        !part.wallWalkModified &&
        !part.id.endsWith(":foundation") &&
        wallIds.some(id => part.id.startsWith(`wall:${id}:`))
    );
    for (const part of walls) {
      const path = ribbon(part);
      if (!path) continue;
      if (curtainProfile || palisade) {
        const halfWidth = part.widthMeters! / 2;
        const geometry = curtainProfile
          ? curtainGeometry(
              path,
              halfWidth,
              curtainProfile,
              FORTIFICATION_MANIFEST.materials[curtainProfile.material].tileMeters,
              part.parapet !== "none"
            )
          : palisadeGeometry(path, halfWidth, part.parapet === "none" ? PLAIN_PALISADE : palisade!);
        const count = geometry.getAttribute("position").count;
        geometry.setAttribute(
          "buildingIndex",
          new THREE.Float32BufferAttribute(new Float32Array(count).fill(structures.indexOf(part)), 1)
        );
        curtains.push(geometry);
        replaced.add(part.id);
        continue;
      }
      const before = pieces.length;
      const index = structures.indexOf(part),
        count = Math.ceil(path.total / 14),
        length = path.total / count;
      for (let i = 0; i < count; i++) {
        // A station depends on x alone, and a module's thousands of vertices share a few hundred x values.
        const stations = new Map<number, ReturnType<typeof path.at>>();
        append(part.parapet === "none" ? definitions.bare : definitions.wall, index, (x, y, z, out) => {
          let station = stations.get(x);
          if (!station) {
            station = path.at(i * length + ((x + 7) * length) / 14);
            stations.set(x, station);
          }
          const offset = (z * part.widthMeters!) / 2.6;
          const height =
            y <= 8
              ? station.base + ((station.top - station.base) * y) / 8
              : station.top + ((y - 8) * part.heightMeters) / 8;
          out[0] = station.x + station.nx * offset;
          out[1] = height;
          out[2] = station.z + station.nz * offset;
        });
      }
      if (pieces.length > before) replaced.add(part.id);
    }
    // Curtain tower IDs retain their owning feature group; castle and authored towers stay separate.
    for (const [index, part] of structures.entries()) {
      if (
        part.kind !== "tower" ||
        part.material !== material ||
        !part.footprint?.length ||
        part.id.endsWith(":foundation") ||
        !wallIds.some(id => part.id.startsWith(`tower-${id}-`))
      )
        continue;
      if (part.partFrame) {
        // The plan already has the part's footprint; without a loadable model the massing draws it.
        if (!fortificationPartsAvailable()) continue;
        const list = towerPlacements.get(part.partFrame.part) ?? [];
        list.push({ index, matrix: partMatrix(part.partFrame, part.baseElevationMeters) });
        towerPlacements.set(part.partFrame.part, list);
        replaced.add(part.id);
        continue;
      }
      const ring = part.footprint;
      const cx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length,
        cy = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
      const radius = Math.max(...ring.map(p => Math.hypot(p[0] - cx, p[1] - cy)));
      let best = Infinity,
        tx = 1,
        ty = 0,
        outward = 1;
      for (const wall of walls) {
        const line = wall.centerline ?? [];
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1],
            b = line[i];
          const dx = b[0] - a[0],
            dy = b[1] - a[1],
            length = Math.hypot(dx, dy);
          if (length < 1e-6) continue;
          const t = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cy - a[1]) * dy) / (length * length)));
          const distance = Math.hypot(cx - a[0] - dx * t, cy - a[1] - dy * t);
          if (distance >= best) continue;
          best = distance;
          tx = dx / length;
          ty = dy / length;
          const anchor = wall.anchor ?? [0, 0];
          outward = Math.sign(-ty * (cx - anchor[0]) + tx * (cy - anchor[1])) || 1;
        }
      }
      // The Codex drum is 3.3 m in radius, scaled to the footprint's radius.
      const scale = radius / 3.3;
      if (
        append(definitions.tower, index, (x, y, z, out) => {
          const along = x * scale,
            field = z * scale * outward;
          out[0] = cx + tx * along - ty * field;
          out[1] = part.baseElevationMeters + (y * (part.heightMeters - 4)) / 8;
          out[2] = -cy - ty * along - tx * field;
        })
      )
        replaced.add(part.id);
    }
    for (const gate of modern && style && (curtainProfile || palisade) ? (town.waterGates ?? []) : []) {
      const placed = placeWaterGate(gate, style!, structures, walls);
      if (!placed) continue;
      for (const { part, index, matrix } of placed.parts) {
        const list = towerPlacements.get(part) ?? [];
        list.push({ index, matrix });
        towerPlacements.set(part, list);
      }
      const path = placed.curtain && ribbon(placed.curtain);
      if (path && curtainProfile) {
        const geometry = curtainGeometry(
          path,
          gate.wallWidthMeters / 2,
          // The batter is at the foot of the wall, not over an arch.
          { ...curtainProfile, talus: 0, talusHeight: 0 },
          FORTIFICATION_MANIFEST.materials[curtainProfile.material].tileMeters
        );
        const count = geometry.getAttribute("position").count;
        geometry.setAttribute(
          "buildingIndex",
          new THREE.Float32BufferAttribute(new Float32Array(count).fill(placed.span), 1)
        );
        curtains.push(geometry);
      }
      for (const id of placed.replaced) replaced.add(id);
    }
    for (const gate of town.gates) {
      const own = structures.filter(
        part =>
          part.kind === "gate" &&
          part.material === material &&
          [`gate:${gate.id}:flank:0`, `gate:${gate.id}:flank:1`, `gate:${gate.id}:lintel`].includes(part.id)
      );
      const lintel = own.find(part => part.id.endsWith(":lintel"));
      const flanks = own.filter(part => part.footprint?.length);
      const frame = gate.frame;
      if (!lintel?.centerline || flanks.length !== 2 || !frame) continue;
      const passage = gatePart?.sockets.find(socket => socket.kind === "passage");
      if (gatePart && passage?.kind === "passage") {
        // The gatehouse stands on the crossing, scaled to the curtain and widened (up to GATE_MAX_SCALE) for the road.
        const [a, b] = lintel.centerline;
        const opening = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const wallHeight = flanks[0].heightMeters - 2.5;
        const scale = Math.min(
          GATE_MAX_SCALE,
          Math.max(townWallPartScale(wallHeight, gatePart), opening / passage.passageWidth)
        );
        const list = towerPlacements.get(gatePart.id) ?? [];
        list.push({
          index: structures.indexOf(lintel),
          matrix: partMatrix(
            {
              part: gatePart.id,
              point: frame.point,
              field: [-frame.inward[0], -frame.inward[1]],
              scale
            },
            Math.min(...flanks.map(part => part.baseElevationMeters))
          )
        });
        towerPlacements.set(gatePart.id, list);
        for (const part of own) replaced.add(part.id);
        continue;
      }
      // Match the existing opening and tower footprints independently; widening the road must not swell the towers.
      const [a, b] = lintel.centerline;
      const opening = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ring = flanks[0].footprint!;
      const side = Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]);
      const base = Math.max(...flanks.map(part => part.baseElevationMeters));
      const wallHeight = flanks[0].heightMeters - 2.5;
      const sy = wallHeight / 8;
      const success = append(definitions.gate, structures.indexOf(lintel), (x, y, z, out) => {
        const xx =
          Math.abs(x) <= 1.9 ? (x * opening) / 3.8 : Math.sign(x) * (opening / 2 + ((Math.abs(x) - 1.9) * side) / 6.6);
        const zz = (z * side) / 6.6;
        out[0] = frame.point[0] + frame.tangent[0] * xx - frame.inward[0] * zz;
        // Keep the lower four metres clear even when the curtain has no wall-walk.
        out[1] = base + (y <= 4 ? y : y <= 8 ? 4 + ((y - 4) * (wallHeight - 4)) / 4 : wallHeight + (y - 8) * sy);
        out[2] = -frame.point[1] - frame.tangent[1] * xx + frame.inward[1] * zz;
      });
      if (success) for (const part of own) replaced.add(part.id);
    }
  }
  let disposed = false;
  const towers: THREE.BatchedMesh[] = [];
  const curtainMeshes: THREE.Mesh[] = [];
  const pickables: THREE.Mesh[] = [];
  const addTowers = (loaded: LoadedFortificationPart, placements: readonly TowerPlacement[]) => {
    const meshes = [fortificationInstances(loaded, placements)];
    if (loaded.trim) meshes.push(fortificationInstances(loaded, placements, loaded.trim.lods, loaded.trim.material));
    for (const mesh of meshes) {
      towers.push(mesh);
      pickables.push(mesh);
      group.add(mesh);
    }
  };
  for (const [id, placements] of towerPlacements) {
    const ready = loadedFortificationPart(id);
    if (ready) addTowers(ready, placements);
    else
      loadFortificationPart(id).then(
        loaded => {
          if (disposed) return;
          addTowers(loaded, placements);
          town.onPartsLoaded?.();
        },
        error => console.warn("Town wall towers:", error)
      );
  }
  if (curtains.length) {
    const geometry = mergeGeometries(curtains)!;
    for (const piece of curtains) piece.dispose();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const materialId = curtainMaterial!;
    const shared = loadedFortificationMaterial(materialId);
    // Until the shared maps arrive, a plain colour stands in for them.
    const mesh = new THREE.Mesh(
      geometry,
      shared ?? new THREE.MeshStandardMaterial({ color: timber ? 0x8f7a5e : 0xc8bea9, roughness: 0.9 })
    );
    mesh.name = "fortification-curtains";
    curtainMeshes.push(mesh);
    if (!shared)
      loadFortificationMaterial(materialId).then(
        material => {
          if (disposed) return;
          (mesh.material as THREE.Material).dispose();
          mesh.material = material;
          town.onPartsLoaded?.();
        },
        error => console.warn("Town wall curtains:", error)
      );
    group.add(mesh);
    pickables.push(mesh);
  }
  if (pieces.length) {
    const geometry = mergeGeometries(pieces)!;
    for (const piece of pieces) piece.dispose();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
    );
    mesh.name = "codex-town-defenses";
    group.add(mesh);
    pickables.push(mesh);
  }
  return {
    group,
    pickables,
    replaced,
    /** Index in `structures` of the part a hit landed on, or -1. */
    indexOf(hit: THREE.Intersection): number {
      if (!pickables.includes(hit.object as THREE.Mesh)) return -1;
      const indices = hit.object.userData.structureIndices as number[] | undefined;
      if (indices) return hit.batchId === undefined ? -1 : (indices[hit.batchId] ?? -1);
      if (!hit.face) return -1;
      return (hit.object as THREE.Mesh).geometry.getAttribute("buildingIndex").getX(hit.face.a);
    },
    resolve(hit: THREE.Intersection) {
      const index = this.indexOf(hit);
      return index < 0 ? undefined : structures[index];
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const mesh of pickables) {
        // A tower batch shares its part's geometries and material with the page; only its own buffers go.
        if (towers.includes(mesh as THREE.BatchedMesh)) continue;
        mesh.geometry.dispose();
        // The curtains' masonry material is shared with the page once loaded.
        if (curtainMeshes.includes(mesh) && mesh.material === loadedFortificationMaterial(curtainMaterial!)) continue;
        (mesh.material as THREE.Material).dispose();
      }
      for (const mesh of towers) mesh.dispose();
      for (const lease of leases.values()) lease.release();
      group.clear();
    }
  };
}
type Point3 = [number, number, number];

interface TowerPlacement {
  /** Index of the tower in the layer's structures. */
  index: number;
  matrix: THREE.Matrix4;
}

/** A part's 3D placement from its plan frame (`townWallFramePoint`): plan [x, y] is 3D (x, -z). A rotation only. */
function partMatrix(frame: NonNullable<StructureMassing["partFrame"]>, base: number): THREE.Matrix4 {
  const [fx, fy] = frame.field,
    s = frame.scale;
  return new THREE.Matrix4().set(
    -fy * s,
    0,
    fx * s,
    frame.point[0],
    0,
    s,
    0,
    base,
    -fx * s,
    0,
    -fy * s,
    -frame.point[1],
    0,
    0,
    0,
    1
  );
}

type TownWallLayer = ReturnType<typeof createTownWallParts>;
export type TownWalls = TownWallLayer;
