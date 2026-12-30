import * as THREE from "three";
import type { KitGate, KitPoint } from "@/buildings/fortresses/castleKit";
import { pointInRing } from "@/buildings/geometry";
import { RAMPART } from "./castleBastions";
import type { CastleCurtain, CastlePartPlacement } from "./castlePlacement";
import { addShiroWall } from "./castleShiro";
import { ASHLAR, CastleSolids, PALISADE, RUBBLE, TILE_METERS, TIMBER } from "./castleSolids";
import { type Span, type WallPath, wallPath, without } from "./castleWallPath";
import { PLAIN_PALISADE, palisadeGeometry, WALKED_PALISADE } from "./townPalisade";
import { type CurtainPath, type CurtainProfile, curtainGeometry, LATE_MEDIEVAL_CURTAIN } from "./townWallCurtain";

/** A castle's curtains, swept like the town walls' (townWallCurtain.ts, townPalisade.ts) along the kit's wall lines. */

/** Metres of the wall that run on inside a gatehouse's piers. */
const GATE_EMBED_METERS = 1;
const POSTERN_DOOR_METERS = 2.4;
/** The footing under a wall stands this far out from its faces; the battered foot hides its top. */
const SKIRT_OUT_METERS = 0.35;
const LOOP = { pitch: 7.5, firstRow: 4.6, secondRow: 8.6, clearance: 1.6 };

/** Outer works no thicker than a man's reach have a plain parapet, flush with the wall. */
const THIN_WALL: CurtainProfile = {
  ...LATE_MEDIEVAL_CURTAIN,
  talus: 0.3,
  talusHeight: 1.2,
  overhang: 0,
  corbelDrop: 0,
  corbelWidth: 0,
  parapetThickness: 0.45
};
const PLAIN: CurtainProfile = { ...THIN_WALL, talus: 0, talusHeight: 0 };

/** A palisade this high carries a fighting walk, set in behind its logs. */
const WALKED_PALISADE_METERS = 3.6;
const WALK = { half: 1.1, inset: 0.85 };

export interface CastleCurtainGeometry {
  solids: CastleSolids;
  /** Arrow loops set along the walls' field faces. */
  loops: CastlePartPlacement[];
}

export function castleCurtainGeometry(
  curtains: readonly CastleCurtain[],
  towers: readonly { at: KitPoint; radiusMeters: number }[],
  bastions: readonly { outline: readonly KitPoint[] }[] = []
): CastleCurtainGeometry {
  const solids = new CastleSolids(),
    loops: CastlePartPlacement[] = [],
    walls = curtains.map(c => c.wall);
  for (const curtain of curtains) {
    const { wall } = curtain,
      line = wallPath(curtain, walls);
    if (!line) continue;
    if (curtain.shiro) {
      addShiroWall(solids, loops, line, curtain, towers);
      continue;
    }
    const timber = wall.material === "timber",
      walked = timber && wall.heightMeters >= WALKED_PALISADE_METERS,
      base = wall.baseMeters ?? 0,
      top = base + wall.heightMeters,
      half = wall.thicknessMeters / 2,
      profile = curtain.rampart ? RAMPART : wall.thicknessMeters < 2 ? THIN_WALL : LATE_MEDIEVAL_CURTAIN,
      pathOf = ([a, b]: Span, foot: number, head: number): CurtainPath => ({
        total: b - a,
        breaks: line.cum.map(s => s - a),
        at: s => ({ ...line.at(a + s), base: foot, top: head })
      }),
      sweep = (span: Span, foot: number, head: number, width: number, shape: CurtainProfile, parapet: boolean) =>
        solids.add(
          timber ? RUBBLE : ASHLAR,
          curtainGeometry(pathOf(span, foot, head), width, shape, TILE_METERS, parapet)
        );
    // The masonry under each stretch, as deep as its ground falls away.
    for (let i = 0; i < line.cum.length - 1; i++) {
      const skirt = wall.segmentSkirtMeters?.[i] ?? wall.skirtMeters ?? 0;
      if (skirt > 0)
        sweep([line.cum[i], line.cum[i + 1]], base - skirt, base + 0.05, half + SKIRT_OUT_METERS, PLAIN, false);
    }
    const opened = curtain.gates
        .filter(g => Math.abs((g.baseMeters ?? 0) - base) < 0.5)
        .map(gate => ({ gate, ...line.nearest(gate.at) }))
        .filter(({ off }) => off < Math.max(1, wall.thicknessMeters)),
      gaps = opened.map(({ gate, s }): Span => {
        const reach = gate.widthMeters / 2 + (gate.postern || curtain.open ? 0 : GATE_EMBED_METERS);
        return [s - reach, s + reach];
      }),
      runs = without([[0, line.total]], gaps);
    for (const { gate, s } of opened) if (gate.postern) postern(gate, s);
    if (timber) {
      const logs = walked ? WALKED_PALISADE : PLAIN_PALISADE,
        inset = walked ? WALK.inset : 0;
      for (const run of runs) {
        const path = pathOf(run, base, top - logs.rise);
        solids.add(
          PALISADE,
          palisadeGeometry(
            {
              ...path,
              at: s => {
                const p = path.at(s);
                return { ...p, x: p.x - p.nx * inset, z: p.z - p.nz * inset };
              }
            },
            walked ? WALK.half : half,
            logs
          )
        );
      }
      continue;
    }
    const bare = [
        ...(wall.walkOpenings ?? [])
          .map(o => ({ ...line.nearest(o.at), reach: o.widthMeters / 2 }))
          .filter(({ off }) => off < wall.thicknessMeters)
          .map(({ s, reach }): Span => [s - reach, s + reach]),
        ...inBastions(line)
      ],
      crested = without(runs, bare);
    for (const run of crested) sweep(run, base, top, half, profile, true);
    for (const run of without(runs, crested)) sweep(run, base, top, half, profile, false);
    if (!curtain.rampart) for (const run of crested) arrowLoops(run);

    /** The wall closed again over a low door set in its thickness. */
    function postern(gate: KitGate, s: number) {
      const w = gate.widthMeters / 2,
        p = line!.at(s),
        out = line!.outward(s),
        /** A block across the doorway: `a`..`b` along the wall, `c`..`d` out of it. */
        block = (
          material: string,
          a: number,
          b: number,
          low: number,
          high: number,
          c: number,
          d: number,
          tone: number
        ) =>
          solids.prism(
            material,
            [
              [a, c],
              [b, c],
              [b, d],
              [a, d]
            ].map(([q, o]): KitPoint => [p.x + out[1] * q + out[0] * o, p.z - out[0] * q + out[1] * o]),
            base + low,
            base + high,
            [tone, tone * 0.97, tone * 0.92]
          );
      if (timber) {
        block(TIMBER, -w, w, 0, 2, -0.08, 0.08, 0.6);
        block(TIMBER, -w, w, 2.2, wall.heightMeters - 0.3, -0.1, 0.1, 0.8);
        for (const [a, b] of [
          [-w - 0.12, -w + 0.12],
          [w - 0.12, w + 0.12]
        ])
          block(TIMBER, a, b, -0.4, wall.heightMeters, -0.16, 0.2, 0.55);
        block(TIMBER, -w, w, 2, 2.22, -0.14, 0.2, 0.55);
        return;
      }
      sweep([s - w, s + w], base + POSTERN_DOOR_METERS, top, half, { ...profile, talus: 0, talusHeight: 0 }, true);
      const face = half + profile.talus * 0.75;
      block(TIMBER, -w, w, 0, POSTERN_DOOR_METERS, half - 0.75, half - 0.6, 0.6);
      // A dressed frame, standing out to the battered foot's face.
      for (const [a, b] of [
        [-w - 0.35, -w],
        [w, w + 0.35]
      ])
        block(ASHLAR, a, b, -0.3, POSTERN_DOOR_METERS, half - 0.6, face, 1);
      block(ASHLAR, -w - 0.35, w + 0.35, POSTERN_DOOR_METERS, POSTERN_DOOR_METERS + 0.4, half - 0.6, face, 1);
    }

    function arrowLoops([a, b]: Span) {
      if (wall.heightMeters < 6) return;
      const count = Math.floor((b - a) / LOOP.pitch);
      for (let k = 0; k < count; k++) {
        const s = a + ((b - a) * (k + 0.5)) / count,
          p = line!.at(s),
          front = line!.outward(s);
        if (towers.some(t => Math.hypot(t.at[0] - p.x, t.at[1] - p.z) < t.radiusMeters + LOOP.clearance)) continue;
        const row = wall.heightMeters >= 11 && k % 2 ? LOOP.secondRow : LOOP.firstRow;
        loops.push({
          part: "fort.curtain-loop",
          matrix: new THREE.Matrix4()
            .makeRotationY(Math.atan2(front[0], front[1]))
            .setPosition(p.x + front[0] * half, base + row, p.z + front[1] * half)
        });
      }
    }
  }
  return { solids, loops };

  /** Where the line runs through a bastion: its rampart carries the breastwork there. */
  function inBastions(line: WallPath): Span[] {
    if (!bastions.length) return [];
    const spans: Span[] = [];
    let from: number | undefined;
    for (let s = 0; s <= line.total + 0.5; s += 0.5) {
      const p = line.at(Math.min(s, line.total)),
        within =
          s <= line.total &&
          bastions.some(b =>
            pointInRing(
              [p.x, p.z],
              b.outline.map(([x, z]): [number, number] => [x, z])
            )
          );
      if (within) from ??= s;
      else if (from !== undefined) {
        spans.push([from, s]);
        from = undefined;
      }
    }
    return spans;
  }
}
