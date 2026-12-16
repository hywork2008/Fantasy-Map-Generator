import { placementFootprint, placementHeight } from "@/buildings/placementModels";
import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { createUrbanPacker } from "@/city-editor/generators/vector/generation/urbanPacking";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import type { LandmarkAsset } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrban, VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { COMPOUND_HUT_MODEL_PREFIX } from "../generation/urbanCapacity";

/** The residential district of a compound's support huts (docs/plan/ce-meshless-burg-group-generation.md §4.0 (2) 4). */
export const COMPOUND_SUPPORT_DISTRICT_ID = "compound-support";

/** The massing height of each provisional compound building, by asset id: a model's height is its own. */
const MASSING_HEIGHTS = new Map<string, number>();

/** A building of plain rectangular footprint, its door in the middle of its front, kept `marginMeters` clear of its
 * neighbours. Drawn as its model where CE's placement catalogue has one of that id on that plot (the compound models,
 * `63-compound-campModels.ts`, docs/plan/ce-meshless-burg-group-generation.md G5), else as its massing (`provisional`),
 * `heightMeters` high. */
export function compoundAsset(
  id: string,
  name: string,
  width: number,
  depth: number,
  heightMeters: number,
  marginMeters: number,
  doorMeters = 1.2
): LandmarkAsset {
  const rect = (w: number, d: number): Point[] => [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2]
  ];
  MASSING_HEIGHTS.set(id, heightMeters);
  const footprint = placementFootprint(id, "low"),
    modelled =
      !!footprint &&
      Math.abs(footprint.halfX * 2 - width) < 1e-3 &&
      Math.abs(footprint.halfZ * 2 - depth) < 1e-3 &&
      placementHeight(id, "low");
  return {
    id,
    revision: "1",
    name,
    historicalPhase: "medieval",
    referenceSizeMeters: [width, depth],
    ...(modelled ? { bvModel: { id, quality: "low" as const, heightMeters: modelled } } : {}),
    dimensionSource: modelled
      ? "BV measured geometry at authored scale"
      : "Provisional compound dimensions (docs/plan/ce-meshless-burg-group-generation.md §5.2)",
    footprint: [{ outer: rect(width, depth), holes: [] }],
    minimumSite: [{ outer: rect(width + 2 * marginMeters, depth + 2 * marginMeters), holes: [] }],
    entrances: [{ id: "main", point: [0, -depth / 2], outward: [0, -1], widthMeters: doorMeters, required: true }],
    renderSvg: `<svg xmlns="http://www.w3.org/2000/svg"><rect x="${-width / 2}" y="${-depth / 2}" width="${width}" height="${depth}" fill="#c9b28a" stroke="#6d5a3c"/></svg>`,
    provenanceId: `compound:${id}`
  };
}

/** The land blocks nearest `near` first; a search tries the nearest few, then them all. */
const nearestBlocks = (blocks: VectorBlock[], near: Point) =>
  [...blocks].sort((a, b) => {
    const da = Math.min(...a.outer.map(p => Math.hypot(p[0] - near[0], p[1] - near[1]))),
      db = Math.min(...b.outer.map(p => Math.hypot(p[0] - near[0], p[1] - near[1])));
    return da - db || a.id.localeCompare(b.id);
  });

/**
 * Places one compound building on a road's frontage of the land blocks (`land`, else the skeleton's), as near `near`
 * as the frontage allows (the land blocks nearest it first, then any), clear of the roads, waters, sites and other buildings. The
 * placement is added to `doc` with the id `urban:<request id>`; undefined when no frontage takes it.
 */
export function placeCompoundBuilding(
  doc: VectorCityDocument,
  settings: VectorUrbanSettings,
  request: BVFacilityRequest,
  near: Point,
  land: VectorBlock[] = doc.generation?.blocks ?? []
): VectorPlacement | undefined {
  const blocks = nearestBlocks(land, near);
  for (const candidates of [blocks.slice(0, 3), blocks.slice(0, 12), blocks]) {
    if (!candidates.length) continue;
    const packer = createUrbanPacker(doc, candidates, settings, () => true);
    const placed = packer.place(request, "facility").placement;
    if (placed?.building && !request.asset.bvModel && MASSING_HEIGHTS.has(request.asset.id))
      placed.building.heightMeters = MASSING_HEIGHTS.get(request.asset.id);
    if (placed) return placed;
  }
  return undefined;
}

/** A support hut: one dwelling of one storey, wholly a home (plan §4.0 (2) 4, M3). */
const HUT = compoundAsset(`${COMPOUND_HUT_MODEL_PREFIX}cottage`, "Support hut", 6, 5, 4.5, 1.5);

/**
 * The support huts of a compound before its gate (plan §4.0 (2) 4): `dwellings` huts of one dwelling each on the
 * roads nearest `near`, in the compound's residential district. Returns the ids of those placed.
 */
export function placeSupportHuts(
  doc: VectorCityDocument,
  settings: VectorUrbanSettings,
  dwellings: number,
  near: Point,
  land?: VectorBlock[]
): string[] {
  const ids: string[] = [];
  for (let n = 0; n < dwellings; n++) {
    const p = placeCompoundBuilding(doc, settings, { id: `compound:hut:${n}`, asset: HUT }, near, land);
    if (!p?.building) break;
    const area = p.building.footprint.reduce((m, f) => m + regionArea(f), 0);
    p.building = {
      ...p.building,
      kind: "housing",
      districtId: COMPOUND_SUPPORT_DISTRICT_ID,
      dwellings: 1,
      storeys: 1,
      residentialShare: 1,
      floorFootprintMeters2: area
    };
    ids.push(p.id);
  }
  return ids;
}

/** The residential district the support huts belong to: the compound's land, the piece holding its centre. */
export function compoundSupportDistrict(
  doc: VectorCityDocument,
  domainOverride?: readonly VectorPolygon[]
): VectorUrban["districts"][number] {
  const site = doc.site!,
    source = domainOverride?.length ? domainOverride : site.domain,
    piece =
      source.find(d => pointInPolygon(site.center, d.outer)) ??
      [...source].sort((a, b) => regionArea(b) - regionArea(a))[0];
  return { id: COMPOUND_SUPPORT_DISTRICT_ID, use: "residential", inside: true, polygon: piece };
}
