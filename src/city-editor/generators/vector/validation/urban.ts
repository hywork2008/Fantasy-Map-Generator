import RBush from "rbush";
import { TENEMENT_MOST_HOMES } from "@/city-editor/generators/burgage/tenements";
import { validCompactBlockScale } from "@/city-editor/generators/compactBlocks";
import { nearestOnPolyline, polygonArea } from "@/city-editor/generators/geom";
import { japaneseFacilityKind } from "@/city-editor/generators/japaneseFacilities";
import { FABRIC_ENTRANCE_TOLERANCE_METERS } from "@/city-editor/generators/vector/fabric/houses";
import { fabricLine, isDetachedFabricLine } from "@/city-editor/generators/vector/fabric/lines";
import { isResolvedSettlementGroup } from "@/city-editor/generators/vector/generation/settlementGroup";
import {
  allocateVectorResidents,
  COMPOUND_HUT_MODEL_PREFIX,
  perimeterHouseDwellings,
  VECTOR_HOUSE_FLOOR_AREA,
  VECTOR_HOUSE_SHARE,
  VECTOR_HOUSE_STOREYS,
  vectorFabricDwellings,
  vectorHouseDwellings,
  vectorPlacementDwellings
} from "@/city-editor/generators/vector/generation/urbanCapacity";
import { matchesVectorUrbanFingerprint } from "@/city-editor/generators/vector/generation/urbanState";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import {
  containsRegion,
  regionArea,
  regionsExceed,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { isJapaneseTown, isPlotFabric } from "@/city-editor/types/contracts/burgage";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorStage } from "@/city-editor/types/vector/urban";
import { residentialStoreys } from "@/utils/urbanMorphology";
import { validateVectorGeneration } from "./generation";

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v: unknown, names: string, optional = "") =>
  object(v) &&
  names.split(",").every(k => Object.hasOwn(v, k)) &&
  Object.keys(v).every(k => [...names.split(","), ...optional.split(",")].includes(k));
const WARD_KINDS = new Set([
  "castle",
  "market",
  "gate",
  "cathedral",
  "administration",
  "merchant",
  "craftsmen",
  "military",
  "patriciate",
  "park",
  "slum",
  "farm",
  "cemetery",
  "empty",
  "harbor",
  "shanty"
]);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e8;
const point = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(finite);
const id = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[A-Za-z0-9][A-Za-z0-9:._/-]{0,127}$/.test(v) &&
  !["__proto__", "constructor", "prototype"].includes(v);
const nonnegative = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const polygon = (v: unknown) =>
  keys(v, "outer,holes") &&
  object(v) &&
  Array.isArray(v.outer) &&
  v.outer.length >= 3 &&
  v.outer.length <= 16000 &&
  v.outer.every(point) &&
  simpleContour(v.outer, true) &&
  Math.abs(polygonArea(v.outer)) > 1e-12 &&
  Array.isArray(v.holes) &&
  v.holes.every(
    h =>
      Array.isArray(h) && h.every(point) && h.length >= 3 && simpleContour(h, true) && Math.abs(polygonArea(h)) > 1e-12
  );
export function vectorUrbanStages(mode: "medieval" | "medieval-facilities"): VectorStage[] {
  return [
    "inputs",
    "skeleton",
    "regions",
    "blocksAndLanes",
    ...(mode === "medieval-facilities" ? ["facilities" as const] : []),
    "housing"
  ];
}
export function validateVectorUrban(doc: VectorCityDocument): string[] {
  const errors: string[] = [];
  for (const p of Object.values(doc.placements))
    if (p.building) {
      const b = p.building;
      if (
        !keys(
          b,
          "kind,label,districtId,provenance,dimensionSource,footprint,reserved,entrances,dwellings,floorFootprintMeters2,storeys,residentialShare",
          "pool,riverbankDistanceMeters,heightMeters,annexOf"
        ) ||
        !["facility", "housing"].includes(b.kind) ||
        typeof b.label !== "string" ||
        b.label.length > 256 ||
        !id(b.districtId) ||
        !["bv", "provisional"].includes(b.provenance) ||
        typeof b.dimensionSource !== "string" ||
        b.dimensionSource.length > 500 ||
        !Array.isArray(b.footprint) ||
        !b.footprint.length ||
        !b.footprint.every(polygon) ||
        !Array.isArray(b.reserved) ||
        !b.reserved.length ||
        !b.reserved.every(polygon) ||
        !Array.isArray(b.entrances) ||
        !b.entrances.length ||
        !b.entrances.every(
          e =>
            keys(e, "id,point,outward,widthMeters,connector", "accessIndex,fabricLine") &&
            typeof e.id === "string" &&
            point(e.point) &&
            point(e.outward) &&
            Math.hypot(...e.outward) > 0.9 &&
            finite(e.widthMeters) &&
            e.widthMeters > 0 &&
            Array.isArray(e.connector) &&
            e.connector.length >= 2 &&
            e.connector.every(point) &&
            (e.fabricLine === undefined
              ? nonnegative(e.accessIndex) && e.accessIndex < p.accesses.length
              : e.accessIndex === undefined && typeof e.fabricLine === "string" && e.fabricLine.length <= 256)
        ) ||
        !nonnegative(b.dwellings) ||
        !finite(b.floorFootprintMeters2) ||
        b.floorFootprintMeters2 < 0 ||
        !nonnegative(b.storeys) ||
        b.storeys > 5 ||
        !finite(b.residentialShare) ||
        b.residentialShare < 0 ||
        b.residentialShare > 1 ||
        (b.heightMeters !== undefined && (!finite(b.heightMeters) || b.heightMeters <= 0 || b.heightMeters > 500)) ||
        (b.pool !== undefined && typeof b.pool !== "string") ||
        (b.riverbankDistanceMeters !== undefined &&
          (!finite(b.riverbankDistanceMeters) || b.riverbankDistanceMeters < 0)) ||
        (b.kind === "housing" &&
          (p.modelId.startsWith(COMPOUND_HUT_MODEL_PREFIX)
            ? // A compound's support hut: one dwelling of one storey, wholly a home (docs/plan/
              // ce-meshless-burg-group-generation.md §4.1, M3).
              b.storeys !== 1 ||
              b.residentialShare !== 1 ||
              Math.abs(b.floorFootprintMeters2 - b.footprint.reduce((n, p) => n + regionArea(p), 0)) > 1e-5 ||
              b.dwellings !== 1
            : p.modelId === "ce-perimeter-house"
              ? // P3b: storeys vary by street block and the height limit, never past the period's maximum.
                b.storeys < 1 ||
                b.storeys > residentialStoreys(doc.context.historicalPeriod).maximum ||
                Math.abs(b.floorFootprintMeters2 - b.footprint.reduce((n, p) => n + regionArea(p), 0)) > 1e-5 ||
                // A Japanese town's house is one household's, or a long house of several homes.
                (!(
                  isJapaneseTown(doc.urban?.settings.plotFabric) &&
                  b.dwellings >= 0 &&
                  b.dwellings <= TENEMENT_MOST_HOMES
                ) &&
                  b.dwellings !== perimeterHouseDwellings(b.floorFootprintMeters2, b.storeys, b.residentialShare))
              : b.storeys !== VECTOR_HOUSE_STOREYS ||
                b.floorFootprintMeters2 !== VECTOR_HOUSE_FLOOR_AREA ||
                b.residentialShare !== VECTOR_HOUSE_SHARE ||
                b.dwellings !== vectorHouseDwellings())) ||
        (b.kind === "facility" &&
          (b.dwellings > 1 ||
            (b.dwellings > 0 &&
              !p.modelId.startsWith("trade-workhome.") &&
              japaneseFacilityKind(p.modelId) !== "shop"))) ||
        (b.annexOf !== undefined &&
          (b.kind !== "facility" ||
            b.dwellings !== 0 ||
            doc.placements[b.annexOf]?.building?.kind !== "facility" ||
            doc.placements[b.annexOf].building!.annexOf !== undefined))
      )
        errors.push(`building:${p.id}`);
    }
  const u = doc.urban;
  if (!u || errors.length) return errors;
  for (const name of ["domain", "laneBlocks", "residualLand"] as const)
    if (Array.isArray(u[name])) {
      const invalid = u[name].findIndex(p => !polygon({ outer: p.outer, holes: p.holes }));
      if (invalid >= 0) return [`urban-${name}:${invalid}`];
    }
  if (
    !doc.generation ||
    !doc.site ||
    !keys(
      u,
      "algorithm,inputRevision,settings,baseGeneration,baseConnections,baseContext,domain,laneBlocks,residualLand,districts,ownedPaths,ownedPlacements,adoptedFingerprint,checkpoints,assignments,report",
      "parks,wells,growth,compound,baseEnvironment"
    ) ||
    ![
      "vector-urban-v1",
      "vector-urban-v2",
      "vector-urban-v3",
      "vector-urban-v4",
      "vector-urban-v5",
      "vector-urban-v6",
      "vector-urban-v7",
      "vector-urban-v8",
      "vector-urban-v9",
      "vector-urban-v10",
      "vector-urban-v11",
      "vector-urban-v12",
      "vector-urban-v13",
      "vector-urban-v14",
      "vector-urban-v15",
      "vector-urban-v16",
      "vector-urban-v17",
      "vector-urban-v18",
      "vector-urban-v19",
      "vector-urban-v20",
      "vector-urban-v21",
      "vector-urban-v22",
      "vector-urban-v23",
      "vector-urban-v24",
      "vector-urban-v25",
      "vector-urban-v26",
      "vector-urban-v27",
      "vector-urban-v28",
      "vector-urban-v29",
      "vector-urban-v30",
      "vector-urban-v31",
      "vector-urban-v32",
      "vector-urban-v33",
      "vector-urban-v34",
      "vector-urban-v35",
      "vector-urban-v36",
      "vector-urban-v37",
      "vector-urban-v38",
      "vector-urban-v39",
      "vector-urban-v40",
      "vector-urban-v41",
      "vector-urban-v42",
      "vector-urban-v43",
      "vector-urban-v44",
      "vector-urban-v45",
      "vector-urban-v46",
      "vector-urban-v47",
      "vector-urban-v48",
      "vector-urban-v49",
      "vector-urban-v50",
      "vector-urban-v51",
      "vector-urban-v52",
      "vector-urban-v53",
      "vector-urban-v54",
      "vector-urban-v55",
      "vector-urban-v56",
      "vector-urban-v57",
      "vector-urban-v58",
      "vector-urban-v59",
      "vector-urban-v60",
      "vector-urban-v61",
      "vector-urban-v62",
      "vector-urban-v63",
      "vector-urban-v64",
      "vector-urban-v65",
      "vector-urban-v66",
      "vector-urban-v67",
      "vector-urban-v68",
      "vector-urban-v69",
      "vector-urban-v70",
      "vector-urban-v71",
      "vector-urban-v72",
      "vector-urban-v73",
      "vector-urban-v74",
      "vector-urban-v75",
      "vector-urban-v76",
      "vector-urban-v77",
      "vector-urban-v78",
      "vector-urban-v79",
      "vector-urban-v80",
      "vector-urban-v81",
      "vector-urban-v82",
      "vector-urban-v83",
      "vector-urban-v84",
      "vector-urban-compound-v1"
    ].includes(u.algorithm) ||
    !nonnegative(u.inputRevision) ||
    !keys(
      u.settings,
      "mode,population,houseModelId,laneWidthMeters,laneSpacingMeters,maxLanes,clearanceMeters,allowExpansion",
      "lotOccupancy,tanneryBends,plotFabric,compactBlockScale,settlementGroup"
    ) ||
    (u.settings.settlementGroup !== undefined && !isResolvedSettlementGroup(u.settings.settlementGroup)) ||
    !["medieval", "medieval-facilities"].includes(u.settings.mode) ||
    !nonnegative(u.settings.population) ||
    u.settings.population > 220000 ||
    !id(u.settings.houseModelId) ||
    !finite(u.settings.laneWidthMeters) ||
    u.settings.laneWidthMeters < 1.4 ||
    u.settings.laneWidthMeters > 6 ||
    !finite(u.settings.laneSpacingMeters) ||
    u.settings.laneSpacingMeters < 15 ||
    u.settings.laneSpacingMeters > 100 ||
    !nonnegative(u.settings.maxLanes) ||
    u.settings.maxLanes > 64 ||
    !finite(u.settings.clearanceMeters) ||
    u.settings.clearanceMeters < 0.2 ||
    u.settings.clearanceMeters > 5 ||
    typeof u.settings.allowExpansion !== "boolean" ||
    (u.settings.lotOccupancy !== undefined &&
      (!Number.isFinite(u.settings.lotOccupancy) || u.settings.lotOccupancy < 0.1 || u.settings.lotOccupancy > 1)) ||
    (u.settings.tanneryBends !== undefined && !["continuous", "leat"].includes(u.settings.tanneryBends)) ||
    (u.settings.plotFabric !== undefined && !isPlotFabric(u.settings.plotFabric)) ||
    (u.settings.compactBlockScale !== undefined && !validCompactBlockScale(u.settings.compactBlockScale)) ||
    !object(u.baseGeneration) ||
    !object(u.baseContext) ||
    !keys(u.baseConnections, "nodes,edges,gates,circuits,bridges,wallRoads") ||
    !Object.values(u.baseConnections).every(object) ||
    (u.baseEnvironment !== undefined &&
      (!object(u.baseEnvironment) ||
        !object(u.baseEnvironment.features) ||
        !Array.isArray(u.baseEnvironment.hidden))) ||
    (u.compound !== undefined &&
      (!keys(u.compound, "group,housingTargetPopulation,entries") ||
        !isResolvedSettlementGroup(u.compound.group) ||
        !nonnegative(u.compound.housingTargetPopulation) ||
        !Array.isArray(u.compound.entries) ||
        u.compound.entries.length > 2000 ||
        !u.compound.entries.every(
          e =>
            keys(e, "id,role,capacity,housed") &&
            id(e.id) &&
            typeof e.role === "string" &&
            e.role.length > 0 &&
            e.role.length <= 64 &&
            nonnegative(e.capacity) &&
            nonnegative(e.housed) &&
            e.housed <= e.capacity
        ) ||
        // A structure houses people once in each role (a monastery's ranges and its outer court apart).
        new Set(u.compound.entries.map(e => `${e.id}|${e.role}`)).size !== u.compound.entries.length)) ||
    !Array.isArray(u.domain) ||
    !u.domain.every(polygon) ||
    !Array.isArray(u.laneBlocks) ||
    !u.laneBlocks.every(b => id(b.id) && polygon({ outer: b.outer, holes: b.holes })) ||
    !Array.isArray(u.residualLand) ||
    !u.residualLand.every(polygon) ||
    !Array.isArray(u.districts) ||
    !u.districts.every(
      d =>
        keys(d, "id,use,inside,polygon", "ward,craftDomain") &&
        (d.ward === undefined || WARD_KINDS.has(d.ward)) &&
        (d.craftDomain === undefined || (d.ward === "craftsmen" && typeof d.craftDomain === "string")) &&
        id(d.id) &&
        ["commerce", "craft", "hazard", "river", "residential"].includes(d.use) &&
        typeof d.inside === "boolean" &&
        polygon(d.polygon)
    ) ||
    (u.parks !== undefined &&
      (!Array.isArray(u.parks) ||
        u.parks.length > 2000 ||
        !u.parks.every(
          k =>
            keys(k, "id,lawns,paths,tufts,trees") &&
            id(k.id) &&
            Array.isArray(k.lawns) &&
            k.lawns.length > 0 &&
            k.lawns.every(l => polygon({ outer: l, holes: [] })) &&
            [k.paths, k.tufts, k.trees].every(Array.isArray) &&
            k.paths.every(l => Array.isArray(l) && l.length >= 2 && l.every(point)) &&
            k.tufts.every(point) &&
            k.trees.every(
              t =>
                keys(t, "center,radius,subCircles") &&
                point(t.center) &&
                finite(t.radius) &&
                t.radius > 0 &&
                Array.isArray(t.subCircles) &&
                t.subCircles.every(c => keys(c, "offset,radius") && point(c.offset) && finite(c.radius) && c.radius > 0)
            )
        ))) ||
    (u.wells !== undefined &&
      (!Array.isArray(u.wells) ||
        u.wells.length > 200 ||
        !u.wells.every(
          w =>
            keys(w, "id,kind,name,center,radius,footprint,access,placement,use") &&
            id(w.id) &&
            ["well", "publicBasin", "cistern", "spring", "pond"].includes(w.kind) &&
            typeof w.name === "string" &&
            point(w.center) &&
            finite(w.radius) &&
            w.radius > 0 &&
            polygon({ outer: w.footprint, holes: [] }) &&
            Array.isArray(w.access) &&
            w.access.length >= 2 &&
            w.access.every(point) &&
            ["plaza", "neighborhood", "outskirts"].includes(w.placement) &&
            ["domestic", "service"].includes(w.use)
        ))) ||
    (u.growth !== undefined &&
      (!keys(u.growth, "outsideCap,outsideBudget,regions,openWedges,absorbedBlockIds,reasons", "fair") ||
        !Number.isSafeInteger(u.growth.outsideCap) ||
        !Number.isSafeInteger(u.growth.outsideBudget) ||
        !Number.isSafeInteger(u.growth.openWedges) ||
        (u.growth.fair !== undefined && u.growth.fair !== true) ||
        !Array.isArray(u.growth.regions) ||
        u.growth.regions.length > 100 ||
        !u.growth.regions.every(
          r =>
            keys(r, "id,kind,budget,placed") &&
            typeof r.id === "string" &&
            ["approachRibbon", "anchorCluster"].includes(r.kind) &&
            Number.isSafeInteger(r.budget) &&
            Number.isSafeInteger(r.placed)
        ) ||
        !Array.isArray(u.growth.absorbedBlockIds) ||
        !u.growth.absorbedBlockIds.every(id) ||
        !Array.isArray(u.growth.reasons) ||
        !u.growth.reasons.every(r => typeof r === "string"))) ||
    !Array.isArray(u.ownedPaths) ||
    !u.ownedPaths.every(id) ||
    !Array.isArray(u.ownedPlacements) ||
    !u.ownedPlacements.every(id) ||
    typeof u.adoptedFingerprint !== "string" ||
    u.adoptedFingerprint.length > 5e6 ||
    !Array.isArray(u.checkpoints) ||
    !Array.isArray(u.assignments) ||
    !keys(
      u.report,
      "targetPopulation,requiredDwellings,capacityDwellings,assignedDwellings,unplacedDwellings,assignedPopulation,unplacedPopulation,mixedDwellings,capacityInside,capacityOutside,requiredFacilities,placedFacilities,provisionalFacilities,unplacedFacilities,housingBuildings,reasons",
      "outsideMapDwellings,outsideMapPopulation,coreHousedPopulation"
    )
  )
    return ["urban-data"];
  if (u.checkpoints.map(c => c.id).join() !== vectorUrbanStages(u.settings.mode).join()) errors.push("urban-stages");
  for (const c of u.checkpoints)
    if (
      !keys(c, "id,pathIds,placementIds,capacityDwellings,assignedDwellings,assignedPopulation,unplacedPopulation") ||
      !Array.isArray(c.pathIds) ||
      !c.pathIds.every(id) ||
      !Array.isArray(c.placementIds) ||
      !c.placementIds.every(id) ||
      ![c.capacityDwellings, c.assignedDwellings, c.assignedPopulation, c.unplacedPopulation].every(nonnegative)
    )
      errors.push("urban-checkpoint");
  if (
    !u.assignments.every(
      a =>
        keys(a, "placementId,dwellings,population") &&
        id(a.placementId) &&
        nonnegative(a.dwellings) &&
        nonnegative(a.population)
    )
  )
    errors.push("urban-assignment");
  const r = u.report;
  if (
    !Object.entries(r)
      .filter(([k]) => !["unplacedFacilities", "reasons"].includes(k))
      .every(([, v]) => nonnegative(v)) ||
    !Array.isArray(r.unplacedFacilities) ||
    !r.unplacedFacilities.every(
      f =>
        keys(f, "id,reason") &&
        id(f.id) &&
        ["space", "river", "district", "budget", "unsearched", "frame", "plot", "offMap"].includes(f.reason)
    ) ||
    !Array.isArray(r.reasons) ||
    !r.reasons.every(k => typeof k === "string")
  )
    errors.push("urban-report");
  // A compound's core people (plan D6): its entries hold them all, and the support huts' share leaves the core no
  // fewer than none.
  const coreHoused = r.coreHousedPopulation ?? 0,
    housingTarget = u.compound ? u.compound.housingTargetPopulation : r.targetPopulation,
    coreUnplaced = u.compound ? r.targetPopulation - housingTarget - coreHoused : 0;
  if (
    u.compound
      ? u.compound.entries.reduce((n, e) => n + e.housed, 0) !== coreHoused ||
        housingTarget > r.targetPopulation ||
        coreUnplaced < 0
      : r.coreHousedPopulation !== undefined
  )
    errors.push("urban-compound");
  if (errors.length) return errors;
  if (
    r.assignedDwellings + r.unplacedDwellings + (r.outsideMapDwellings ?? 0) !== r.requiredDwellings ||
    r.assignedPopulation + coreHoused + r.unplacedPopulation + (r.outsideMapPopulation ?? 0) !== r.targetPopulation ||
    r.placedFacilities + r.unplacedFacilities.length !== r.requiredFacilities ||
    r.capacityInside + r.capacityOutside !== r.capacityDwellings
  )
    errors.push("urban-totals");
  const baseline = {
    ...doc,
    paths: Object.fromEntries(Object.entries(doc.paths).filter(([id]) => !u.ownedPaths.includes(id))),
    placements: Object.fromEntries(Object.entries(doc.placements).filter(([id]) => !u.ownedPlacements.includes(id))),
    connections: u.baseConnections,
    context: u.baseContext,
    generation: u.baseGeneration,
    ...(u.baseEnvironment ? { environment: u.baseEnvironment } : {})
  };
  if (validateVectorGeneration(baseline).length) errors.push("urban-baseline");
  // Fabric records belong to the urban generation that wrote them.
  if (doc.fabric && doc.fabric.algorithm !== u.algorithm) errors.push("urban-fabric");
  const fabricDwellings = vectorFabricDwellings(doc),
    fabricHouses = Object.values(doc.fabric?.cells ?? {}).reduce(
      (n, c) => n + c.houses.offsets.length - c.detached.length,
      0
    );
  if (u.inputRevision === doc.revision) {
    if (
      !matchesVectorUrbanFingerprint(doc, u.adoptedFingerprint) ||
      u.ownedPaths.some(id => !doc.paths[id]) ||
      u.ownedPlacements.some(id => !doc.placements[id])
    )
      errors.push("urban-ownership");
    // A compound's structures stand in the document: a placement, or a feature, religious house or inn.
    const env = doc.environment;
    if (
      u.compound?.entries.some(
        e =>
          !doc.placements[e.id] &&
          !env?.features[e.id] &&
          !env?.monasteries?.[e.id] &&
          !env?.inns?.some(inn => inn.id === e.id)
      )
    )
      errors.push("urban-compound");
    for (const c of u.checkpoints) {
      if (
        c.pathIds.some(id => !doc.paths[id]) ||
        c.placementIds.some(id => !doc.placements[id]) ||
        new Set(c.placementIds).size !== c.placementIds.length ||
        c.capacityDwellings !==
          c.placementIds.reduce((n, id) => n + vectorPlacementDwellings(doc.placements[id]), 0) +
            (c.id === "housing" ? fabricDwellings : 0)
      )
        errors.push("urban-visible-capacity");
    }
    const owned = u.ownedPlacements.map(id => doc.placements[id]);
    if (
      new Set(u.ownedPaths).size !== u.ownedPaths.length ||
      new Set(u.ownedPlacements).size !== u.ownedPlacements.length ||
      owned.some(p => !p?.building) ||
      u.settings.population !== r.targetPopulation ||
      r.capacityDwellings !==
        Object.values(doc.placements).reduce((n, p) => n + vectorPlacementDwellings(p), 0) + fabricDwellings ||
      owned.filter(p => p?.building?.kind === "facility" && !p.building.annexOf).length !== r.placedFacilities ||
      owned.filter(p => p?.building?.kind === "housing").length + fabricHouses !== r.housingBuildings
    )
      errors.push("urban-result");
    const tree = new RBush<{
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      id: string;
      polygon: { outer: [number, number][]; holes: [number, number][][] };
    }>();
    for (const p of Object.values(doc.placements))
      for (const polygon of p.building?.reserved ?? [p.site]) {
        const box = {
          minX: Math.min(...polygon.outer.map(p => p[0])),
          minY: Math.min(...polygon.outer.map(p => p[1])),
          maxX: Math.max(...polygon.outer.map(p => p[0])),
          maxY: Math.max(...polygon.outer.map(p => p[1]))
        };
        if (tree.search(box).some(q => q.id !== p.id && regionsOverlap([polygon], [q.polygon], 1e-5)))
          errors.push("urban-overlap");
        tree.insert({ ...box, id: p.id, polygon });
        // Ten square centimetres: a plot laid against the domain's edge may overrun it by rounding alone.
        if (u.ownedPlacements.includes(p.id) && regionsExceed([polygon], u.domain, 1e-3)) errors.push("urban-domain");
      }
    for (const p of owned) {
      if (!p?.building) continue;
      const b = p.building;
      if (regionsExceed(b.footprint, [p.site], 1e-5) || regionsExceed([p.site], b.reserved, 1e-5))
        errors.push("urban-footprint");
      for (const entrance of b.entrances) {
        if (entrance.accessIndex === undefined) {
          // A facility on the CE street blocks opens onto a fabric street or lane; the line itself is checked below
          // with every fabric entrance.
          if (entrance.fabricLine === undefined || !containsRegion(b.reserved, entrance.point))
            errors.push("urban-entrance");
          continue;
        }
        const a = p.accesses[entrance.accessIndex],
          end = evaluateAnchor(doc.paths[a.pathId], a),
          last = entrance.connector.at(-1)!;
        if (
          doc.paths[a.pathId].role !== "road" ||
          Math.hypot(end[0] - last[0], end[1] - last[1]) > 1e-5 ||
          !containsRegion(b.reserved, entrance.point)
        )
          errors.push("urban-entrance");
      }
    }
    // Lines moved to paths keep that road, and their joins end on a fabric line still drawn.
    for (const record of [...Object.values(doc.fabric?.districts ?? {}), ...Object.values(doc.fabric?.cells ?? {})])
      for (const l of record.detachedLines ?? [])
        if (
          doc.paths[l.pathId]?.role !== "road" ||
          l.joins.some(j => !fabricLine(doc.fabric, j.line) || isDetachedFabricLine(doc.fabric, j.line))
        )
          errors.push(`urban-fabric-detached-line:${l.pathId}`);
    // Detached houses keep their entrance on a fabric street or lane.
    for (const p of Object.values(doc.placements))
      for (const entrance of p.building?.entrances ?? []) {
        if (entrance.fabricLine === undefined) continue;
        const line = fabricLine(doc.fabric, entrance.fabricLine),
          last = entrance.connector.at(-1)!;
        if (!line || nearestOnPolyline(last, line.points).dist > FABRIC_ENTRANCE_TOLERANCE_METERS)
          errors.push(`urban-fabric-entrance:${p.id}`);
      }
    for (const c of u.checkpoints) {
      if (
        c.placementIds.some(
          id =>
            u.ownedPlacements.includes(id) &&
            c.id !== "housing" &&
            (c.id !== "facilities" || doc.placements[id]?.building?.kind !== "facility")
        )
      )
        errors.push("urban-stage-order");
      const allocation = allocateVectorResidents(
        doc,
        c.placementIds,
        r.requiredDwellings,
        housingTarget,
        c.id === "housing"
      );
      if (
        c.assignedDwellings !== allocation.assignedDwellings ||
        c.assignedPopulation !== allocation.assignedPopulation ||
        c.unplacedPopulation !== allocation.unplacedPopulation + coreUnplaced
      )
        errors.push("urban-stage-population");
    }
    if (
      u.assignments.some(
        a => !doc.placements[a.placementId] || a.dwellings > vectorPlacementDwellings(doc.placements[a.placementId])
      ) ||
      (doc.fabric
        ? // Fabric houses hold the rest; their shares are recomputed, never saved.
          (() => {
            const housing = u.checkpoints.find(c => c.id === "housing"),
              allocation = allocateVectorResidents(
                doc,
                housing?.placementIds ?? [],
                r.requiredDwellings,
                housingTarget,
                true
              );
            return (
              JSON.stringify(allocation.assignments) !== JSON.stringify(u.assignments) ||
              allocation.assignedDwellings !== r.assignedDwellings ||
              allocation.assignedPopulation !== r.assignedPopulation
            );
          })()
        : u.assignments.reduce((n, a) => n + a.dwellings, 0) !== r.assignedDwellings ||
          u.assignments.reduce((n, a) => n + a.population, 0) !== r.assignedPopulation)
    )
      errors.push("urban-assignment");
    // Generated houses may not overlap a placement's reserved land.
    if (doc.fabric) {
      const fabricHousesOverlap = vectorOccupiedSites({ ...doc, placements: {} }, "reserved").some(house =>
        tree
          .search({
            minX: Math.min(...house.outer.map(p => p[0])),
            minY: Math.min(...house.outer.map(p => p[1])),
            maxX: Math.max(...house.outer.map(p => p[0])),
            maxY: Math.max(...house.outer.map(p => p[1]))
          })
          .some(q => regionsOverlap([house], [q.polygon], 1e-5))
      );
      if (fabricHousesOverlap) errors.push("urban-overlap");
    }
  }
  return errors;
}
