import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TREE_LOD_DISTANCES } from "@/buildings/landscape/treeQuality";
import { hasTreeQualityLevels, type TreeSpecies, treeLodProfile } from "@/buildings/landscape/trees";
import { forestContains } from "@/city-editor/generators/forestGeometry";
import {
  crownRadius,
  fittingCrown,
  STAND_CELL,
  standGrowth,
  standTree,
  treeHeightScale,
  widestCrown
} from "@/city-editor/generators/forestStand";
import { landscapeHasTrees, naturalTreeSuitability } from "@/city-editor/generators/landscapeVegetation";
import { bounds, intersectConvex, PlotIndex, plotArea } from "@/city-editor/generators/parcelGeometry";
import { landscapeTreeSpecies } from "@/city-editor/renderers/landscapeTreeSpecies";
import type { ForestPlan, ForestRegion } from "@/city-editor/types/contracts/forest";
import type { CityDocument, Point } from "@/city-editor/types/document";
import type { CityTerrain } from "@/city-editor/types/terrain";
import { FOREST_3D_BUDGET } from "@/city3d/forestBudget";
import type { TreeSeason } from "@/city3d/treeSeason";
import { growthHash } from "@/utils/urbanMorphology";
import { createForestTreeDetails } from "./forestTreeDetails";
import { createForestTreeTiles, type ForestTreeSite, type ForestTreeTile } from "./forestTreeTiles";

export type Forest3dQuality = "light" | "standard" | "high";
export { FOREST_3D_BUDGET };

const FAR_CHUNK = 256,
  TREE_CHUNK = 128,
  BASE_LIMIT = 60000,
  CACHE_LIMIT = 24;
const CONIFERS = new Set<TreeSpecies>([
  "scots_pine",
  "norway_spruce",
  "western_red_cedar",
  "silver_fir",
  "canary_pine",
  "mediterranean_cypress",
  "oriental_evergreen",
  "sacred_yew"
]);
type LOD = "far" | "middle" | "near";
type Parts = { positions: number[]; colors: number[] };
interface Chunk {
  id: string;
  box: THREE.Box3;
  far: THREE.Mesh;
  floor: THREE.Mesh | null;
  mode: LOD;
}
interface TreeLayer {
  group: THREE.Group;
  trees: number;
  triangles: number;
  calls: number;
  meshes: THREE.InstancedMesh[];
  /** The placements of all meshes, by species and square. */
  tiles: ForestTreeTile[];
}
export interface Forest3dStats {
  quality: Forest3dQuality;
  areaM2: number;
  chunks: number;
  visibleChunks: number;
  nearChunks: number;
  middleChunks: number;
  trees: number;
  triangles: number;
  calls: number;
  shadowTriangles: number;
  cachedLayers: number;
  globalFallback: boolean;
  detailedTrees: number;
  detailedTriangles: number;
  detailedSpecies: TreeSpecies[];
  detailedTiers: Record<import("@/buildings/landscape/treeQuality").TreeQuality, number>;
  builds: number;
}

function random(key: string): number {
  let n = Number.parseInt(growthHash(key), 16);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
}
function noise(x: number, y: number, seed: string): number {
  const gx = Math.floor(x / 24),
    gy = Math.floor(y / 24),
    u = x / 24 - gx,
    v = y / 24 - gy;
  const s = u * u * (3 - 2 * u),
    t = v * v * (3 - 2 * v);
  const a = random(`${seed}:canopy:${gx},${gy}`),
    b = random(`${seed}:canopy:${gx + 1},${gy}`);
  const c = random(`${seed}:canopy:${gx},${gy + 1}`),
    d = random(`${seed}:canopy:${gx + 1},${gy + 1}`);
  return (a + (b - a) * s) * (1 - t) + (c + (d - c) * s) * t;
}
const count = (g: THREE.BufferGeometry) => (g.index?.count ?? g.getAttribute("position").count) / 3;
const parts = (): Parts => ({ positions: [], colors: [] });
function geometry(p: Parts): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p.positions, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(p.colors, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
function vertex(p: Parts, point: Point, height: number, color: THREE.Color, shade = 1) {
  p.positions.push(point[0], height, -point[1]);
  p.colors.push(color.r * shade, color.g * shade, color.b * shade);
}
function distance(point: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy);
}

/** Meter-scale, opaque prototypes: one vertex-colored material for trunk and foliage. */
function treeGeometry(conifer: boolean, detailed: boolean): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.12, 0.23, 3.5, detailed ? 6 : 4);
  trunk.translate(0, 1.75, 0);
  const crown = conifer
    ? new THREE.ConeGeometry(1, 7, detailed ? 8 : 5)
    : new THREE.IcosahedronGeometry(1, detailed ? 1 : 0);
  if (!conifer) crown.scale(1, 3.5, 1);
  crown.translate(0, 6.5, 0);
  const bake = (source: THREE.BufferGeometry, color: string) => {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    g.deleteAttribute("uv");
    const c = new THREE.Color(color),
      rgb = [];
    for (let i = 0; i < g.getAttribute("position").count; i++) rgb.push(c.r, c.g, c.b);
    g.setAttribute("color", new THREE.Float32BufferAttribute(rgb, 3));
    return g;
  };
  const a = bake(trunk, "#655139"),
    b = bake(crown, conifer ? "#476c4a" : "#5c7d45");
  const merged = mergeGeometries([a, b])!;
  a.dispose();
  b.dispose();
  return merged;
}

/** Summer crown colour and the aggregate canopy's bare-winter and autumn targets (§8.3). */
const CANOPY_SUMMER = new THREE.Color("#66854f");
const CANOPY_SEASON = { bare: new THREE.Color("#7a6e5c"), autumn: new THREE.Color("#a3773a") } as const;
const CANOPY_SAMPLES = 256;

/**
 * Tint of the aggregate canopy for a month: the share of sampled trees that are bare or turning
 * pulls the summer green toward grey-brown or autumn colour. Shapes never change.
 */
export function forestCanopyTint(species: readonly TreeSpecies[], season: TreeSeason | undefined): THREE.Color {
  const tint = new THREE.Color(0, 0, 0);
  if (!species.length || !season) return tint.setRGB(1, 1, 1);
  for (const kind of species) {
    const look = season.look(kind);
    const target =
      look?.appearance === "bare"
        ? CANOPY_SEASON.bare
        : look?.appearance === "autumn" || look?.autumnPalette
          ? CANOPY_SEASON.autumn
          : CANOPY_SUMMER;
    tint.r += target.r / CANOPY_SUMMER.r;
    tint.g += target.g / CANOPY_SUMMER.g;
    tint.b += target.b / CANOPY_SUMMER.b;
  }
  return tint.multiplyScalar(1 / species.length);
}

/** A region is clipped before tessellation, so no floor, crown or side spans its holes. */
export function createTownForest(
  document: CityDocument,
  plan: ForestPlan,
  terrain?: Pick<CityTerrain, "heightAt" | "relief">,
  initialQuality: Forest3dQuality = "standard",
  simplify = true,
  initialSeason?: TreeSeason,
  groundCoverOnTerrain = false,
  /** Asks for a frame: tree models that were still loading can be drawn. */
  onModelsLoaded?: () => void
) {
  if (!landscapeHasTrees(document)) plan = { ...plan, regions: [], forestFaceIds: [], areaM2: 0 };
  const group = new THREE.Group();
  group.name = "ce-forest";
  const seed = document.generationSeed ?? document.fabric?.seed ?? document.format;
  const heightAt = terrain?.heightAt ?? (() => 0);
  const density = document.forestSettings?.density ?? "standard";
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
  const smoothMaterial = material.clone();
  smoothMaterial.flatShading = false;
  const floorColor = new THREE.Color(density === "sparse" ? "#85966a" : "#60734b");
  const crownColor = new THREE.Color(density === "dense" ? "#4e7147" : "#66854f");
  const canopyAt = (p: Point) => {
    const reach = 12;
    const nearest = boundary
      .query([p[0] - reach, p[1] - reach, p[0] + reach, p[1] + reach])
      .reduce((n, edge) => Math.min(n, distance(p, edge.a, edge.b)), reach);
    const t = Math.min(1, nearest / 10),
      blend = t * t * (3 - 2 * t);
    return heightAt(p) + (1.5 + noise(p[0], p[1], seed) + blend * 3.5) * growth;
  };
  const owned = new Set<THREE.BufferGeometry>();
  const makeMesh = (g: THREE.BufferGeometry, name: string) => {
    owned.add(g);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.userData.ceForest = true;
    group.add(mesh);
    return mesh;
  };
  const boundary = new PlotIndex<{ a: Point; b: Point }>(64);
  for (const region of plan.regions)
    for (const ring of [region.outer, ...region.holes])
      for (let i = 0; i < ring.length; i++) {
        const edge = { a: ring[i], b: ring[(i + 1) % ring.length] };
        boundary.add(edge, bounds([edge.a, edge.b]));
      }
  const regionIndex = new PlotIndex<ForestRegion>(128);
  for (const region of plan.regions) regionIndex.add(region, region.bounds);
  const fits = (p: Point, radius: number) =>
    regionIndex.query([p[0], p[1], p[0], p[1]]).some(region => forestContains(region, p)) &&
    !boundary
      .query([p[0] - radius, p[1] - radius, p[0] + radius, p[1] + radius])
      .some(edge => distance(p, edge.a, edge.b) < radius + 0.1);
  const crownShape = new THREE.IcosahedronGeometry(1, 0);
  const crownPositions = crownShape.getAttribute("position");
  const source: Point[][] = [];
  for (const region of plan.regions) {
    const outer = region.outer.map(p => new THREE.Vector2(...p)),
      holes = region.holes.map(r => r.map(p => new THREE.Vector2(...p)));
    const points = [...outer, ...holes.flat()];
    for (const triangle of THREE.ShapeUtils.triangulateShape(outer, holes)) {
      const ring = triangle.map(i => points[i].toArray() as Point);
      if (
        (ring[1][0] - ring[0][0]) * (ring[2][1] - ring[0][1]) - (ring[1][1] - ring[0][1]) * (ring[2][0] - ring[0][0]) <
        0
      )
        ring.reverse();
      source.push(ring);
    }
  }
  // Species sampled once over the woodland, to weigh the canopy's seasonal colour.
  const stride = Math.max(1, Math.ceil(source.length / CANOPY_SAMPLES));
  const sampledSpecies = source.flatMap((triangle, i) => {
    if (i % stride) return [];
    const p: Point = [
      (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3,
      (triangle[0][1] + triangle[1][1] + triangle[2][1]) / 3
    ];
    const species = landscapeTreeSpecies("garden_parkland", document, p, "woodland");
    return species ? [species] : [];
  });
  /** The far crowns stand as high as the trees they take the place of. */
  const growth = standGrowth(density, sampledSpecies);
  const details = createForestTreeDetails(
    group,
    undefined,
    initialSeason,
    () => {
      signature = "";
      onModelsLoaded?.();
    },
    growth
  );
  // A straight triangle between samples can sink into a convex hill. Refine only where
  // curvature would put the forest floor below the ground, retaining the shared budget.
  const floorTriangle = (target: Parts, tri: Point[], depth = 0): void => {
    if (!terrain?.relief) {
      for (const p of tri) vertex(target, p, heightAt(p) + 0.035, floorColor);
      return;
    }
    const heights = tri.map(heightAt);
    const midpoints = tri.map((p, i): Point => [(p[0] + tri[(i + 1) % 3][0]) / 2, (p[1] + tri[(i + 1) % 3][1]) / 2]);
    const center: Point = [(tri[0][0] + tri[1][0] + tri[2][0]) / 3, (tri[0][1] + tri[1][1] + tri[2][1]) / 3];
    const error = Math.max(
      heightAt(center) - (heights[0] + heights[1] + heights[2]) / 3,
      ...midpoints.map((p, i) => heightAt(p) - (heights[i] + heights[(i + 1) % 3]) / 2)
    );
    if (terrain?.relief && error > 0.025 && depth < 5) {
      const [a, b, c] = tri,
        [ab, bc, ca] = midpoints;
      for (const part of [
        [a, ab, ca],
        [ab, b, bc],
        [ca, bc, c],
        [ab, bc, ca]
      ])
        floorTriangle(target, part, depth + 1);
      return;
    }
    for (const p of tri) vertex(target, p, heightAt(p) + 0.035, floorColor);
  };
  let spacing = 16;
  let data = new Map<string, { far: Parts; floor: Parts; baseVertices?: number }>();
  for (let pass = 0; pass < 10; pass++, spacing *= 2) {
    data = new Map();
    const cell = Math.min(spacing, FAR_CHUNK);
    const cells = new Set<string>();
    for (const triangle of source) {
      const b = bounds(triangle);
      for (let x = Math.floor(b[0] / cell); x <= Math.floor(b[2] / cell); x++)
        for (let y = Math.floor(b[1] / cell); y <= Math.floor(b[3] / cell); y++) {
          const polygon = intersectConvex(triangle, [
            [x * cell, y * cell],
            [(x + 1) * cell, y * cell],
            [(x + 1) * cell, (y + 1) * cell],
            [x * cell, (y + 1) * cell]
          ]);
          if (polygon.length < 3 || plotArea(polygon) < 0.001) continue;
          cells.add(`${x},${y}`);
          const key = `${Math.floor(((x + 0.5) * cell) / FAR_CHUNK)},${Math.floor(((y + 0.5) * cell) / FAR_CHUNK)}`;
          let item = data.get(key);
          if (!item) {
            item = { far: parts(), floor: parts() };
            data.set(key, item);
          }
          for (let i = 1; i + 1 < polygon.length; i++) {
            const tri = [polygon[0], polygon[i], polygon[i + 1]];
            if (
              Math.abs(
                (tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) - (tri[1][1] - tri[0][1]) * (tri[2][0] - tri[0][0])
              ) < 1e-7
            )
              continue;
            if (!groundCoverOnTerrain) floorTriangle(item.floor, tri);
            for (const p of tri) vertex(item.far, p, canopyAt(p), crownColor, 0.85 + noise(p[0], p[1], seed) * 0.25);
          }
          for (let i = 0; i < polygon.length; i++) {
            const a = polygon[i],
              q = polygon[(i + 1) % polygon.length];
            if (Math.hypot(a[0] - q[0], a[1] - q[1]) < 1e-5) continue;
            if (
              !boundary
                .query(bounds([a, q]))
                .some(edge => distance(a, edge.a, edge.b) < 1e-4 && distance(q, edge.a, edge.b) < 1e-4)
            )
              continue;
            for (const [p, top] of [
              [a, false],
              [q, false],
              [a, true],
              [q, false],
              [q, true],
              [a, true]
            ] as [Point, boolean][])
              vertex(item.far, p, top ? canopyAt(p) : heightAt(p) + 0.035, crownColor, 0.78);
          }
        }
    }
    for (const d of data.values()) d.baseVertices = (d.floor.positions.length + d.far.positions.length) / 3;
    const cap = (p: Point, radius: number, tall: number) => {
      if (!fits(p, radius)) return;
      const d = data.get(`${Math.floor(p[0] / FAR_CHUNK)},${Math.floor(p[1] / FAR_CHUNK)}`);
      if (!d) return;
      const shade = 0.8 + random(`${seed}:clump:${p}`) * 0.3;
      for (let i = 0; i < crownPositions.count; i++) {
        const q: Point = [p[0] + crownPositions.getX(i) * radius, p[1] - crownPositions.getZ(i) * radius];
        vertex(d.far, q, heightAt(q) + (6.5 + crownPositions.getY(i) * 5) * tall, crownColor, shade);
      }
    };
    for (const id of cells) {
      const [x, y] = id.split(",").map(Number);
      cap(
        [
          (x + 0.3 + random(`${seed}:${id}:clump-x`) * 0.4) * cell,
          (y + 0.3 + random(`${seed}:${id}:clump-y`) * 0.4) * cell
        ],
        Math.min(24, cell * 0.6),
        growth
      );
    }
    for (const region of plan.regions)
      for (const ring of [region.outer, ...region.holes])
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            b = ring[(i + 1) % ring.length],
            len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const count = Math.floor(len / (spacing * 0.75));
          for (let j = 0; j < count; j++) {
            const t = (j + 0.5) / count;
            cap(
              [
                a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / len) * 4.2,
                a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / len) * 4.2
              ],
              3.5,
              // The trees at the edge stay small.
              1
            );
          }
        }
    const triangles = [...data.values()].reduce(
      (n, d) => n + (d.floor.positions.length + d.far.positions.length) / 9,
      0
    );
    if (triangles <= BASE_LIMIT) break;
    if (cell === FAR_CHUNK) {
      crownShape.dispose();
      material.dispose();
      smoothMaterial.dispose();
      throw new RangeError("Forest boundary exceeds the minimum 3D geometry budget");
    }
  }
  crownShape.dispose();
  const tintCanopy = (season: TreeSeason | undefined) => {
    const tint = forestCanopyTint(sampledSpecies, season);
    material.color.copy(tint);
    smoothMaterial.color.copy(tint);
  };
  tintCanopy(initialSeason);
  const chunks: Chunk[] = [];
  for (const [id, d] of data) {
    const far = makeMesh(
      geometry({ positions: [...d.floor.positions, ...d.far.positions], colors: [...d.floor.colors, ...d.far.colors] }),
      `forest-canopy-${id}`
    );
    const floor = groundCoverOnTerrain ? null : makeMesh(geometry(d.floor), `forest-floor-${id}`);
    far.geometry.userData.forestBaseVertices = d.baseVertices;
    if (floor) floor.visible = false;
    const box = far.geometry.boundingBox!.clone();
    box.max.y += 8 * growth;
    chunks.push({ id, far, floor, box, mode: "far" });
  }
  const fallbackGeometry = chunks.length
    ? mergeGeometries(chunks.map(chunk => chunk.far.geometry))!
    : geometry(parts());
  const fallback = makeMesh(fallbackGeometry, "forest-overview");
  fallback.visible = false;
  const bounds3d = new THREE.Box3();
  for (const c of chunks) bounds3d.union(c.box);
  const prototypes = new Map<string, THREE.BufferGeometry>();
  const cache = new Map<string, TreeLayer>();
  const costs = new Map<string, Pick<TreeLayer, "trees" | "triangles" | "calls">>();
  let quality = simplify ? (FOREST_3D_BUDGET[initialQuality] ? initialQuality : "standard") : "high";
  let disposed = false,
    signature = "",
    shadowSignature = "";
  const stats: Forest3dStats = {
    quality,
    areaM2: plan.areaM2,
    chunks: chunks.length,
    visibleChunks: 0,
    nearChunks: 0,
    middleChunks: 0,
    trees: 0,
    triangles: 0,
    calls: 0,
    shadowTriangles: 0,
    cachedLayers: 0,
    globalFallback: false,
    detailedTrees: 0,
    detailedTriangles: 0,
    detailedSpecies: [],
    detailedTiers: { low: 0, medium: 0, high: 0, ultra: 0 },
    builds: 0
  };
  type Candidate = Omit<ForestTreeSite, "mesh" | "index">;
  const qualityPolicy = new Map<string, boolean>();
  const chunkSites = (chunk: Chunk): Candidate[] => {
    const [cx, cy] = chunk.id.split(",").map(Number);
    const sites: Candidate[] = [];
    const side = FAR_CHUNK / STAND_CELL,
      reach = widestCrown(density) + 1;
    for (let gx = cx * side; gx < (cx + 1) * side; gx++)
      for (let gy = cy * side; gy < (cy + 1) * side; gy++) {
        const tree = standTree(seed, density, gx, gy);
        if (!tree) continue;
        const { id, point: p } = tree;
        if (random(`${seed}:tree:${id}:environment`) > naturalTreeSuitability(document, p, heightAt)) continue;
        const nearby = regionIndex.query([p[0], p[1], p[0], p[1]]);
        const region = nearby.find(r => forestContains(r, p));
        if (!region) continue;
        const species = landscapeTreeSpecies("garden_parkland", document, p, "woodland");
        if (!species) continue;
        // A complete crown disk must fit, including at concave openings and water banks.
        const clearance = boundary
          .query([p[0] - reach, p[1] - reach, p[0] + reach, p[1] + reach])
          .reduce((n, e) => Math.min(n, distance(p, e.a, e.b)), Infinity);
        const radius = fittingCrown(
          density,
          crownRadius(density, species, random(`${seed}:tree:${id}:radius`)),
          clearance,
          species
        );
        if (radius === undefined) continue;
        const size = treeHeightScale(
          density,
          species,
          radius,
          random(`${seed}:tree:${id}:size`),
          treeLodProfile(species)?.forestHeightToRadius
        );
        sites.push({ id, species, point: p, radius, size });
      }
    qualityPolicy.set(
      chunk.id,
      sites.some(site => treeLodProfile(site.species)?.budget === "quality-first")
    );
    return sites;
  };
  const getLayer = (chunk: Chunk, lod: "middle" | "near"): TreeLayer => {
    const key = `${chunk.id}:${lod}`,
      hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const root = new THREE.Group();
    root.name = `forest-trees-${key}`;
    group.add(root);
    const batches = new Map<string, Candidate[]>();
    for (const site of chunkSites(chunk)) {
      const policy = treeLodProfile(site.species)?.budget === "quality-first" ? "quality-first" : "bounded";
      const batch = `${Math.floor(site.point[0] / TREE_CHUNK)},${Math.floor(site.point[1] / TREE_CHUNK)}:${policy}:${CONIFERS.has(site.species) ? "needle" : "leaf"}`;
      const sites = batches.get(batch) ?? [];
      sites.push(site);
      batches.set(batch, sites);
    }
    const meshes: THREE.InstancedMesh[] = [];
    const tiles: ForestTreeTile[] = [];
    let trees = 0,
      triangles = 0;
    for (const [batch, sites] of batches) {
      const protoKey = `${batch.endsWith("needle")}:${lod}`;
      let proto = prototypes.get(protoKey);
      if (!proto) {
        proto = treeGeometry(batch.endsWith("needle"), lod === "near");
        prototypes.set(protoKey, proto);
        owned.add(proto);
      }
      const mesh = new THREE.InstancedMesh(proto, material, sites.length);
      mesh.name = `forest-${lod}-${batch}`;
      const matrix = new THREE.Matrix4();
      sites.forEach((site, i) => {
        matrix.compose(
          new THREE.Vector3(site.point[0], heightAt(site.point), -site.point[1]),
          new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            random(`${seed}:${site.point}:angle`) * Math.PI * 2
          ),
          new THREE.Vector3(site.radius, site.size, site.radius)
        );
        mesh.setMatrixAt(i, matrix);
      });
      mesh.userData.qualityFirst = batch.includes(":quality-first:");
      const placed: ForestTreeSite[] = sites.map((site, index) => ({ ...site, mesh, index }));
      mesh.userData.forestSites = placed;
      tiles.push(...createForestTreeTiles(placed));
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      mesh.userData.ceForest = true;
      root.add(mesh);
      meshes.push(mesh);
      trees += sites.length;
      triangles += count(proto) * sites.length;
    }
    const layer = { group: root, trees, triangles, calls: meshes.length, meshes, tiles };
    cache.set(key, layer);
    costs.set(key, { trees, triangles, calls: meshes.length });
    stats.builds++;
    return layer;
  };
  let overviewKey = "";
  const frustum = new THREE.Frustum(),
    matrix = new THREE.Matrix4();
  return {
    group,
    stats,
    bounds: bounds3d,
    /** Draws another month: detailed trees change look, the canopy colour follows. False if unchanged. */
    setSeason(next: TreeSeason | undefined) {
      if (!details.setSeason(next)) return false;
      tintCanopy(next);
      signature = "";
      return true;
    },
    setQuality(next: Forest3dQuality) {
      const normalized = simplify ? (FOREST_3D_BUDGET[next] ? next : "standard") : "high";
      if (quality === normalized) return false;
      quality = normalized;
      signature = "";
      return true;
    },
    update(camera: THREE.PerspectiveCamera, viewportHeight: number): boolean {
      if (disposed || viewportHeight <= 0) return false;
      camera.updateMatrixWorld(true);
      const nextSignature = `${quality}:${viewportHeight}:${camera.matrixWorld.elements}:${camera.projectionMatrix.elements}`;
      if (nextSignature === signature) return false;
      signature = nextSignature;
      details.reset();
      const budget = simplify
        ? FOREST_3D_BUDGET[quality]
        : {
            trees: Infinity,
            triangles: Infinity,
            calls: Infinity,
            shadowTriangles: Infinity
          };
      const cacheLimit = simplify ? CACHE_LIMIT : Infinity;
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const scale = (viewportHeight * camera.zoom) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const visible = chunks
        .filter(c => frustum.intersectsBox(c.box))
        .map(chunk => ({ chunk, distance: camera.position.distanceTo(chunk.box.getCenter(new THREE.Vector3())) }))
        .sort((a, b) => a.distance - b.distance || a.chunk.id.localeCompare(b.chunk.id));
      for (const c of chunks) {
        c.far.visible = false;
        if (c.floor) c.floor.visible = false;
      }
      for (const layer of cache.values()) {
        layer.group.visible = false;
        for (const mesh of layer.meshes) mesh.castShadow = false;
      }
      fallback.visible = false;
      Object.assign(stats, {
        quality,
        visibleChunks: visible.length,
        nearChunks: 0,
        middleChunks: 0,
        trees: 0,
        triangles: 0,
        calls: 0,
        shadowTriangles: 0,
        globalFallback: false,
        detailedTrees: 0,
        detailedTriangles: 0,
        detailedSpecies: [],
        detailedTiers: { low: 0, medium: 0, high: 0, ultra: 0 }
      });
      const detailTiles: ForestTreeTile[] = [];
      const used = new Set<string>(),
        casters: string[] = [];
      const boundedVisible = visible.filter(({ chunk, distance: dist }) => {
        if (!qualityPolicy.has(chunk.id)) chunkSites(chunk);
        if (!qualityPolicy.get(chunk.id)) return true;
        // Only actual quality-first candidates bypass aggregation. Bounded neighbours keep
        // their generic silhouettes until the shared detail budget admits a replacement.
        const layer = getLayer(chunk, "near");
        used.add(`${chunk.id}:near`);
        layer.group.visible = true;
        if (chunk.floor) chunk.floor.visible = true;
        if (chunk.floor) stats.calls++;
        stats.triangles += chunk.floor ? count(chunk.floor.geometry) : 0;
        chunk.mode = dist < TREE_LOD_DISTANCES.high ? "near" : "middle";
        if (chunk.mode === "near") stats.nearChunks++;
        else stats.middleChunks++;
        for (const mesh of layer.meshes) {
          mesh.visible = !mesh.userData.qualityFirst;
          if (mesh.visible) {
            stats.trees += mesh.count;
            stats.triangles += count(mesh.geometry) * mesh.count;
            stats.calls++;
          }
        }
        detailTiles.push(...layer.tiles);
        return false;
      });
      const triangleLimit = !simplify ? Infinity : quality === "high" ? 320000 : budget.triangles;
      const shadowLimit = !simplify ? 0 : quality === "high" ? 60000 : budget.shadowTriangles;
      if (boundedVisible.length > Math.max(0, budget.calls - stats.calls)) {
        const key = boundedVisible
          .map(({ chunk }) => chunk.id)
          .sort()
          .join("|");
        if (key !== overviewKey) {
          owned.delete(fallback.geometry);
          fallback.geometry.dispose();
          fallback.geometry = mergeGeometries(boundedVisible.map(({ chunk }) => chunk.far.geometry))!;
          owned.add(fallback.geometry);
          overviewKey = key;
        }
        fallback.visible = true;
        stats.globalFallback = true;
        stats.calls++;
        stats.triangles += count(fallback.geometry);
        for (const { chunk } of boundedVisible) chunk.mode = "far";
      } else {
        stats.calls += boundedVisible.length;
        stats.triangles += boundedVisible.reduce((n, c) => n + count(c.chunk.far.geometry), 0);
        for (const { chunk, distance: dist } of boundedVisible) {
          const pixels = (8 * growth * scale) / Math.max(1, dist);
          const previous = chunk.mode;
          const target: LOD = !simplify
            ? "near"
            : pixels >= (previous === "near" ? 34 : 44)
              ? "near"
              : pixels >= (previous !== "far" ? 18 : 24)
                ? "middle"
                : "far";
          const modes: LOD[] =
            target === "near" ? ["near", "middle", "far"] : target === "middle" ? ["middle", "far"] : ["far"];
          chunk.mode = "far";
          for (const mode of modes) {
            if (mode === "far") {
              chunk.far.visible = true;
              break;
            }
            if (used.size >= cacheLimit) continue;
            const cost = costs.get(`${chunk.id}:${mode}`);
            if (
              cost &&
              (stats.trees + cost.trees > budget.trees ||
                stats.calls + cost.calls > budget.calls ||
                stats.triangles -
                  count(chunk.far.geometry) +
                  (chunk.floor ? count(chunk.floor.geometry) : 0) +
                  cost.triangles >
                  triangleLimit)
            )
              continue;
            const layer = getLayer(chunk, mode);
            const triangles =
              stats.triangles -
              count(chunk.far.geometry) +
              (chunk.floor ? count(chunk.floor.geometry) : 0) +
              layer.triangles;
            const calls = stats.calls - 1 + (chunk.floor ? 1 : 0) + layer.calls;
            if (
              stats.trees + layer.trees > budget.trees ||
              triangles > triangleLimit ||
              calls > budget.calls ||
              !layer.trees
            )
              continue;
            stats.triangles = triangles;
            stats.calls = calls;
            stats.trees += layer.trees;
            if (mode === "near") stats.nearChunks++;
            else stats.middleChunks++;
            layer.group.visible = true;
            for (const mesh of layer.meshes) {
              mesh.visible = true;
              mesh.material = quality === "high" && mode === "near" ? smoothMaterial : material;
            }
            if (chunk.floor) chunk.floor.visible = true;
            chunk.mode = mode;
            used.add(`${chunk.id}:${mode}`);
            for (const tile of layer.tiles)
              if (hasTreeQualityLevels(tile.species) || (quality === "high" && mode === "near")) detailTiles.push(tile);
            if (mode === "near")
              for (const mesh of layer.meshes) {
                const cost = count(mesh.geometry) * mesh.count;
                if (stats.shadowTriangles + cost <= shadowLimit) {
                  mesh.castShadow = true;
                  stats.shadowTriangles += cost;
                  casters.push(mesh.name);
                }
              }
            break;
          }
        }
      }
      for (const [key, layer] of cache) {
        if (cache.size <= cacheLimit) break;
        if (used.has(key)) continue;
        for (const mesh of layer.meshes) mesh.dispose();
        layer.group.removeFromParent();
        cache.delete(key);
      }
      if (detailTiles.length) {
        const result = details.update(
          camera,
          viewportHeight,
          detailTiles,
          {
            triangles: Math.max(0, budget.triangles - stats.triangles),
            calls: Math.max(0, budget.calls - stats.calls),
            shadowTriangles: Math.max(0, budget.shadowTriangles - stats.shadowTriangles)
          },
          simplify
        );
        stats.trees += result.qualityFirstTrees;
        stats.triangles += result.triangles;
        stats.calls += result.calls;
        stats.shadowTriangles += result.shadowTriangles;
        stats.detailedTrees = result.trees;
        stats.detailedTriangles = result.triangles;
        stats.detailedSpecies = result.species;
        stats.detailedTiers = result.tiers;
        casters.push(result.shadowKey);
      }
      stats.cachedLayers = cache.size;
      const nextShadow = casters.sort().join("|");
      const shadowChanged = nextShadow !== shadowSignature;
      shadowSignature = nextShadow;
      return shadowChanged;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      details.dispose();
      for (const layer of cache.values()) for (const mesh of layer.meshes) mesh.dispose();
      cache.clear();
      for (const g of owned) g.dispose();
      owned.clear();
      material.dispose();
      smoothMaterial.dispose();
      group.removeFromParent();
      group.clear();
    }
  };
}
export type TownForest = ReturnType<typeof createTownForest>;
