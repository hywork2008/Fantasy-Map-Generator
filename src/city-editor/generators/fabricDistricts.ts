import type {
  CityDocument,
  DistrictParameters,
  EdgeRef,
  FabricDistrict,
  FabricPlan,
  Face,
  Id
} from "@/city-editor/types/document";
import { validBuildingHeightLimit } from "./buildingHeightLimits";
import { validBuildingHeightPolicy, validHousingAreaSettings } from "./buildingHeightPolicy";
import { dwellingLotArea } from "./housing";
import { longestFrame } from "./lotGeometry";
import { clone, edgeBetween, facePoints } from "./mesh";
import {
  COAST_SHAPES,
  FEATURE_KEYS,
  RIVER_FORMS,
  RIVER_SHAPES,
  WALL_COAST_CHOICES,
  WALL_ENVELOPE_CHOICES,
  WALL_LINE_CHOICES
} from "./site/siteConfig";

export function defaultDistrictParameters(face: Face, document: CityDocument): DistrictParameters {
  const axis = longestFrame(facePoints(document.mesh, face)).axis;
  return {
    coverage: face.properties.settlement === "outskirts" ? 0.75 : 0.9,
    occupancy: face.properties.settlement === "outskirts" ? 0.82 : 1,
    lotArea: dwellingLotArea(face.properties.ward),
    laneWidth: 3,
    orientation: Math.atan2(axis[1], axis[0])
  };
}

/** A single outer ring. Hole-bearing or pinched unions are left as separate districts. */
export function districtBoundary(document: CityDocument, ids: Id[]): EdgeRef[] | null {
  const members = new Set(ids);
  const refs = ids
    .flatMap(id => document.mesh.faces[id].boundary)
    .filter(ref => {
      const e = document.mesh.edges[ref.edgeId];
      return !(e.leftFace && e.rightFace && members.has(e.leftFace) && members.has(e.rightFace));
    });
  if (!refs.length) return null;
  const start = (ref: EdgeRef) => {
    const e = document.mesh.edges[ref.edgeId];
    return ref.forward ? e.a : e.b;
  };
  const end = (ref: EdgeRef) => {
    const e = document.mesh.edges[ref.edgeId];
    return ref.forward ? e.b : e.a;
  };
  const byStart = new Map(refs.map(r => [start(r), r]));
  if (byStart.size !== refs.length) return null;
  const ring = [refs.slice().sort((a, b) => a.edgeId.localeCompare(b.edgeId))[0]];
  const used = new Set([ring[0].edgeId]);
  while (ring.length < refs.length) {
    const next = byStart.get(end(ring[ring.length - 1]));
    if (!next || used.has(next.edgeId)) return null;
    ring.push(next);
    used.add(next.edgeId);
  }
  return end(ring[ring.length - 1]) === start(ring[0]) ? ring : null;
}

function protectedEdges(document: CityDocument): Set<Id> {
  const ids = new Set<Id>();
  for (const group of document.featureGroups) {
    if (group.kind === "river") {
      for (let i = 1; i < group.vertices.length; i++) {
        const edge = edgeBetween(document.mesh, group.vertices[i - 1], group.vertices[i]);
        if (edge) ids.add(edge.id);
      }
    } else for (const ref of group.segments) ids.add(ref.edgeId);
  }
  for (const edge of Object.values(document.mesh.edges))
    if (edge.locked || document.mesh.vertices[edge.a].locked || document.mesh.vertices[edge.b].locked) ids.add(edge.id);
  return ids;
}

/** Saved membership is stable; edits can split it at new constraints but never regroup remote districts.
 * New plans use actual roads, walls and water as block boundaries. A ward is a
 * land-use label, not a street: a merchant row can continue into a craftsmen
 * row when no road separates them. */
export function resolveDistricts(document: CityDocument, plan?: FabricPlan): FabricDistrict[] {
  const blocked = protectedEdges(document);
  const reserved = new Set(document.elements.flatMap(e => e.faceIds));
  const saved = new Map<Id, FabricDistrict>();
  for (const district of plan?.districts ?? []) for (const id of district.faceIds) saved.set(id, district);
  const pending = new Set(Object.keys(document.mesh.faces).sort());
  const result: FabricDistrict[] = [];
  while (pending.size) {
    const first = pending.values().next().value as Id;
    const face = document.mesh.faces[first];
    const original = saved.get(first);
    const ids = [first];
    pending.delete(first);
    if (face.properties.water === "land" && !face.properties.locked && !reserved.has(first)) {
      for (let i = 0; i < ids.length; i++) {
        for (const ref of document.mesh.faces[ids[i]].boundary) {
          const edge = document.mesh.edges[ref.edgeId];
          const otherId = edge.leftFace === ids[i] ? edge.rightFace : edge.leftFace;
          if (!otherId || !pending.has(otherId) || blocked.has(edge.id)) continue;
          const other = document.mesh.faces[otherId];
          if (
            other.properties.locked ||
            reserved.has(otherId) ||
            other.properties.water !== "land" ||
            landUse(other) !== landUse(face) ||
            other.properties.buildable !== face.properties.buildable ||
            other.properties.settlement !== face.properties.settlement ||
            (plan && saved.get(otherId)?.id !== original?.id) ||
            (plan && !original)
          )
            continue;
          // Another shared edge can be a bridge approach or a dead-end road.
          // Joining around its tip would swallow that frontage into the union,
          // leaving the entire far-bank district without a road entrance.
          if (
            other.boundary.some(ref => {
              const shared = document.mesh.edges[ref.edgeId];
              const neighbor = shared.leftFace === otherId ? shared.rightFace : shared.leftFace;
              return blocked.has(shared.id) && !!neighbor && ids.includes(neighbor);
            })
          )
            continue;
          if (!districtBoundary(document, [...ids, otherId])) continue;
          ids.push(otherId);
          pending.delete(otherId);
        }
      }
    }
    ids.sort();
    result.push({
      id: `district:${ids[0]}`,
      faceIds: ids,
      parameters: original?.parameters ?? defaultDistrictParameters(face, document)
    });
  }
  return result;
}

/** Commercial and residential rows may share a block; parks, farms, vacant
 * land and landmarks must retain their own outlines even in saved v4 plans. */
function landUse(face: Face): string {
  const ward = face.properties.ward;
  return ward && !["park", "farm", "cemetery", "empty", "castle"].includes(ward) ? "urban" : (ward ?? "empty");
}

export function createFabricPlan(document: CityDocument, seed: string): FabricPlan {
  return { version: document.buildingPattern === "medieval" ? 5 : 4, seed, districts: resolveDistricts(document) };
}

/** Derive the road-bounded v4 plan without mutating an open legacy document. */
export function upgradeFabricPlan(document: CityDocument): FabricPlan | undefined {
  const plan = document.fabric;
  if (!plan || plan.version === 4 || plan.version === 5) return plan;
  const upgraded = createFabricPlan(document, plan.seed);
  if (plan.generation) upgraded.generation = plan.generation;
  return upgraded;
}

/** A disposable union mesh for drawing only. Source edges, faces and feature references remain untouched. */
export function districtDocument(document: CityDocument, districts: FabricDistrict[]): CityDocument {
  const owner = new Map(districts.flatMap(d => d.faceIds.map(id => [id, d.id] as const)));
  const faces = Object.fromEntries(
    districts.map(d => [
      d.id,
      {
        ...document.mesh.faces[d.faceIds[0]],
        id: d.id,
        boundary: districtBoundary(document, d.faceIds)!
      }
    ])
  );
  const edges = Object.fromEntries(
    Object.values(document.mesh.edges).flatMap(e => {
      const leftFace = e.leftFace ? (owner.get(e.leftFace) ?? null) : null;
      const rightFace = e.rightFace ? (owner.get(e.rightFace) ?? null) : null;
      return leftFace && leftFace === rightFace ? [] : [[e.id, { ...e, leftFace, rightFace }]];
    })
  );
  return {
    ...document,
    mesh: { vertices: document.mesh.vertices, edges, faces },
    elements: document.elements.map(e => ({
      ...e,
      faceIds: [...new Set(e.faceIds.map(id => owner.get(id)!).filter(Boolean))]
    }))
  };
}

export function setDistrictParameters(
  document: CityDocument,
  faceId: Id,
  parameters: Partial<DistrictParameters>
): CityDocument | null {
  if ((document.gridKind !== "evolution" && document.buildingPattern !== "medieval") || !document.mesh.faces[faceId])
    return null;
  const next = clone(document);
  next.fabric ??= createFabricPlan(next, "manual");
  next.fabric = upgradeFabricPlan(next)!;
  next.fabric.districts = resolveDistricts(next, next.fabric);
  const district = next.fabric.districts.find(d => d.faceIds.includes(faceId));
  if (!district || district.faceIds.some(id => next.mesh.faces[id].properties.locked)) return null;
  const p = { ...district.parameters, ...parameters };
  if (!validDistrictParameters(p)) return null;
  district.parameters = p;
  return next;
}

/** Undoable display/generation choice. No mesh, road or ward edits are made. */
export function setBuildingPattern(
  document: CityDocument,
  pattern: import("@/city-editor/types/document").BuildingPattern
): CityDocument {
  const next = clone(document);
  next.buildingPattern = pattern;
  if (next.fabric) {
    next.fabric = upgradeFabricPlan(next)!;
    next.fabric.version = pattern === "medieval" ? 5 : 4;
    if (next.fabric.generation) next.fabric.generation.settings.buildingPattern = pattern;
  } else if (pattern === "medieval") next.fabric = createFabricPlan(next, next.generationSeed ?? "medieval");
  return next;
}

export function validDistrictParameters(p: DistrictParameters): boolean {
  return (
    !!p &&
    Number.isFinite(p.occupancy) &&
    p.occupancy >= 0 &&
    p.occupancy <= 1 &&
    Number.isFinite(p.coverage) &&
    p.coverage >= 0.15 &&
    p.coverage <= 1 &&
    Number.isFinite(p.lotArea) &&
    p.lotArea >= 80 &&
    p.lotArea <= 3000 &&
    Number.isFinite(p.laneWidth) &&
    p.laneWidth >= 1 &&
    p.laneWidth <= 12 &&
    Number.isFinite(p.orientation) &&
    (p.composition === undefined || ["standard", "commercial", "warehouses", "estates"].includes(p.composition)) &&
    (p.suburb === undefined || typeof p.suburb === "boolean") &&
    (p.housingCluster === undefined || typeof p.housingCluster === "boolean") &&
    (p.harborPreset === undefined || ["small", "dense", "warehouse"].includes(p.harborPreset)) &&
    [p.sizeVariation, p.gardenAmount].every(v => v === undefined || (Number.isFinite(v) && v >= 0 && v <= 1)) &&
    (p.parcelCoverage === undefined ||
      (Number.isFinite(p.parcelCoverage) && p.parcelCoverage >= 0.15 && p.parcelCoverage <= 0.9))
  );
}

export function validFabricPlan(plan: FabricPlan): boolean {
  if (
    (plan?.version !== 2 && plan?.version !== 3 && plan?.version !== 4 && plan?.version !== 5) ||
    typeof plan.seed !== "string" ||
    !Array.isArray(plan.districts)
  )
    return false;
  const faces = new Set<Id>(),
    ids = new Set<Id>();
  for (const d of plan.districts) {
    if (
      !d ||
      typeof d.id !== "string" ||
      ids.has(d.id) ||
      !Array.isArray(d.faceIds) ||
      !d.faceIds.length ||
      !validDistrictParameters(d.parameters)
    )
      return false;
    ids.add(d.id);
    for (const id of d.faceIds) {
      if (typeof id !== "string" || faces.has(id)) return false;
      faces.add(id);
    }
  }
  if (!plan.generation) return true;
  const g = plan.generation,
    config = g.settings?.config;
  return (
    validBuildingHeightPolicy(g.settings?.buildingHeightPolicy) &&
    validBuildingHeightLimit(g.settings?.buildingHeightLimit) &&
    validHousingAreaSettings(g.settings ?? {}) &&
    validBuildingHeightPolicy(g.input?.buildingHeightPolicy) &&
    ["terrain-v1", "evolution-city-v3", "castle-city-v1", "skeleton-city-v1", "fort-v1", "bastioned-city-v1"].includes(
      g.algorithm
    ) &&
    (g.settings?.mode === undefined || ["city", "fort", "terrain"].includes(g.settings.mode)) &&
    (g.settings?.townFortification?.dimensionPolicy === undefined ||
      ["legacy", "artillery-v1"].includes(g.settings.townFortification.dimensionPolicy)) &&
    (g.settings?.generationMethod === undefined ||
      ["mesh-first", "skeleton-first"].includes(g.settings.generationMethod)) &&
    (g.algorithm !== "skeleton-city-v1" || g.settings.generationMethod === "skeleton-first") &&
    (g.algorithm !== "bastioned-city-v1" ||
      (g.settings.generationMethod === "skeleton-first" &&
        g.settings.townFortification?.kind === "bastioned" &&
        g.settings.wallShape === "bastioned" &&
        g.settings.walledAreaShare === 1 &&
        (g.settings.wallSides === undefined ||
          (Number.isInteger(g.settings.wallSides) && g.settings.wallSides >= 5 && g.settings.wallSides <= 9)))) &&
    (g.settings?.wallShape === undefined ||
      ["auto", "organic", "round", "oval", "square", "polygon", "bastioned"].includes(g.settings.wallShape)) &&
    (g.settings?.wallSides === undefined ||
      (Number.isInteger(g.settings.wallSides) && g.settings.wallSides >= 3 && g.settings.wallSides <= 12)) &&
    (g.settings?.urbanCoreMode === undefined ||
      g.settings.urbanCoreMode === "legacy" ||
      g.settings.urbanCoreMode === "compact") &&
    (g.settings?.walledAreaShare === undefined ||
      (Number.isFinite(g.settings.walledAreaShare) &&
        g.settings.walledAreaShare >= 0.05 &&
        g.settings.walledAreaShare <= 1)) &&
    (g.settings?.townWallRings === undefined || ["single", "double"].includes(g.settings.townWallRings)) &&
    (g.settings?.townWallBuildOrder === undefined ||
      ["outer-first", "inner-first"].includes(g.settings.townWallBuildOrder)) &&
    (g.settings?.townWallDefensePolicy === undefined ||
      ["legacy", "closed"].includes(g.settings.townWallDefensePolicy)) &&
    (g.settings?.innerWallState === undefined || ["standing", "razed"].includes(g.settings.innerWallState)) &&
    (g.settings?.buildingPattern === undefined || ["legacy", "medieval"].includes(g.settings.buildingPattern)) &&
    typeof g.seed === "string" &&
    !!g.input &&
    !!config &&
    COAST_SHAPES.includes(config.coast) &&
    Array.isArray(config.rivers) &&
    config.rivers.length <= 2 &&
    config.rivers.every(r => RIVER_SHAPES.includes(r)) &&
    (config.riverForms === undefined ||
      (Array.isArray(config.riverForms) &&
        config.riverForms.length <= config.rivers.length &&
        config.riverForms.every(f => RIVER_FORMS.includes(f)))) &&
    typeof config.relief === "boolean" &&
    !!config.features &&
    FEATURE_KEYS.every(k => typeof config.features[k] === "boolean") &&
    !!config.wall &&
    WALL_ENVELOPE_CHOICES.includes(config.wall.envelope) &&
    WALL_COAST_CHOICES.includes(config.wall.coast) &&
    WALL_LINE_CHOICES.includes(config.wall.line)
  );
}
