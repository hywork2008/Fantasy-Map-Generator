import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";
import { isLateRice, type PaddyMonth, paddyMonth } from "@/city3d/three/japaneseFields";
import { PADDY_WATER_METERS, type PaddyBundle, paddyRacks, planPaddies } from "@/city3d/three/paddyPlan";
import { paddyWaterMaterial } from "@/city3d/three/paddyWater";
import { paddyWaterSurface } from "@/city3d/three/paddyWaterSurface";
import { FURLONG_ELEVATION_METERS } from "../groundUseSurfaces";
import type { VectorRenderData } from "../renderDataTypes";
import { markCover } from "./groundCovers";
import { paddyBankLook, paddyBedLook } from "./groundLooks";
import { addRiceRacks } from "./japaneseLayers";
import { groundOffsetUnits, RELIEF_LIFT_METERS, type SceneContext } from "./sceneContext";

/** Pieces of one mesh lie within a square this wide. */
const TILE_METERS = 384;
/** The beds lie this far over the land, clear of the plan's surfaces under them. */
const BED_LIFT_METERS = 0.03;

/** The paddies that look alike in a month. */
export interface PaddyState {
  key: string;
  month: PaddyMonth;
  bundles: PaddyBundle[];
}

/** Planned once for the data of a view, whatever month it shows. */
const plans = new WeakMap<object, { revision: unknown; bundles: PaddyBundle[] }>();

function bundlesOf({ data, datum, onRelief }: SceneContext, paddies: NonNullable<VectorRenderData["paddies"]>) {
  const known = plans.get(paddies);
  if (known?.revision === data.revision) return known.bundles;
  const lift = BED_LIFT_METERS + (onRelief ? RELIEF_LIFT_METERS : 0),
    bundles = planPaddies(paddies, onRelief ? p => onRelief.heightAt(p) + lift : () => datum + lift);
  plans.set(paddies, { revision: data.revision, bundles });
  return bundles;
}

/** The paddies by their state in the northern month: those of the late rice are behind in the autumn. */
export function paddyStates(ctx: SceneContext, month: number): PaddyState[] {
  const { paddies } = ctx.data;
  if (!paddies?.length) return [];
  const bundles = bundlesOf(ctx, paddies),
    [middling, late] = [false, true].map(own => paddyMonth(month, own));
  if (middling === late) return [{ key: "paddy", month: middling, bundles }];
  return [
    { key: "paddy", month: middling, bundles: bundles.filter(b => !isLateRice(b.id)) },
    { key: "paddy-late", month: late, bundles: bundles.filter(b => isLateRice(b.id)) }
  ].filter(state => state.bundles.length);
}

/** Flat triangles over each bed, and the banks round it, in local axes about the scene's centre. */
function geometriesOf(bundles: readonly PaddyBundle[], [cx, cy]: readonly number[], datum: number) {
  const tiles = new Map<string, { bed: number[]; angles: number[]; bank: number[]; index: number[] }>();
  for (const { angle, plots } of bundles)
    for (const { inner, lines, level } of plots) {
      const key = `${Math.floor(inner[0][0] / TILE_METERS)},${Math.floor(inner[0][1] / TILE_METERS)}`,
        tile = tiles.get(key) ?? { bed: [], angles: [], bank: [], index: [] },
        local = ([x, y]: Point, h: number) => [x - cx, h - datum, cy - y];
      tiles.set(key, tile);
      for (const corners of THREE.ShapeUtils.triangulateShape(
        inner.map(p => new THREE.Vector2(...p)),
        []
      )) {
        const [a, b, c] = corners.map(i => inner[i]),
          up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
        for (const p of up ? [a, b, c] : [a, c, b]) {
          tile.bed.push(...local(p, level));
          tile.angles.push(angle);
        }
      }
      const base = tile.bank.length / 3,
        n = inner.length;
      for (const { ring, heights } of lines) ring.forEach((p, i) => void tile.bank.push(...local(p, heights[i])));
      for (let line = 0; line + 1 < lines.length; line++)
        for (let i = 0; i < n; i++) {
          const a = base + line * n + i,
            b = base + line * n + ((i + 1) % n);
          tile.index.push(a, b, b + n, a, b + n, a + n);
        }
    }
  return [...tiles.values()].map(({ bed, angles, bank, index }) => {
    const flat = new THREE.BufferGeometry(),
      banks = new THREE.BufferGeometry();
    flat.setAttribute("position", new THREE.Float32BufferAttribute(bed, 3));
    banks.setAttribute("position", new THREE.Float32BufferAttribute(bank, 3));
    banks.setIndex(index);
    for (const geometry of [flat, banks]) geometry.computeVertexNormals();
    return { flat, angles, banks };
  });
}

/** The beds of the paddies, flooded or dry, between their grassy banks, and the racks of the harvest. */
export function addPaddies(ctx: SceneContext, states: readonly PaddyState[]): void {
  const { data, datum, onRelief, ground, covers, layer } = ctx;
  if (!ground) return;
  const units = groundOffsetUnits(FURLONG_ELEVATION_METERS),
    offset = onRelief && { factor: units / 2, units };
  for (const { key, month, bundles } of states) {
    const bed = ground.index(paddyBedLook(ground.land, ground.winter)),
      bank = ground.index(paddyBankLook(ground.land, ground.winter));
    layer(key, [data.paddies, month.flooded, month.seedlings, bundles.length, bed, bank, data.revision], () => {
      const holder = new THREE.Group(),
        soil = covers.material("soil", offset),
        water = month.flooded ? paddyWaterMaterial(month.seedlings, offset ? units : 0) : undefined,
        made = geometriesOf(bundles, data.center, datum);
      holder.name = `ce-${key}`;
      const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
        const mesh = new THREE.Mesh(geometry, material);
        // The plan's own surfaces, hidden, are what is picked.
        mesh.raycast = () => {};
        mesh.receiveShadow = true;
        mesh.userData.castsNoShadow = true;
        holder.add(mesh);
        return mesh;
      };
      for (const { flat, angles, banks } of made) {
        if (!water) add(markCover(flat, bed, angles), soil);
        add(markCover(banks, bank), soil);
      }
      const pools = water ? paddyWaterSurface(bundles, data.center, datum - PADDY_WATER_METERS, TILE_METERS) : [];
      for (const pool of pools) add(pool, water!);
      return {
        object: holder,
        dispose: () => {
          for (const pool of pools) pool.dispose();
          for (const { flat, banks } of made) for (const geometry of [flat, banks]) geometry.dispose();
          water?.dispose();
          holder.clear();
        }
      };
    });
  }
  addRiceRacks(
    ctx,
    states.flatMap(({ month, bundles }) => (month.racks ? bundles.flatMap(paddyRacks) : []))
  );
}
