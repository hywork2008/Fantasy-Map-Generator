import type { ElevationPreset } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { PointTerrainPart, TerrainTemplateId } from "@/city-editor/types/terrain";

/**
 * A broad landform of the mesh editor's elevation presets, as a smooth function of the point
 * (docs/plan/ce-meshless-natural-relief.md §6.2).
 */
export interface VectorReliefPresetPart {
  kind: "preset";
  preset: Exclude<ElevationPreset, "flat">;
  center: Point;
  /** Downhill (slope) or valley-axis bearing, radians from +X, counter-clockwise in plan metres. */
  azimuthRadians: number;
  /** Half the span the landform rises over. */
  halfMeters: number;
  /** Height from the low ground to the high ground. */
  amplitudeMeters: number;
}

/** FMG's coarse height lattice, interpolated bicubically so its 17×17 points leave no creases. */
export interface VectorReliefLatticePart {
  kind: "lattice";
  origin: Point;
  spacingMeters: number;
  columns: number;
  rows: number;
  elevationsMeters: number[];
}

/**
 * Local natural landform created for a castle site (low hill, steep hill, or asymmetric cliff/crag),
 * independent of city-wide elevation presets and allowed to deviate from coarse FMG cell elevations
 * (ce-meshless-castle-placement-variants.md §6.4).
 */
export interface VectorReliefCastleLandformPart {
  kind: "castle-landform";
  variant: "low-hill" | "steep-hill" | "cliff-crag";
  center: Point;
  /** Summit plateau radius (m) enclosing the castle footprint. */
  summitRadiusMeters: number;
  /** Foot radius (m) where the landform blends smoothly back to 0. */
  baseRadiusMeters: number;
  /** Peak rise above surrounding natural ground (m). */
  riseMeters: number;
  /** Approach bearing (radians from +X) along which a cliff-crag offers a gentler ridge/ramp. */
  approachRadians: number;
  /** Optional polygonal cliff/ridge summit outline matched to an irregular terrain-hugging curtain wall. */
  summitPolygon?: Point[];
  /**
   * Level ground before the gate (docs/plan/ce-meshless-fort-approach-consistency.md §6): the summit carried out along
   * `approachRadians` for `lengthMeters`, `halfWidthMeters` either side of the axis, so the gate approach's ditch,
   * bridge and barbican stand at the gate's level; beyond, it falls to the foot. A spur's neck on a steep hill or a crag,
   * an apron on a low hill. `origin`, the middle of the precinct side the gate opens on, carries the axis and starts the
   * length (where absent the axis runs through the landform's centre and the length starts at the summit's edge).
   * Absent in documents saved before it.
   */
  front?: { lengthMeters: number; halfWidthMeters: number; origin?: Point };
}

/**
 * How a rock mass falls from its brow to the ground (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §6.3).
 * `cliff`: a face at `batterDegrees` from the horizontal, its lowest `talusDropShare` of the drop eased out over
 * `talusRunMeters` of scree; `steep`: one even slope; `slope`: a smooth fall over `runMeters`.
 * A cliff with `bandMeters` falls as rock pitches of that height, each followed by a ledge `ledgeRunMeters` wide
 * (8 where absent) at `LEDGE_DEGREES`: a crag of rock bands rather than one wall (stepped castle §9.1).
 */
export type VectorRockFace =
  | {
      kind: "cliff";
      batterDegrees: number;
      talusRunMeters: number;
      talusDropShare: number;
      bandMeters?: number;
      ledgeRunMeters?: number;
    }
  | { kind: "steep"; slopeDegrees: number }
  | { kind: "slope"; runMeters: number };

/**
 * A natural rock mass: a level summit inside its brow, falling to the ground by the faces of its edges
 * (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §6). It is not added to the other parts: the ground is the
 * higher of the two, so its summit stays level whatever lies under it.
 */
export interface VectorReliefRockMassPart {
  kind: "rock-mass";
  id: string;
  /** The summit's brow (cliff top): a closed ring of 3 to 96 points. */
  brow: Point[];
  /** Absolute summit level. */
  summitMeters: number;
  /** Lower level shoulders (a lower ward's ground), each falling by its `face` (`defaultFace` where absent) from its
   * own brow. At most 3. */
  terraces?: { brow: Point[]; levelMeters: number; face?: VectorRockFace }[];
  /** Faces of runs of the brow's edges: edge `i` runs from `brow[i]` to `brow[i + 1]`, `from..to` inclusive, wrapping
   * when `from > to`. Edges no run names fall by `defaultFace`. */
  faces: { from: number; to: number; face: VectorRockFace }[];
  defaultFace: VectorRockFace;
  /** Ways up: along each line, from its first point outward, the ground falls from `startMeters` (the summit where
   * absent; a terrace's level for a way from a terrace) at `gradePercent`, its sides at `sideDegrees` (45 where
   * absent: a spur's natural flanks are gentler), wherever the faces would fall faster. Retained for save
   * compatibility; newly generated forts omit pre-carved switchback tails (redesign §4.3). */
  access?: { line: Point[]; widthMeters: number; gradePercent: number; startMeters?: number; sideDegrees?: number }[];
  /** Bearing (radians from +X) down the natural approach spur from the summit brow (redesign R1). */
  accessBearing?: number;
  /**
   * Natural spurs (ridges) the mass carries down from its brow: along each line, from its first point outward, the
   * crest falls from `startMeters` at `gradePercent`, rounded over `crestWidthMeters` (widening by a tenth of the
   * distance out), its flanks at `flankDegrees`, wherever that stands higher than the faces. Behind its first point it
   * adds nothing, so the cliffs round the summit stay. At most 4. Absent in documents saved before it.
   */
  spurs?: {
    line: Point[];
    startMeters: number;
    gradePercent: number;
    crestWidthMeters: number;
    flankDegrees: number;
  }[];
  /**
   * A rounded crown (stepped castle §9.1): past the summit's brow the ground first falls `dropMeters` over `runMeters`,
   * steepening as it goes, before the faces take the rest of the drop. Absent: the faces start at the brow.
   * `cliffRunMeters` (castle scarp §6.1): past a cliff the crown is only this wide, its drop scaled with it, so the
   * cliff starts just outside the brow; absent, every face has the full crown.
   */
  crown?: { dropMeters: number; runMeters: number; cliffRunMeters?: number };
  /** Seeded roughness: the brow recedes inward by up to `browMeters`, the faces vary by up to `faceMeters`. */
  roughness?: { browMeters: number; faceMeters: number; seed: number };
}

export type VectorReliefPart =
  | PointTerrainPart
  | VectorReliefPresetPart
  | VectorReliefLatticePart
  | VectorReliefCastleLandformPart
  | VectorReliefRockMassPart;

/** What a platform's edge shows (stepped castle §5.4): dressed stone, the rock cut back, or an earth bank. */
export type VectorEarthworkFace = "masonry" | "rock" | "earth";

/**
 * Earth people moved: they change the ground (§4.1). A motte is a flat-topped cone; a ditch a trench of
 * level floor with sloping sides along a line or ring; a platform the level ground of a castle (P9h-2); a scarp the
 * ground cut away outside a castle's curtain (castle scarp §7).
 */
export type VectorEarthwork =
  | {
      kind: "platform";
      id: string;
      ownerId?: string;
      /** The level ground's outline. */
      outline: Point[];
      /** Absolute level of the platform. */
      levelMeters: number;
      /** A cliff stands at its edge; a slope falls to the natural ground over `runMeters` beyond it. */
      edge: "cliff" | "slope";
      runMeters: number;
      /** A road up to it: along this line the platform falls to the natural ground over `rampRunMeters`, an earth
       * ramp, whatever its edge. */
      ramp?: Point[];
      rampRunMeters?: number;
      /** What its edge shows (a stepped castle's tier, §5.4); without it a cliff is rock and a slope earth. */
      face?: VectorEarthworkFace;
    }
  | {
      kind: "mound";
      id: string;
      ownerId?: string;
      center: Point;
      summitRadiusMeters: number;
      baseRadiusMeters: number;
      /** Absolute summit level. */
      summitMeters: number;
    }
  | {
      kind: "ditch";
      id: string;
      ownerId?: string;
      line: Point[];
      closed: boolean;
      /** Width at the lip. */
      widthMeters: number;
      /** Absolute level of the floor; its lowest where `floorsMeters` gives it along the line. */
      floorMeters: number;
      /** The floor's level at each point of `line`, straight between them: a dry ditch that follows sloping ground.
       * Absent: level at `floorMeters`. */
      floorsMeters?: number[];
      /** Width of the level floor. */
      floorWidthMeters: number;
    }
  | {
      /**
       * A scarp (castle scarp §7, 切岸): outside a castle's curtain the ground is cut, never raised, below a profile
       * hung from the wall's footing: level for `bermMeters` (half the wall plus its berm), then a face at
       * `faceDegrees` down `faceMeters`, then a slope at `slopeDegrees`, out to each point's toe, where the profile
       * meets the ground it was cut from.
       */
      kind: "scarp";
      id: string;
      ownerId?: string;
      /** The curtain's course, closed (first point not repeated), every ~4 m: 3 to 400 points. */
      ring: Point[];
      /** The wall's footing level at each point of `ring`. */
      levelsMeters: number[];
      /** How far out from each point of `ring` (from the curtain's line) the scarp reaches (§7.1 toe). */
      toeMeters: number[];
      /**
       * The most the profile falls below the footing at each point of `ring` (§18, K6): `0` on the gentle side (only
       * ground above the footing is cut), the face's height where the ground falls too gently for the slope below
       * it (a lower terrace, not a ditch), `null` where the profile falls on unbounded. Absent: unbounded everywhere.
       */
      dropLimitMeters?: (number | null)[];
      bermMeters: number;
      faceDegrees: number;
      faceMeters: number;
      slopeDegrees: number;
      /** Closed outlines where the ground is left as it is (the way out of the gate, §7.6); the cut eases back to
       * the ground over `SCARP_OPENING_EASE_METERS` round them. */
      openings?: Point[][];
      /** Lowest the scarp cuts (still water's surface plus a margin, §7.5). */
      floorMeters?: number;
      /** What its face shows. */
      face?: VectorEarthworkFace;
    }
  | {
      kind: "road-grade";
      id: string;
      ownerId?: string;
      /** Centreline of the confirmed road that the earthwork grades. */
      line: Point[];
      /** Target roadbed elevation (m) at each vertex of `line`. */
      elevationsMeters: number[];
      /** Full roadbed width (m). */
      widthMeters: number;
      /** Lateral bank width (m) over which cut/fill blends smoothly back into natural ground. */
      bankWidthMeters: number;
      /**
       * Most the roadbed may stand over the ground (m); unset is the cut's 1.5 m. A castle's road raises more below its
       * gate, where it comes down from the gate's floor onto the slope (redesign N2).
       */
      maxFillMeters?: number;
      /** Most the roadbed may be cut into the ground (m); unset is 1.5 m. */
      maxCutMeters?: number;
      /**
       * The road whose height this is (docs/plan/ce-meshless-natural-fort-terrain.md §6.3): the ground, the 3D road and
       * the audits all read `elevationsMeters`, and nothing grades that road again. Unset on documents saved before.
       */
      pathId?: string;
    };

/** How rivers shape the terrain (`carve-valley` opens a 1:6 valley; `follow-heightmap` grades only narrow banks). */
export type VectorReliefChannelMode = "carve-valley" | "follow-heightmap";
/** How still waters meet land (`ease-land` grades land down at 1:6; `heightmap-level` preserves heightmap cliffs). */
export type VectorReliefShoreMode = "ease-land" | "heightmap-level";

/** A manually placed terrain water source driving Fill-Spill lake & river formation. */
export interface VectorWaterSource {
  id: string;
  /** World coordinates (m). */
  position: Point;
  /** Relative water discharge (0.1..200, default 5.0). Governs lake equilibrium area, spillover, and river width. */
  discharge: number;
  /** Optional source kind (`spring` or `inflow`). */
  kind?: "spring" | "inflow";
}

/** Natural relief of a meshless city (docs/plan/ce-meshless-natural-relief.md §8). The ground is a function of the
 * point; no lattice is stored. */
export interface VectorRelief {
  version: 1;
  /** Where the landform came from: the city's settings, or the FMG map's heights. */
  source: "settings" | "fmg";
  seed: number;
  /** The mesh editor's terrain template the landform drew on, if any. */
  template?: Exclude<TerrainTemplateId, "cells">;
  parts: VectorReliefPart[];
  earthworks: VectorEarthwork[];
  /** River channel grading mode (`undefined` defaults to `"carve-valley"`). */
  channelMode?: VectorReliefChannelMode;
  /** Shore shaping mode (`undefined` defaults to `"ease-land"`). */
  shoreMode?: VectorReliefShoreMode;
  /** Standing water surface elevations (m) keyed by `site.water[i].id` when `shoreMode === "heightmap-level"`. */
  waterLevels?: Record<string, number>;
  /** Placed water sources (spring / inflow) used for Fill-Spill hydrology recalculation. */
  waterSources?: VectorWaterSource[];
  /** Optional global flood elevation (m): terrain at or below this level is submerged. */
  floodLevelMeters?: number;
}
