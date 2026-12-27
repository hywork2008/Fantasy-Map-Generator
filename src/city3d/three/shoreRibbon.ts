import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";
import type { RiverShores, ShoreStation } from "./shoreMap";

/**
 * Strips along the banks for the shore's paint. A level site's land ends in an upright metre at the water: each of its
 * banks gets a strip that lies on the land and runs down under the water. On a relief the ground itself is painted, and
 * only the banks the town holds get one, for a clean line where the ground's lattice would leave the waterline ragged.
 */
const LIFT_METERS = 0.055;
/** Foot of the bank, just under the water's surface at -1 m: nothing of a level site sinks further. */
const FOOT_METERS = -1.015;
/** A stretch comes to a point at its ends over this many stations. */
const TAPER = 3;
/** Over a relief: beyond the ragged waterline and just over the ground, whose chords would poke through. */
const RELIEF = { out: 1.4, foot: -0.22, lift: 0.14 } as const;

type Profile = [inland: number, height: number][];

/** Across the bank from its foot to its inland end: how far out, and how high. */
function levelProfile({ width, run }: ShoreStation, ease: number): Profile {
  const out = Math.max(0.05, run * ease),
    land = Math.max(0.05, width * ease);
  return [
    [-out, FOOT_METERS],
    [-out * 0.4, FOOT_METERS * 0.42],
    [0, LIFT_METERS],
    // Beyond the shore's width, for the grass that frays into it.
    [land * 0.5, LIFT_METERS],
    [land + 1.2 * ease, LIFT_METERS]
  ];
}

function reliefProfile(station: ShoreStation, ease: number, heightAt: (p: Point) => number): Profile {
  const { point, out, width, level } = station,
    ground = (inland: number) =>
      heightAt([point[0] + out[0] * inland, point[1] + out[1] * inland]) + RELIEF.lift * Math.max(0.3, ease),
    land = Math.max(0.05, width * ease),
    brow = Math.max(level + 0.1, ground(0.1));
  return [
    [-Math.max(0.05, RELIEF.out * ease), level + RELIEF.foot],
    [-0.35 * ease, level + (brow - level) * 0.72],
    [0, brow],
    [land * 0.5, ground(land * 0.5)],
    [land, ground(land)]
  ];
}

/** The stretches the town holds. */
const heldRuns = (runs: readonly ShoreStation[][]) =>
  runs.flatMap(run => {
    const held: ShoreStation[][] = [[]];
    for (const station of run)
      if (station.armour > 0.5) held[held.length - 1].push(station);
      else if (held[held.length - 1].length) held.push([]);
    return held.filter(stretch => stretch.length > 2);
  });

export function shoreRibbon(
  shores: RiverShores,
  /** The ground of a relief. */
  heightAt?: (p: Point) => number
): THREE.BufferGeometry | undefined {
  const positions: number[] = [],
    places: number[] = [],
    lies: number[] = [],
    indices: number[] = [];
  for (const run of heightAt ? heldRuns(shores.runs) : shores.runs) {
    const first = positions.length / 3;
    let across = 0,
      along = 0;
    run.forEach((station, i) => {
      const ease = Math.min(1, (Math.min(i, run.length - 1 - i) + 0.1) / TAPER),
        { point, out, width, grain, armour } = station,
        points = heightAt ? reliefProfile(station, ease, heightAt) : levelProfile(station, ease);
      across = points.length;
      if (i) along += Math.hypot(point[0] - run[i - 1].point[0], point[1] - run[i - 1].point[1]);
      let down = 0;
      for (const [j, [inland, height]] of points.entries()) {
        if (j) down += Math.hypot(inland - points[j - 1][0], height - points[j - 1][1]);
        lies.push(along, down);
        positions.push(point[0] + out[0] * inland, height, -(point[1] + out[1] * inland));
        places.push(inland, width * ease, grain, armour);
      }
    });
    // The land lies to the left of the course on one bank and to the right on the other.
    const [a, b] = run,
      left = (b.point[0] - a.point[0]) * a.out[1] - (b.point[1] - a.point[1]) * a.out[0] > 0;
    for (let i = 0; i + 1 < run.length; i++)
      for (let j = 0; j + 1 < across; j++) {
        const p = first + i * across + j,
          q = p + across;
        if (left) indices.push(p, q, p + 1, q, q + 1, p + 1);
        else indices.push(p, p + 1, q, q, p + 1, q + 1);
      }
  }
  if (!indices.length) return undefined;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("shorePlace", new THREE.Float32BufferAttribute(places, 4));
  // Metres along the bank and up its face, for stones that a plan would stretch on a steep one.
  geometry.setAttribute("shoreLie", new THREE.Float32BufferAttribute(lies, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
