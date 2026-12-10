import * as THREE from "three";
import type { TownWallStyle } from "@/buildings/fortifications/townWallStyle";

/**
 * Curtain walls swept along the wall line (docs/plan/town-wall-period-variants.md §5.3, §6): a style's cross-section
 * extruded through the ribbon's stations, with UVs in metres of the shared masonry tile (u along the line, v up the
 * face in world height, so the courses run level and unbroken round the whole circuit), and the small parts that
 * repeat along it (merlons and machicolation corbels) set out by line length.
 */

/** One sample of a curtain run, in the 3D frame (x east, z = −north), as the ribbon gives it. */
export interface CurtainStation {
  x: number;
  z: number;
  /** Unit mitre offset toward the field (longer than 1 at a corner). */
  nx: number;
  nz: number;
  /** Footing level. */
  base: number;
  /** Wall-walk level. */
  top: number;
}

export interface CurtainPath {
  total: number;
  /** Line lengths that must be stations (the centre line's vertices). */
  breaks: readonly number[];
  at(s: number): CurtainStation;
}

/** A style's curtain cross-section, metres. Offsets are from the half width, positive toward the field. */
export interface CurtainProfile {
  /** Key of the manifest's shared materials. */
  material: string;
  /** Extra width of the battered footing at the ground. */
  talus: number;
  /** Height of the batter (capped at a third of the wall). */
  talusHeight: number;
  /** The parapet overhangs the field face by this much, on corbels from `corbelDrop` below the walk (0: flush). */
  overhang: number;
  corbelDrop: number;
  /** Parapet breast height above the walk, thickness and merlon height above the breast. */
  breast: number;
  parapetThickness: number;
  merlon: number;
  /** Merlon length and merlon-to-merlon pitch along the line. */
  merlonLength: number;
  merlonPitch: number;
  /** Corbel width and pitch along the line (width 0: no corbels). */
  corbelWidth: number;
  corbelPitch: number;
}

/** Late-medieval curtain: battered footing, corbelled machicolated parapet with merlons (§5.1). */
export const LATE_MEDIEVAL_CURTAIN: CurtainProfile = {
  material: "masonry",
  talus: 0.5,
  talusHeight: 2,
  overhang: 0.4,
  corbelDrop: 0.7,
  breast: 1,
  parapetThickness: 0.55,
  merlon: 1.1,
  merlonLength: 1.2,
  merlonPitch: 2.2,
  corbelWidth: 0.36,
  corbelPitch: 1.1
};

/** Roman curtain: a plain vertical ashlar face, a flush breastwork and square merlons (§5.1). */
export const ROMAN_CURTAIN: CurtainProfile = {
  material: "roman-ashlar",
  talus: 0,
  talusHeight: 0,
  overhang: 0,
  corbelDrop: 0,
  breast: 1.2,
  parapetThickness: 0.6,
  merlon: 1.1,
  merlonLength: 1.4,
  merlonPitch: 2.4,
  corbelWidth: 0,
  corbelPitch: 1
};

/**
 * Late-Roman curtain: a high plain face in opus mixtum, a thick flush breastwork and square merlons, close-set
 * (§5.1). The wall's own thickness comes from the plan.
 */
export const LATE_ROMAN_CURTAIN: CurtainProfile = {
  material: "late-roman-mixtum",
  talus: 0,
  talusHeight: 0,
  overhang: 0,
  corbelDrop: 0,
  breast: 1.3,
  parapetThickness: 0.7,
  merlon: 1.2,
  merlonLength: 1.2,
  merlonPitch: 2,
  corbelWidth: 0,
  corbelPitch: 1
};

/** High-medieval curtain: coursed rubble on a slight batter, a plain breastwork and tall merlons (§5.1). */
export const HIGH_MEDIEVAL_CURTAIN: CurtainProfile = {
  material: "high-medieval-rubble",
  talus: 0.3,
  talusHeight: 1.5,
  overhang: 0,
  corbelDrop: 0,
  breast: 1,
  parapetThickness: 0.5,
  merlon: 1.4,
  merlonLength: 1.5,
  merlonPitch: 2.6,
  corbelWidth: 0,
  corbelPitch: 1
};

/**
 * Gunpowder-age curtain: rusticated sandstone on a steep batter, and a low, thick breastwork whose long solid
 * stretches are cut by wide gun embrasures instead of merlons and crenels (§5.1).
 */
export const ARTILLERY_CURTAIN: CurtainProfile = {
  material: "rusticated-sandstone",
  talus: 0.8,
  talusHeight: 3,
  overhang: 0,
  corbelDrop: 0,
  breast: 0.9,
  parapetThickness: 1.2,
  merlon: 0.7,
  merlonLength: 4.4,
  merlonPitch: 6,
  corbelWidth: 0,
  corbelPitch: 1
};

/** The curtain cross-section of each style CE sweeps (townWallHasCurtain). */
export const CURTAIN_PROFILES: Partial<Record<TownWallStyle, CurtainProfile>> = {
  roman: ROMAN_CURTAIN,
  "late-roman": LATE_ROMAN_CURTAIN,
  "high-medieval-square": HIGH_MEDIEVAL_CURTAIN,
  "high-medieval-round": HIGH_MEDIEVAL_CURTAIN,
  "late-medieval": LATE_MEDIEVAL_CURTAIN,
  artillery: ARTILLERY_CURTAIN
};

/** Longest step between stations, metres: the footing follows the terrain this closely. */
const STEP_METERS = 2;

interface Builder {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function quad(b: Builder, corners: readonly THREE.Vector3[], uv: readonly [number, number][]) {
  const start = b.positions.length / 3;
  const normal = new THREE.Vector3()
    .subVectors(corners[2], corners[0])
    .cross(new THREE.Vector3().subVectors(corners[1], corners[0]))
    .normalize();
  for (let i = 0; i < 4; i++) {
    b.positions.push(corners[i].x, corners[i].y, corners[i].z);
    b.normals.push(-normal.x, -normal.y, -normal.z);
    b.uvs.push(uv[i][0], uv[i][1]);
  }
  b.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

/** Station lengths: every break plus enough between them that no step exceeds STEP_METERS. */
export function curtainStations(path: CurtainPath): number[] {
  const marks = [...new Set([0, ...path.breaks.filter(s => s > 0 && s < path.total), path.total])].sort(
    (a, b) => a - b
  );
  const out: number[] = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const count = Math.max(1, Math.ceil((marks[i + 1] - marks[i]) / STEP_METERS));
    for (let k = 0; k < count; k++) out.push(marks[i] + ((marks[i + 1] - marks[i]) * k) / count);
  }
  out.push(path.total);
  return out;
}

/**
 * The curtain of one run as an indexed geometry with `position`, `normal`, `uv` and a white `color` (the masonry
 * material multiplies its texture by vertex colour). `halfWidth` is half the wall's thickness; `parapet` false
 * leaves a bare walk.
 */
export function curtainGeometry(
  path: CurtainPath,
  halfWidth: number,
  profile: CurtainProfile,
  tileMeters: number,
  parapet = true
): THREE.BufferGeometry {
  const b: Builder = { positions: [], normals: [], uvs: [], indices: [] };
  const stations = curtainStations(path).map(s => ({ s, at: path.at(s) }));
  const p = profile;
  const hw = halfWidth;
  // The cross-section, field side first, from the footing round to the inner footing: [offset, height above the
  // footing or (`walk`) above the walk].
  type Row = { d: number; y: number; walk: boolean };
  const rows = (talusTop: number): Row[] => {
    const field: Row[] =
      p.talus > 0
        ? [
            { d: hw + p.talus, y: 0, walk: false },
            { d: hw, y: talusTop, walk: false }
          ]
        : [{ d: hw, y: 0, walk: false }];
    if (!parapet)
      return [...field, { d: hw, y: 0, walk: true }, { d: -hw, y: 0, walk: true }, { d: -hw, y: 0, walk: false }];
    const inner = hw - p.parapetThickness;
    const corbelled: Row[] =
      p.overhang > 0
        ? [
            { d: hw, y: -p.corbelDrop, walk: true },
            { d: hw + p.overhang, y: -p.corbelDrop * 0.3, walk: true }
          ]
        : [];
    return [
      ...field,
      ...corbelled,
      { d: hw + p.overhang, y: p.breast, walk: true },
      { d: inner, y: p.breast, walk: true },
      { d: inner, y: 0, walk: true },
      { d: -hw, y: 0, walk: true },
      { d: -hw, y: 0, walk: false }
    ];
  };
  const point = (at: CurtainStation, d: number, y: number) => new THREE.Vector3(at.x + at.nx * d, y, at.z + at.nz * d);
  const sections = stations.map(({ s, at }) => {
    const height = Math.max(0.5, at.top - at.base);
    const r = rows(Math.min(p.talusHeight, height / 3));
    return { s, at, points: r.map(row => point(at, row.d, row.walk ? at.top + row.y : at.base + row.y)), rows: r };
  });
  const rowCount = sections[0].rows.length;
  for (let i = 0; i < sections.length - 1; i++) {
    const a = sections[i],
      c = sections[i + 1];
    const u0 = a.s / tileMeters,
      u1 = c.s / tileMeters;
    for (let r = 0; r < rowCount - 1; r++) {
      const a0 = a.points[r],
        a1 = a.points[r + 1],
        c0 = c.points[r],
        c1 = c.points[r + 1];
      // Faces steeper than 45° take world height for v; flat ones (walk, breast top) take the offset.
      const flat = Math.abs(a1.y - a0.y) < Math.abs(a.rows[r + 1].d - a.rows[r].d);
      const v = (row: Row, q: THREE.Vector3) => (flat ? row.d : q.y) / tileMeters;
      // Field side first, so the winding faces out on every face of the section.
      quad(
        b,
        [a0, c0, c1, a1],
        [
          [u0, v(a.rows[r], a0)],
          [u1, v(c.rows[r], c0)],
          [u1, v(c.rows[r + 1], c1)],
          [u0, v(a.rows[r + 1], a1)]
        ]
      );
    }
  }
  if (parapet) {
    const inner = hw - p.parapetThickness,
      outer = hw + p.overhang;
    // Merlons: set out from the run's middle so both ends get the same remainder.
    const merlons = Math.max(0, Math.floor((path.total - p.merlonLength) / p.merlonPitch) + 1);
    const first = (path.total - (merlons - 1) * p.merlonPitch) / 2;
    for (let i = 0; i < merlons; i++) {
      const mid = first + i * p.merlonPitch;
      box(
        b,
        path,
        mid - p.merlonLength / 2,
        mid + p.merlonLength / 2,
        inner,
        outer,
        p.breast,
        p.breast + p.merlon,
        tileMeters
      );
    }
    const corbels = p.corbelWidth > 0 ? Math.max(0, Math.floor(path.total / p.corbelPitch)) : 0;
    const start = (path.total - (corbels - 1) * p.corbelPitch) / 2;
    for (let i = 0; i < corbels; i++) {
      const mid = start + i * p.corbelPitch;
      box(
        b,
        path,
        mid - p.corbelWidth / 2,
        mid + p.corbelWidth / 2,
        hw - 0.02,
        outer,
        -p.corbelDrop - 0.4,
        -p.corbelDrop * 0.3,
        tileMeters
      );
    }
  }
  // The sweep's faces point to the (−tz, tx) side of the direction of travel; when the field lies on the other side,
  // turn every face over.
  const probe = path.at(path.total / 2),
    ahead = path.at(Math.min(path.total, path.total / 2 + 0.5)),
    behind = path.at(Math.max(0, path.total / 2 - 0.5));
  const tx = ahead.x - behind.x,
    tz = ahead.z - behind.z;
  if (probe.nx * -tz + probe.nz * tx < 0) {
    for (let i = 0; i < b.indices.length; i += 3)
      [b.indices[i + 1], b.indices[i + 2]] = [b.indices[i + 2], b.indices[i + 1]];
    for (let i = 0; i < b.normals.length; i++) b.normals[i] = -b.normals[i];
  }
  // End caps, so a run that stops at a gate or a break shows solid masonry.
  for (const [section, flip] of [
    [sections[0], false],
    [sections[sections.length - 1], true]
  ] as const) {
    const plane = section.rows.map((row, k) => new THREE.Vector2(row.d, section.points[k].y));
    const triangles = THREE.ShapeUtils.triangulateShape(plane, []);
    const start = b.positions.length / 3;
    const ahead = path.at(Math.min(path.total, section.s + 0.01)),
      behind = path.at(Math.max(0, section.s - 0.01));
    const tx = ahead.x - behind.x,
      tz = ahead.z - behind.z;
    const length = Math.hypot(tx, tz) || 1;
    const sign = flip ? 1 : -1;
    for (const [k, q] of section.points.entries()) {
      b.positions.push(q.x, q.y, q.z);
      b.normals.push((sign * tx) / length, 0, (sign * tz) / length);
      b.uvs.push(section.rows[k].d / tileMeters, q.y / tileMeters);
    }
    for (const [i, j, k] of triangles) {
      // Pick the winding whose face normal agrees with the cap's outward direction.
      const e1 = new THREE.Vector3().subVectors(section.points[j], section.points[i]);
      const e2 = new THREE.Vector3().subVectors(section.points[k], section.points[i]);
      const n = e1.cross(e2);
      const out = n.x * sign * tx + n.z * sign * tz >= 0;
      b.indices.push(start + i, ...(out ? [start + j, start + k] : [start + k, start + j]));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(b.normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(b.positions.length).fill(1), 3));
  geometry.setIndex(b.indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** A block on the curtain between line lengths s0 and s1 and offsets d0..d1, heights y0..y1 above the walk. */
function box(
  b: Builder,
  path: CurtainPath,
  s0: number,
  s1: number,
  d0: number,
  d1: number,
  y0: number,
  y1: number,
  tile: number
) {
  if (s0 < 0 || s1 > path.total) return;
  const a = path.at(s0),
    c = path.at(s1);
  const at = (q: CurtainStation, d: number, y: number) => new THREE.Vector3(q.x + q.nx * d, q.top + y, q.z + q.nz * d);
  const [a00, a10, a01, a11] = [at(a, d0, y0), at(a, d1, y0), at(a, d0, y1), at(a, d1, y1)];
  const [c00, c10, c01, c11] = [at(c, d0, y0), at(c, d1, y0), at(c, d0, y1), at(c, d1, y1)];
  const u0 = s0 / tile,
    u1 = s1 / tile;
  const v = (q: THREE.Vector3) => q.y / tile;
  // Field face, inner face, top, the two ends and the underside (seen under an overhang).
  quad(
    b,
    [a10, c10, c11, a11],
    [
      [u0, v(a10)],
      [u1, v(c10)],
      [u1, v(c11)],
      [u0, v(a11)]
    ]
  );
  quad(
    b,
    [c00, a00, a01, c01],
    [
      [u1, v(c00)],
      [u0, v(a00)],
      [u0, v(a01)],
      [u1, v(c01)]
    ]
  );
  quad(
    b,
    [a11, c11, c01, a01],
    [
      [u0, d1 / tile],
      [u1, d1 / tile],
      [u1, d0 / tile],
      [u0, d0 / tile]
    ]
  );
  quad(
    b,
    [a00, a10, a11, a01],
    [
      [d0 / tile, v(a00)],
      [d1 / tile, v(a10)],
      [d1 / tile, v(a11)],
      [d0 / tile, v(a01)]
    ]
  );
  quad(
    b,
    [c10, c00, c01, c11],
    [
      [d1 / tile, v(c10)],
      [d0 / tile, v(c00)],
      [d0 / tile, v(c01)],
      [d1 / tile, v(c11)]
    ]
  );
  quad(
    b,
    [a00, c00, c10, a10],
    [
      [u0, d0 / tile],
      [u1, d0 / tile],
      [u1, d1 / tile],
      [u0, d1 / tile]
    ]
  );
}
