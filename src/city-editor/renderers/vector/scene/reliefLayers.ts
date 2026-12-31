import * as THREE from "three";
import { stairStructures } from "@/city-editor/renderers/terrainMassing";
import type { Point } from "@/city-editor/types/primitives";
import type { CityTerrain } from "@/city-editor/types/terrain";
import { createStructureMassing } from "@/city3d/three/structureMeshes";
import { STONE_COLOR } from "../reliefYards";
import { longestSide, markCover } from "./groundCovers";
import { capLookOf } from "./groundLooks";
import type { SceneContext } from "./sceneContext";

/** Level ground on relief (P8c): plinths, yard terraces and their walls, batched by colour, sides and tops apart. */
export function addReliefPrisms(ctx: SceneContext): void {
  const { data, datum, material, ground, layer } = ctx;
  if (data.prisms?.length)
    layer("prisms", [data.prisms, ground?.land, ground?.winter], () => {
      const sides = new Map<string, number[]>(),
        caps = new Map<string, number[]>(),
        /** The direction of a garden's beds at each corner of its caps. */
        turns = new Map<string, number[]>();
      const x = (p: Point) => p[0] - data.center[0],
        z = (p: Point) => -p[1] + data.center[1];
      for (const prism of data.prisms!) {
        const { ring, bottom, top } = prism,
          side = sides.get(prism.sideColor) ?? [];
        sides.set(prism.sideColor, side);
        for (let i = 0; i < ring.length; i++) {
          const j = (i + 1) % ring.length,
            a = ring[i],
            c = ring[j],
            ab = bottom[i] - datum,
            cb = bottom[j] - datum,
            at = top[i] - datum,
            ct = top[j] - datum;
          side.push(x(a), ab, z(a), x(c), cb, z(c), x(c), ct, z(c), x(a), ab, z(a), x(c), ct, z(c), x(a), at, z(a));
        }
        if (!prism.capColor) continue;
        const cap = caps.get(prism.capColor) ?? [];
        caps.set(prism.capColor, cap);
        const turn = turns.get(prism.capColor) ?? [],
          angle = longestSide(ring);
        turns.set(prism.capColor, turn);
        // Flush with the side walls' top: cut ground below the prism sits far enough down to clear ground surfaces.
        for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(
          ring.map(p => new THREE.Vector2(...p)),
          []
        ))
          for (const k of [a, b, c]) {
            cap.push(x(ring[k]), top[k] - datum, z(ring[k]));
            turn.push(angle);
          }
      }
      const holder = new THREE.Group(),
        geometries: THREE.BufferGeometry[] = [];
      for (const [batch, color, positions] of [
        ...[...sides].map(([color, positions]) => [sides, color, positions] as const),
        ...[...caps].map(([color, positions]) => [caps, color, positions] as const)
      ]) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geometry.computeVertexNormals();
        geometries.push(geometry);
        const covered = batch === caps && ground ? capLookOf(color, ground.land, ground.winter) : undefined;
        if (covered && ground) markCover(geometry, ground.index(covered.look), turns.get(color));
        holder.add(new THREE.Mesh(geometry, covered && ground ? ground.material(covered.kind) : material(color)));
      }
      holder.userData = { kind: "relief-prisms" };
      return {
        object: holder,
        dispose: () => {
          for (const g of geometries) g.dispose();
        }
      };
    });
}

/** The faces from the roads' edges to the ground, and their flights of steps. */
export function addReliefRoads(ctx: SceneContext): void {
  const { data, datum, material, layer } = ctx;
  if (data.reliefRoads)
    layer("road-relief", [data.reliefRoads.edgeFaces, data.reliefRoads.stairs], () => {
      const holder = new THREE.Group(),
        faces = data.reliefRoads!.edgeFaces,
        positions = new Float32Array(faces.length);
      for (let i = 0; i < faces.length; i += 3) {
        positions[i] = faces[i] - data.center[0];
        positions[i + 1] = faces[i + 1] - datum;
        positions[i + 2] = -faces[i + 2] + data.center[1];
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      holder.add(new THREE.Mesh(geometry, material(STONE_COLOR)));
      // Flights of steps where a lane climbs faster than it can walk: one stone block per riser.
      const steps = createStructureMassing(
          stairStructures({
            heightAt: data.ground!.heightAt,
            roads: { ribbons: [], stairs: data.reliefRoads!.stairs, cliffBreaks: [] }
          } as unknown as CityTerrain)
        ),
        stepHolder = new THREE.Group();
      stepHolder.position.set(-data.center[0], -datum, data.center[1]);
      stepHolder.add(steps.group);
      holder.add(stepHolder);
      holder.userData = { kind: "relief-roads" };
      return {
        object: holder,
        dispose: () => {
          geometry.dispose();
          steps.dispose();
        }
      };
    });
}
