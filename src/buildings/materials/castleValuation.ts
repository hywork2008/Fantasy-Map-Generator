import type {
  CastleKitInput,
  KitBastion,
  KitBridge,
  KitBuilding,
  KitGate,
  KitMotte,
  KitOutwork,
  KitPoint,
  KitTower,
  KitWall
} from "@/buildings/fortresses/castleKit";
import type {
  VectorCityDocument,
  VectorPath,
  VectorPlacement,
  VectorSegment
} from "@/city-editor/types/vector/document";
import type { MaterialValuationResult, ModelMaterialSpec, PhysicalMaterialBill, ValuationOptions } from "./types";
import {
  addPhysicalBills,
  evaluatePhysicalBill,
  FMG_PHYSICAL_PER_UNIT,
  SITE_PROCUREMENT_DAYS_PER_UNIT,
  scalePhysicalBill
} from "./valuation";

/**
 * Where the reference castles' stone and wood came from, for those whose source is known; the others take the
 * `castle-site-sourced` profile. Harlech: most from the site and quarries near by, some shipped from Anglesey and
 * Caernarfon. Conwy: most from clearing its own rock, so uncarted, with dressings from Creuddyn, Chester and the Wirral.
 */
export const REFERENCE_CASTLE_SOURCING: Readonly<
  Record<string, Pick<ValuationOptions, "siteSourcedShare" | "siteStoneHaulageSpPerTonne">>
> = {
  harlech: { siteSourcedShare: { stone: 0.9, lime: 0.9, wood: 0.8 } },
  conwy: { siteSourcedShare: { stone: 0.9, lime: 0.9, wood: 0.8 }, siteStoneHaulageSpPerTonne: 0 }
};

/**
 * Person-days a m3 of masonry took at Harlech in all, its quarrying, lime burning and felling included
 * (docs/plan/castle-valuation-from-materials.md §3.3).
 */
export const MASONRY_ALL_IN_DAYS_PER_M3 = 26;
const MASONRY_MATERIALS_PER_M3 = { stoneKg: 2_200, limeKg: 75, woodM3: 0.35, ironKg: 2 } as const;
/** The part of it that won the materials, had all of them been won on site; the rest is the building (§9.2). */
const MASONRY_PROCUREMENT_DAYS_PER_M3 =
  (MASONRY_MATERIALS_PER_M3.stoneKg / FMG_PHYSICAL_PER_UNIT.stone) * SITE_PROCUREMENT_DAYS_PER_UNIT.stone +
  (MASONRY_MATERIALS_PER_M3.limeKg / FMG_PHYSICAL_PER_UNIT.lime) * SITE_PROCUREMENT_DAYS_PER_UNIT.lime +
  (MASONRY_MATERIALS_PER_M3.woodM3 / FMG_PHYSICAL_PER_UNIT.wood) * SITE_PROCUREMENT_DAYS_PER_UNIT.wood;

/** Layer 1 physical materials and building labor per 1 m3 of structural volume (§3.3). */
export const MASONRY_PER_M3: Readonly<PhysicalMaterialBill> = {
  ...MASONRY_MATERIALS_PER_M3,
  laborPersonDays: MASONRY_ALL_IN_DAYS_PER_M3 - MASONRY_PROCUREMENT_DAYS_PER_M3
};

export const BRICK_MASONRY_PER_M3: Readonly<PhysicalMaterialBill> = {
  brickM3: 1.0,
  limeKg: 90,
  woodM3: 0.25,
  ironKg: 1,
  laborPersonDays: 16
};

export const TIMBER_PER_M3: Readonly<PhysicalMaterialBill> = {
  timberM3: 1.0,
  woodM3: 0.2,
  nailsKg: 3,
  ironKg: 2,
  laborPersonDays: 8
};

export const EARTHWORK_PER_M3: Readonly<PhysicalMaterialBill> = {
  earthworkM3: 1.0,
  woodM3: 0.05,
  ironKg: 0.5,
  laborPersonDays: 1.5
};

/** Medieval cast lead roofing sheet mass (~3 mm thick, 30-40 kg/m2). */
export const LEAD_ROOF_KG_PER_M2 = 35;

/** Mirrors `OUTWORK` in `src/buildings/fortresses/castleKit.ts` (widthMeters on KitOutwork is passage width). */
const OUTWORK_DIMENSIONS: Readonly<Record<KitOutwork["kind"], { thicknessMeters: number; heightMeters: number }>> = {
  barbican: { thicknessMeters: 1.4, heightMeters: 6.0 },
  ravelin: { thicknessMeters: 3.0, heightMeters: 3.5 }
};

/** Facility storey defaults mirroring `FORT_FACILITY_CATALOG` to keep `src/buildings/materials` free of CE runtime imports. */
const FORT_FACILITY_STOREYS: Readonly<Record<string, number>> = {
  "fort.keep-tower.small": 3,
  "fort.keep-tower.large": 4,
  "fort.officers-hall": 2,
  "fort.barracks.small": 2,
  "fort.barracks.medium": 2,
  "fort.barracks.large": 3,
  "fort.curtain-barracks.module": 2,
  "fort.gatehouse.small": 3,
  "fort.gatehouse.twin": 3,
  "fort.stables": 1,
  "fort.granary": 2,
  "fort.armory-smithy": 1,
  "fort.chapel": 1,
  "fort.infirmary": 2,
  "fort.well-cistern": 1,
  "fort.guard-post": 1,
  "fort.viaduct-pier.module": 1,
  "fort.stone-bridge.module": 1,
  "fort.drawbridge-span": 1,
  "fort.barbican-gate": 2
};

export interface CastleVolumeBreakdown {
  masonryM3: number;
  brickM3: number;
  timberM3: number;
  earthworkM3: number;
}

export type CastlePartCategory = "wall" | "tower" | "bastion" | "building" | "gate" | "outwork" | "motte" | "bridge";

export interface CastlePartEstimate {
  category: CastlePartCategory;
  id?: string;
  volumes: CastleVolumeBreakdown;
  physical: PhysicalMaterialBill;
}

export interface CastlePhysicalEstimate {
  volumes: CastleVolumeBreakdown;
  physical: PhysicalMaterialBill;
  parts: CastlePartEstimate[];
}

export interface CastleValuationResult extends MaterialValuationResult {
  volumes: CastleVolumeBreakdown;
  parts: readonly (CastlePartEstimate & { valuation: MaterialValuationResult })[];
}

export interface CastleEstimateOptions {
  /** Use brick instead of stone for masonry walls/bastions/buildings. Defaults to `"stone"`. */
  masonryKind?: "stone" | "brick";
  /**
   * Share of stone masonry volume laid as brick (lacing courses, e.g. `late-roman` town walls; see
   * `TOWN_WALL_BRICK_VOLUME_SHARE`). Ignored when `masonryKind` is `"brick"`. Defaults to 0
   * (docs/plan/castle-valuation-from-materials.md §9.3, Decision 12A).
   */
  brickVolumeShare?: number;
  /** Optional lookup for declared `ModelMaterialSpec` by `fortFacilityId` or `modelId`. */
  resolveDeclaredSpec?: (id: string) => ModelMaterialSpec | undefined;
  /** Optional wall-height overrides for document-based estimation (`VectorCityDocument`). */
  defaultWallHeights?: {
    innerMeters?: number;
    outerMeters?: number;
    singleMeters?: number;
  };
}

export interface CastleValuationOptions extends CastleEstimateOptions, ValuationOptions {}

function emptyVolumes(): CastleVolumeBreakdown {
  return { masonryM3: 0, brickM3: 0, timberM3: 0, earthworkM3: 0 };
}

function addVolumes(a: CastleVolumeBreakdown, b: CastleVolumeBreakdown): CastleVolumeBreakdown {
  return {
    masonryM3: a.masonryM3 + b.masonryM3,
    brickM3: a.brickM3 + b.brickM3,
    timberM3: a.timberM3 + b.timberM3,
    earthworkM3: a.earthworkM3 + b.earthworkM3
  };
}

function polygonArea(pts: readonly KitPoint[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

function polygonPerimeter(pts: readonly KitPoint[], closed = true): number {
  if (pts.length < 2) return 0;
  let len = 0;
  const count = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < count; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    len += Math.hypot(x2 - x1, y2 - y1);
  }
  return len;
}

/** Length of line segment `[a, b]` lying inside circle `(center, radius)`. */
export function segmentCircleOverlapLength(a: KitPoint, b: KitPoint, center: KitPoint, radius: number): number {
  if (radius <= 0) return 0;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const segLenSq = dx * dx + dy * dy;
  if (segLenSq <= 1e-9) return 0;

  const fx = a[0] - center[0];
  const fy = a[1] - center[1];
  const bCoeff = 2 * (fx * dx + fy * dy);
  const cCoeff = fx * fx + fy * fy - radius * radius;
  const disc = bCoeff * bCoeff - 4 * segLenSq * cCoeff;
  if (disc <= 0) return 0;

  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-bCoeff - sqrtDisc) / (2 * segLenSq);
  const t2 = (-bCoeff + sqrtDisc) / (2 * segLenSq);
  const lo = Math.max(0, Math.min(t1, t2));
  const hi = Math.min(1, Math.max(t1, t2));
  return hi > lo ? (hi - lo) * Math.sqrt(segLenSq) : 0;
}

/** Length of line segment `[a, b]` lying inside axis-aligned square `[cx - half, cx + half] x [cy - half, cy + half]`. */
export function segmentSquareOverlapLength(a: KitPoint, b: KitPoint, center: KitPoint, halfSide: number): number {
  if (halfSide <= 0) return 0;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const segLen = Math.hypot(dx, dy);
  if (segLen <= 1e-9) return 0;

  let tMin = 0;
  let tMax = 1;
  const clipAxis = (p0: number, d: number, minVal: number, maxVal: number): boolean => {
    if (Math.abs(d) <= 1e-9) return p0 >= minVal && p0 <= maxVal;
    const t0 = (minVal - p0) / d;
    const t1 = (maxVal - p0) / d;
    const lo = Math.min(t0, t1);
    const hi = Math.max(t0, t1);
    tMin = Math.max(tMin, lo);
    tMax = Math.min(tMax, hi);
    return tMax > tMin;
  };

  if (!clipAxis(a[0], dx, center[0] - halfSide, center[0] + halfSide)) return 0;
  if (!clipAxis(a[1], dy, center[1] - halfSide, center[1] + halfSide)) return 0;
  return (tMax - tMin) * segLen;
}

interface TowerFootprintForOverlap {
  center: KitPoint;
  radiusMeters: number;
  heightMeters: number;
  square: boolean;
}

/** Stone or brick masonry, and the brick share of stone masonry laid with brick lacing courses. */
interface MasonryMix {
  kind: "stone" | "brick";
  brickVolumeShare: number;
}

function masonryMixOf(options: CastleEstimateOptions): MasonryMix {
  const share = options.brickVolumeShare;
  return {
    kind: options.masonryKind ?? "stone",
    brickVolumeShare: typeof share === "number" && Number.isFinite(share) ? Math.max(0, Math.min(1, share)) : 0
  };
}

function masonryBillForVolume(
  volumeM3: number,
  mix: MasonryMix
): {
  volumes: CastleVolumeBreakdown;
  physical: PhysicalMaterialBill;
} {
  if (volumeM3 <= 0) return { volumes: emptyVolumes(), physical: {} };
  const brickM3 = mix.kind === "brick" ? volumeM3 : volumeM3 * mix.brickVolumeShare;
  const stoneM3 = volumeM3 - brickM3;
  return {
    volumes: { masonryM3: stoneM3, brickM3, timberM3: 0, earthworkM3: 0 },
    physical: addPhysicalBills(
      stoneM3 > 0 ? scalePhysicalBill(MASONRY_PER_M3, stoneM3) : {},
      brickM3 > 0 ? scalePhysicalBill(BRICK_MASONRY_PER_M3, brickM3) : {}
    )
  };
}

function estimateWallSegments(
  segments: readonly (readonly [KitPoint, KitPoint, number])[],
  thicknessMeters: number,
  heightMeters: number,
  material: "stone" | "timber",
  masonryKind: MasonryMix,
  towers: readonly TowerFootprintForOverlap[]
): CastlePartEstimate {
  let grossVol = 0;
  let overlapVol = 0;

  for (const [a, b, skirt] of segments) {
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen <= 0) continue;
    const effHeight = Math.max(0, heightMeters + Math.max(0, skirt));
    grossVol += segLen * thicknessMeters * effHeight;

    for (const tower of towers) {
      const overlapLen = tower.square
        ? segmentSquareOverlapLength(a, b, tower.center, tower.radiusMeters)
        : segmentCircleOverlapLength(a, b, tower.center, tower.radiusMeters);
      if (overlapLen > 0) {
        overlapVol += overlapLen * thicknessMeters * Math.min(effHeight, Math.max(0, tower.heightMeters));
      }
    }
  }

  const netVol = Math.max(0, grossVol - overlapVol);
  if (material === "timber") {
    const timberM3 = netVol * 0.6;
    return {
      category: "wall",
      volumes: { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 },
      physical: scalePhysicalBill(TIMBER_PER_M3, timberM3)
    };
  }

  const m = masonryBillForVolume(netVol, masonryKind);
  return { category: "wall", volumes: m.volumes, physical: m.physical };
}

function estimateKitWall(
  wall: KitWall,
  masonryKind: MasonryMix,
  towers: readonly TowerFootprintForOverlap[]
): CastlePartEstimate {
  const pts = wall.line;
  const segCount = wall.closed ? pts.length : Math.max(0, pts.length - 1);
  const segments: [KitPoint, KitPoint, number][] = [];
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const skirt = wall.segmentSkirtMeters?.[i] ?? wall.skirtMeters ?? 0;
    segments.push([a, b, skirt]);
  }
  return estimateWallSegments(segments, wall.thicknessMeters, wall.heightMeters, wall.material, masonryKind, towers);
}

function estimateKitTower(tower: KitTower, masonryKind: MasonryMix): CastlePartEstimate {
  const isSquare = tower.kind === "square" || tower.kind === "watch";
  const area = isSquare ? (2 * tower.radiusMeters) ** 2 : Math.PI * tower.radiusMeters ** 2;
  const totalHeight = Math.max(0, tower.heightMeters + Math.max(0, tower.skirtMeters ?? 0));

  if (tower.kind === "watch") {
    const timberM3 = area * totalHeight * 0.25;
    return {
      category: "tower",
      volumes: { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 },
      physical: scalePhysicalBill(TIMBER_PER_M3, timberM3)
    };
  }

  const masonryM3 = area * totalHeight * 0.55;
  const storeys = Math.max(1, Math.floor(tower.heightMeters / 4.0));
  const timberM3 = area * storeys * 0.08;
  const leadKg = tower.kind === "drum" || tower.kind === "square" ? area * 0.6 * LEAD_ROOF_KG_PER_M2 : 0;

  const m = masonryBillForVolume(masonryM3, masonryKind);
  const t = scalePhysicalBill(TIMBER_PER_M3, timberM3);
  return {
    category: "tower",
    volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 }),
    physical: addPhysicalBills(m.physical, t, leadKg > 0 ? { leadKg } : undefined)
  };
}

function estimateKitBastion(bastion: KitBastion, masonryKind: MasonryMix): CastlePartEstimate {
  const area = polygonArea(bastion.outline);
  const perimeter = polygonPerimeter(bastion.outline, true);
  const h = Math.max(0, bastion.heightMeters);
  const revetVol = perimeter * 2.0 * h;
  const earthVol = Math.max(0, area * h - revetVol);

  const m = masonryBillForVolume(revetVol, masonryKind);
  const e = scalePhysicalBill(EARTHWORK_PER_M3, earthVol);
  return {
    category: "bastion",
    volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3: 0, earthworkM3: earthVol }),
    physical: addPhysicalBills(m.physical, e)
  };
}

function estimateKitBuilding(
  building: KitBuilding,
  masonryKind: MasonryMix,
  options: CastleEstimateOptions
): CastlePartEstimate {
  const id = building.fortFacilityId;
  if (id && options.resolveDeclaredSpec) {
    const declared = options.resolveDeclaredSpec(id);
    if (declared) {
      return {
        category: "building",
        id,
        volumes: emptyVolumes(),
        physical: addPhysicalBills(declared.structure)
      };
    }
  }

  const area = polygonArea(building.outline);
  const perimeter = polygonPerimeter(building.outline, true);
  const h = Math.max(0, building.heightMeters);
  const effH = h + Math.max(0, building.skirtMeters ?? 0);
  const storeys = (id ? FORT_FACILITY_STOREYS[id] : undefined) ?? Math.max(1, Math.floor(h / 3.5));

  // Well & cistern
  if (id === "fort.well-cistern" || building.roof === "well") {
    const m = masonryBillForVolume(35, masonryKind);
    const t = scalePhysicalBill(TIMBER_PER_M3, 3);
    const e = scalePhysicalBill(EARTHWORK_PER_M3, 80);
    return {
      category: "building",
      id,
      volumes: { ...m.volumes, timberM3: 3, earthworkM3: 80 },
      physical: addPhysicalBills(m.physical, t, e)
    };
  }

  // Bridge modules passed as buildings
  if (id === "fort.viaduct-pier.module") {
    const vol = area * effH;
    const m = masonryBillForVolume(vol, masonryKind);
    return { category: "building", id, volumes: m.volumes, physical: m.physical };
  }
  if (id === "fort.stone-bridge.module") {
    const vol = area * effH * 0.45;
    const m = masonryBillForVolume(vol, masonryKind);
    return { category: "building", id, volumes: m.volumes, physical: m.physical };
  }
  if (id === "fort.drawbridge-span") {
    const timberM3 = area * 0.45;
    return {
      category: "building",
      id,
      volumes: { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 },
      physical: addPhysicalBills(scalePhysicalBill(TIMBER_PER_M3, timberM3), { ironKg: 300 })
    };
  }

  // Heavy masonry: keeps, gatehouses, barbican gate, guard post
  if (
    building.kind === "keep" ||
    id === "fort.keep-tower.small" ||
    id === "fort.keep-tower.large" ||
    id === "fort.gatehouse.small" ||
    id === "fort.gatehouse.twin" ||
    id === "fort.barbican-gate" ||
    id === "fort.guard-post"
  ) {
    const masonryVol = area * effH * 0.45;
    const timberM3 = area * storeys * 0.12;
    const leadKg = building.roof === "battlements" ? area * 0.7 * LEAD_ROOF_KG_PER_M2 : 0;
    const isGatehouse = id === "fort.gatehouse.small" || id === "fort.gatehouse.twin" || id === "fort.barbican-gate";
    const m = masonryBillForVolume(masonryVol, masonryKind);
    const t = scalePhysicalBill(TIMBER_PER_M3, timberM3);
    return {
      category: "building",
      id,
      volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 }),
      physical: addPhysicalBills(
        m.physical,
        t,
        leadKg > 0 ? { leadKg } : undefined,
        isGatehouse ? { ironKg: 500 } : undefined
      )
    };
  }

  // Timber-dominant: stables, timber keep
  if (building.kind === "timber-keep" || id === "fort.stables") {
    const masonryVol = id === "fort.stables" ? perimeter * 0.5 * 1.5 : 0;
    const timberM3 = area * (storeys * 0.18 + 0.22);
    const roofArea = area * 1.25;
    const m = masonryBillForVolume(masonryVol, masonryKind);
    const t = scalePhysicalBill(TIMBER_PER_M3, timberM3);
    return {
      category: "building",
      id,
      volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 }),
      physical: addPhysicalBills(m.physical, t, { roofTileM2: roofArea })
    };
  }

  // Halls, chapels, residences
  if (
    building.kind === "hall" ||
    building.kind === "chapel" ||
    building.kind === "residence" ||
    id === "fort.officers-hall" ||
    id === "fort.chapel"
  ) {
    const masonryVol = perimeter * 0.9 * effH * 0.85;
    const timberM3 = area * (storeys * 0.1 + 0.18);
    const isChapel = building.kind === "chapel" || id === "fort.chapel";
    const roofExtra: PhysicalMaterialBill = isChapel
      ? { leadKg: area * 1.1 * LEAD_ROOF_KG_PER_M2 }
      : { roofTileM2: area * 1.25 };
    const m = masonryBillForVolume(masonryVol, masonryKind);
    const t = scalePhysicalBill(TIMBER_PER_M3, timberM3);
    return {
      category: "building",
      id,
      volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 }),
      physical: addPhysicalBills(m.physical, t, roofExtra)
    };
  }

  // Barracks & logistics (stone walls + timber floors/roof)
  const masonryVol = perimeter * 0.65 * effH * 0.85 + (id === "fort.armory-smithy" ? 6 : 0);
  const timberM3 = area * (storeys * 0.1 + 0.15);
  const m = masonryBillForVolume(masonryVol, masonryKind);
  const t = scalePhysicalBill(TIMBER_PER_M3, timberM3);
  return {
    category: "building",
    id,
    volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 }),
    physical: addPhysicalBills(m.physical, t, { roofTileM2: area * 1.25 })
  };
}

function estimateKitGate(gate: KitGate, masonryKind: MasonryMix): CastlePartEstimate {
  if (gate.material === "timber") {
    return {
      category: "gate",
      volumes: { masonryM3: 0, brickM3: 0, timberM3: 3, earthworkM3: 0 },
      physical: addPhysicalBills(scalePhysicalBill(TIMBER_PER_M3, 3), { ironKg: 100 })
    };
  }
  const m = masonryBillForVolume(15, masonryKind);
  const t = scalePhysicalBill(TIMBER_PER_M3, 4);
  return {
    category: "gate",
    volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3: 4, earthworkM3: 0 }),
    physical: addPhysicalBills(m.physical, t, { ironKg: 400 })
  };
}

function estimateKitOutwork(outwork: KitOutwork, masonryKind: MasonryMix): CastlePartEstimate {
  const dims = OUTWORK_DIMENSIONS[outwork.kind];
  const perimeter = polygonPerimeter(outwork.outline, true);
  // `outwork.widthMeters` is the passage opening width (castleKit.ts L539-570).
  const effLen = Math.max(0, perimeter - outwork.passages.length * Math.max(0, outwork.widthMeters));
  const effHeight = dims.heightMeters + Math.max(0, outwork.skirtMeters ?? 0);
  const grossVol = effLen * dims.thicknessMeters * effHeight;

  if (outwork.kind === "ravelin") {
    const masonryVol = grossVol * 0.35;
    const earthVol = grossVol * 0.65;
    const m = masonryBillForVolume(masonryVol, masonryKind);
    const e = scalePhysicalBill(EARTHWORK_PER_M3, earthVol);
    return {
      category: "outwork",
      volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3: 0, earthworkM3: earthVol }),
      physical: addPhysicalBills(m.physical, e)
    };
  }

  const m = masonryBillForVolume(grossVol, masonryKind);
  return { category: "outwork", volumes: m.volumes, physical: m.physical };
}

function estimateKitMotte(motte: KitMotte): CastlePartEstimate {
  const h = Math.max(0, motte.heightMeters);
  const r1 = Math.max(0, motte.baseRadiusMeters);
  const r2 = Math.max(0, motte.summitRadiusMeters);
  const earthworkM3 = ((Math.PI * h) / 3) * (r1 * r1 + r1 * r2 + r2 * r2);
  return {
    category: "motte",
    volumes: { masonryM3: 0, brickM3: 0, timberM3: 0, earthworkM3 },
    physical: scalePhysicalBill(EARTHWORK_PER_M3, earthworkM3)
  };
}

function estimateKitBridge(bridge: KitBridge, masonryKind: MasonryMix): CastlePartEstimate {
  const len = Math.hypot(bridge.to[0] - bridge.from[0], bridge.to[1] - bridge.from[1]);
  const w = Math.max(0, bridge.widthMeters);
  const deckAvg = (bridge.fromMeters + bridge.toMeters) * 0.5;
  const pierHeight = bridge.pierFloorMeters !== undefined ? Math.max(0, deckAvg - bridge.pierFloorMeters) : 6;
  const kind = bridge.kind ?? "ramp";

  if (kind === "drawbridge") {
    const timberM3 = len * w * 0.45;
    return {
      category: "bridge",
      volumes: { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 },
      physical: addPhysicalBills(scalePhysicalBill(TIMBER_PER_M3, timberM3), { ironKg: 300 })
    };
  }
  if (kind === "viaduct") {
    const vol = len * w * (2.5 + 0.35 * pierHeight);
    const m = masonryBillForVolume(vol, masonryKind);
    return { category: "bridge", volumes: m.volumes, physical: m.physical };
  }
  if (kind === "stone-arch") {
    const vol = len * w * 2.2;
    const m = masonryBillForVolume(vol, masonryKind);
    return { category: "bridge", volumes: m.volumes, physical: m.physical };
  }
  if (bridge.material === "timber") {
    const timberM3 = len * w * 0.5;
    return {
      category: "bridge",
      volumes: { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 },
      physical: scalePhysicalBill(TIMBER_PER_M3, timberM3)
    };
  }
  const vol = len * w * 1.4;
  const m = masonryBillForVolume(vol, masonryKind);
  return { category: "bridge", volumes: m.volumes, physical: m.physical };
}

/** Layer 1 physical bill estimation for a parametric `CastleKitInput`. */
export function estimateCastleKitPhysicalBill(
  input: CastleKitInput,
  options: CastleEstimateOptions = {}
): CastlePhysicalEstimate {
  const masonryKind = masonryMixOf(options);
  const parts: CastlePartEstimate[] = [];

  const towerOverlaps: TowerFootprintForOverlap[] = input.towers.map(t => ({
    center: t.at,
    radiusMeters: t.radiusMeters,
    heightMeters: t.heightMeters + Math.max(0, t.skirtMeters ?? 0),
    square: t.kind === "square" || t.kind === "watch"
  }));

  if (input.motte) parts.push(estimateKitMotte(input.motte));
  for (const wall of input.walls) parts.push(estimateKitWall(wall, masonryKind, towerOverlaps));
  for (const tower of input.towers) parts.push(estimateKitTower(tower, masonryKind));
  for (const bastion of input.bastions) parts.push(estimateKitBastion(bastion, masonryKind));
  for (const building of input.buildings) parts.push(estimateKitBuilding(building, masonryKind, options));
  for (const gate of input.gates) parts.push(estimateKitGate(gate, masonryKind));
  for (const outwork of input.outworks) parts.push(estimateKitOutwork(outwork, masonryKind));
  for (const bridge of input.bridges ?? []) parts.push(estimateKitBridge(bridge, masonryKind));

  let volumes = emptyVolumes();
  for (const part of parts) volumes = addVolumes(volumes, part.volumes);
  const physical = addPhysicalBills(...parts.map(p => p.physical));
  return { volumes, physical, parts };
}

/** The castle's value, and its parts'. The overhead is the whole site's: the parts share it by their labor. */
function evaluateCastleEstimate(
  estimate: CastlePhysicalEstimate,
  options: CastleValuationOptions
): CastleValuationResult {
  const total = evaluatePhysicalBill(estimate.physical, options, "castle-site-sourced");
  const overheadPerLaborSp = total.laborValueSp > 0 ? total.siteOverheadValueSp / total.laborValueSp : 0;
  const parts = estimate.parts.map(part => {
    const own = evaluatePhysicalBill(part.physical, { ...options, laborShareOfTotal: 1 }, "castle-site-sourced");
    const siteOverheadValueSp = own.laborValueSp * overheadPerLaborSp;
    return {
      ...part,
      valuation: { ...own, siteOverheadValueSp, totalValueSp: own.totalValueSp + siteOverheadValueSp }
    };
  });
  return { ...total, volumes: estimate.volumes, parts };
}

/** Evaluates a `CastleKitInput` into Layer 1 physical bill + Layer 2 FMG units and SP value. */
export function evaluateCastleKit(input: CastleKitInput, options: CastleValuationOptions = {}): CastleValuationResult {
  const estimate = estimateCastleKitPhysicalBill(input, options);
  return evaluateCastleEstimate(estimate, options);
}

function sampleSegmentLines(seg: VectorSegment): [KitPoint, KitPoint][] {
  if (seg.kind === "line") return [[seg.from, seg.to]];
  // Approximate cubic curve with 8 chords for wall length & tower overlap.
  const steps = 8;
  const out: [KitPoint, KitPoint][] = [];
  let prev: KitPoint = seg.from;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x =
      u * u * u * seg.from[0] +
      3 * u * u * t * seg.control1[0] +
      3 * u * t * t * seg.control2[0] +
      t * t * t * seg.to[0];
    const y =
      u * u * u * seg.from[1] +
      3 * u * u * t * seg.control1[1] +
      3 * u * t * t * seg.control2[1] +
      t * t * t * seg.to[1];
    const next: KitPoint = [x, y];
    out.push([prev, next]);
    prev = next;
  }
  return out;
}

function wallPathSegments(path: VectorPath): [KitPoint, KitPoint][] {
  if (path.source.kind === "curve") {
    const out: [KitPoint, KitPoint][] = [];
    for (const seg of path.source.segments) out.push(...sampleSegmentLines(seg));
    return out;
  }
  // Preset polygon / rectangle / ellipse approximation.
  const { center, widthMeters, heightMeters, bearingDegrees } = path.source;
  const sides =
    path.source.preset === "polygon" ? Math.max(3, path.source.sides) : path.source.preset === "rectangle" ? 4 : 24;
  const rad = (bearingDegrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = widthMeters * 0.5;
  const ry = heightMeters * 0.5;
  const pts: KitPoint[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (2 * Math.PI * i) / sides + (sides === 4 ? Math.PI / 4 : 0);
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    pts.push([center[0] + lx * cos - ly * sin, center[1] + lx * sin + ly * cos]);
  }
  const out: [KitPoint, KitPoint][] = [];
  for (let i = 0; i < pts.length; i++) out.push([pts[i], pts[(i + 1) % pts.length]]);
  return out;
}

function placementFootprint(p: VectorPlacement): KitPoint[] {
  if (p.site?.outer && p.site.outer.length >= 3) return p.site.outer;
  const fp = p.display?.footprint?.[0];
  return fp && fp.length >= 3 ? fp : [];
}

function inferWallHeightMeters(
  path: VectorPath,
  doc: VectorCityDocument,
  overrides?: CastleEstimateOptions["defaultWallHeights"]
): number {
  const circuits = Object.values(doc.connections?.circuits ?? {});
  const circuit = circuits.find(c => c.pathId === path.id);
  const hasParent = Boolean(circuit?.parentCircuitId);
  const hasChild = Boolean(circuit && circuits.some(c => c.parentCircuitId === circuit.id));
  if (hasParent) return overrides?.innerMeters ?? 11;
  if (hasChild || path.id.includes("outer") || path.id.includes("town")) return overrides?.outerMeters ?? 8;
  return overrides?.singleMeters ?? 10;
}

/** Layer 1 physical bill estimation for a saved `VectorCityDocument` (including reference castles). */
export function estimateDocumentCastlePhysicalBill(
  doc: VectorCityDocument,
  options: CastleEstimateOptions = {}
): CastlePhysicalEstimate {
  const masonryKind = masonryMixOf(options);
  const parts: CastlePartEstimate[] = [];

  const placements = Object.values(doc.placements ?? {});
  const massingStructures = placements.filter(
    p => p.display?.provenance === "massing" && !p.id.startsWith("reference:house:")
  );

  // Build tower footprints for wall-tower overlap subtraction.
  const towerOverlaps: TowerFootprintForOverlap[] = [];
  for (const p of massingStructures) {
    const fp = placementFootprint(p);
    const area = polygonArea(fp);
    const h = Math.max(0, p.display?.heightMeters ?? 0);
    if (area <= 0 || h <= 0) continue;
    if (area < 120) {
      towerOverlaps.push({
        center: p.position,
        radiusMeters: Math.sqrt(area / Math.PI),
        heightMeters: h,
        square: false
      });
    }
  }

  // Curtain walls
  const walls = Object.values(doc.paths ?? {}).filter(p => p.role === "wall");
  for (const wall of walls) {
    const thickness = Math.max(0, (wall.width?.leftMeters ?? 1.5) + (wall.width?.rightMeters ?? 1.5));
    const height = inferWallHeightMeters(wall, doc, options.defaultWallHeights);
    const segs = wallPathSegments(wall).map(([a, b]) => [a, b, 0] as const);
    const est = estimateWallSegments(segs, thickness, height, "stone", masonryKind, towerOverlaps);
    parts.push({ ...est, id: wall.id });
  }

  // Massing towers, keeps, gatehouses
  for (const p of massingStructures) {
    if (options.resolveDeclaredSpec) {
      const declared = options.resolveDeclaredSpec(p.modelId);
      if (declared) {
        parts.push({
          category: "building",
          id: p.id,
          volumes: emptyVolumes(),
          physical: addPhysicalBills(declared.structure)
        });
        continue;
      }
    }
    const fp = placementFootprint(p);
    const area = polygonArea(fp);
    const h = Math.max(0, p.display?.heightMeters ?? 0);
    if (area <= 0 || h <= 0) continue;
    const isTower = area < 120;
    const fillRatio = isTower ? 0.55 : 0.45;
    const masonryM3 = area * h * fillRatio;
    const storeys = Math.max(1, Math.floor(h / 4.0));
    const timberM3 = area * storeys * (isTower ? 0.08 : 0.12);
    const leadKg = area * (isTower ? 0.6 : 0.7) * LEAD_ROOF_KG_PER_M2;
    const m = masonryBillForVolume(masonryM3, masonryKind);
    const t = scalePhysicalBill(TIMBER_PER_M3, timberM3);
    parts.push({
      category: isTower ? "tower" : "building",
      id: p.id,
      volumes: addVolumes(m.volumes, { masonryM3: 0, brickM3: 0, timberM3, earthworkM3: 0 }),
      physical: addPhysicalBills(m.physical, t, { leadKg })
    });
  }

  // Gates
  const gates = Object.values(doc.connections?.gates ?? {});
  for (const gate of gates) {
    const est = estimateKitGate(
      {
        at: [0, 0],
        wallAngle: 0,
        widthMeters: gate.widthMeters,
        wallHeightMeters: 10,
        wallThicknessMeters: 3,
        material: "stone"
      },
      masonryKind
    );
    parts.push({ ...est, id: gate.id });
  }

  let volumes = emptyVolumes();
  for (const part of parts) volumes = addVolumes(volumes, part.volumes);
  const physical = addPhysicalBills(...parts.map(p => p.physical));
  return { volumes, physical, parts };
}

/** Evaluates a saved `VectorCityDocument` into Layer 1 physical bill + Layer 2 FMG units and SP value. */
export function evaluateDocumentCastle(
  doc: VectorCityDocument,
  options: CastleValuationOptions = {}
): CastleValuationResult {
  const estimate = estimateDocumentCastlePhysicalBill(doc, options);
  return evaluateCastleEstimate(estimate, options);
}
