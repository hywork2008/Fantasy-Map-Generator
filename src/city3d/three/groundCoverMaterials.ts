import * as THREE from "three";
import {
  attribute,
  cameraPosition,
  cos,
  dot,
  float,
  floor,
  fract,
  fwidth,
  length,
  mix,
  positionGeometry,
  positionWorld,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3
} from "three/tsl";
import { MeshLambertNodeMaterial, type Node } from "three/webgpu";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import { type GroundAssets, loadGroundAssets } from "./cropAssets";
import type { GroundDetail } from "./forestGroundTexture";
import { AIRY, TURF_MEAN_THICKNESS } from "./groundMaterials";
import { stoneTile } from "./shoreStoneTiles";

/** Looks one view can hold: a town needs some twenty-five in each of its seasons. A uniform buffer has room for these. */
const MAX_LOOKS = 240;
/** Metres a kitchen garden's bed takes with the path beside it, and between the rows on it. */
const BED = { long: 5.4, wide: 3.1, path: 0.35, rows: 0.6 } as const;
/** Metres the picture of fitted stones spans under wheels and feet, and a slab of concrete. */
const STONE_METERS = 3.6,
  /** How much of the light and shade between the blades is kept: seen from above, a town's grass is short. */
  BLADES = 0.75,
  /** The same of the clods: feet have levelled the plough's lines. */
  CLODS = 0.42,
  SLAB_METERS = 3,
  /** How unevenly the grass stands on painted land. */
  PAINTED_PATCHES = 0.8;

export type GroundCoverKind = "soil" | "paving";

/** How a piece of ground looks. Colours are sRGB, the mean of what is seen. */
export interface GroundLook {
  /** Bare earth, or the stones. */
  earth: string;
  /** What grows on it, or the dirt trodden into the paving. */
  grass: string;
  /** The share of the ground the grass covers, 0..1. */
  turf: number;
  /** How unevenly it does, 0..1; of paving, how dirty it is. */
  patches: number;
  /** The share of the ground dug over in beds, 0..1. */
  beds?: number;
  /** The whole surface is one bed, or paved in slabs. */
  whole?: boolean;
  /** How much stands on the beds, 0..1. */
  crop?: number;
}

export interface LandTones {
  earth: string;
  grass: string;
}

export interface GroundCovers {
  /** Where a surface's `cover` attribute finds the look. */
  index(look: GroundLook): number;
  /**
   * For a mesh whose vertices are metres about the scene's centre, with `cover`: its look and the direction of its rows.
   * One material for all looks of a kind, so that they share a mesh.
   */
  material(kind: GroundCoverKind, offset?: { factor: number; units: number }): THREE.Material;
  /** Gives land painted in plain colours its grass and its earth. */
  readonly detail: GroundDetail;
  /** The grass and the earth whose mixtures are painted on the land, and those they are shown as in the season. */
  setLand(painted: LandTones, shown: LandTones): void;
  /** Loads the pictures, once there is a renderer; until then the ground keeps its mean colours. */
  load(onLoaded?: () => void): void;
  /** Says that a material that is not a node's shows the `detail`, so that it is made anew when the pictures come. */
  shownBy(material: THREE.Material): void;
  dispose(): void;
}

const { soil: SOIL, turf: TURF } = CROP_ASSET_MANIFEST.ground.textures;

/** Stands for a picture until it is there: one pixel of its mean colour and height. */
function meanPixel({ meanColour, meanHeight }: typeof SOIL): THREE.DataTexture {
  const [r, g, b] = new THREE.Color(...(meanColour as [number, number, number])).convertLinearToSRGB().toArray(),
    pixel = new THREE.DataTexture(
      new Uint8Array([r * 255, g * 255, b * 255, (meanHeight ?? 0.5) * 255].map(Math.round)),
      1,
      1
    );
  pixel.colorSpace = THREE.SRGBColorSpace;
  pixel.wrapS = pixel.wrapT = THREE.RepeatWrapping;
  pixel.needsUpdate = true;
  return pixel;
}

/**
 * The ground of the town and its open land (docs/plan/ce-meshless-ground-covers.md): grass, trodden earth, garden beds and
 * paving from the pictures the fields already use. What tells one use from another is a row in a table, not a material,
 * so all of it is drawn as a few meshes. Kept from one drawing of a view to the next.
 */
export function createGroundCovers(): GroundCovers {
  const blanks = [meanPixel(SOIL), meanPixel(TURF)],
    soilMap = texture(blanks[0]),
    turfMap = texture(blanks[1]),
    rows = Array.from({ length: MAX_LOOKS * 3 }, () => new THREE.Vector4()),
    table = uniformArray(rows, "vec4"),
    tone = () => uniform(new THREE.Color()) as unknown as Node<"vec3"> & { value: THREE.Color },
    land = { painted: { earth: tone(), grass: tone() }, shown: { earth: tone(), grass: tone() } },
    known = new Map<string, number>(),
    materials = new Map<string, THREE.Material>();
  const showing = new Set<THREE.Material>();
  let loading = false,
    disposed = false,
    assets: GroundAssets | undefined;

  const mean = (colour: readonly number[] | undefined) => vec3(...(colour as [number, number, number])),
    away = () => length(cameraPosition.sub(positionWorld)),
    turned = (p: Node<"vec2">, c: number, s: number, meters: number) =>
      vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).div(meters),
    thick = (height: Node<"float">) => height.mul(TURF_MEAN_THICKNESS / TURF.meanHeight!),
    /** Thick and thin patches some metres and some tens of metres across, 0 on the average. */
    patchesAt = (p: Node<"vec2">) =>
      thick(
        // Turned against each other, or the coarse pixels would show as squares.
        turfMap
          .sample(turned(p, 0.8, 0.6, 41))
          .level(float(5))
          .a.mul(0.4)
          .add(
            turfMap
              .sample(turned(p, 0.38, -0.925, 67))
              .level(float(5))
              .a.mul(0.3)
          )
          .add(turfMap.sample(p.div(149)).level(float(6)).a.mul(0.3))
      ).sub(TURF_MEAN_THICKNESS);

  /** What the pictures multiply a mean colour by: 1 on the average. */
  const grassDetail = (p: Node<"vec2">, patches: Node<"float">) => {
      const fine = turfMap.sample(p.div(TURF.meters[0])),
        broad = turfMap.sample(turned(p, 0.8, 0.6, TURF.meters[0] * 2.7)),
        blades = mix(fine.rgb, broad.rgb, smoothstep(8, 50, away()).mul(0.4).add(0.25)).div(mean(TURF.meanColour)),
        // From afar the blades would show how often their picture repeats: the patches are left.
        // Thin grass is drier.
        sere = mix(vec3(1.12, 1.01, 0.98), vec3(0.94, 1, 1), smoothstep(-0.05, 0.07, patches));
      return {
        detail: mix(vec3(1, 1, 1), blades, smoothstep(60, 350, away()).mul(-0.8).add(1).mul(BLADES))
          .mul(patches.mul(0.9).add(1))
          .mul(sere),
        height: thick(fine.a)
      };
    },
    /** Two copies that cross aslant leave the clods without the plough's lines. */
    earthDetail = (p: Node<"vec2">, patches: Node<"float">) =>
      mix(
        vec3(1, 1, 1),
        soilMap
          .sample(p.div(SOIL.meters[0] * 1.3))
          .rgb.add(soilMap.sample(turned(p, 0.5, 0.866, SOIL.meters[0] * 2.3)).rgb)
          .mul(0.5)
          .div(mean(SOIL.meanColour)),
        CLODS
      ).mul(patches.mul(-0.9).add(1)),
    airy = () => mix(vec3(1, 1, 1), vec3(...AIRY.tint), smoothstep(AIRY.start, AIRY.end, away()));

  /** The look's three rows of the table, read once a vertex. */
  const lookOf = () => {
    const cover = attribute<"vec2">("cover", "vec2"),
      row = (i: number) =>
        varying(
          table.element(
            cover.x
              .mul(3)
              .add(i + 0.5)
              .toInt()
          ) as unknown as Node<"vec4">
        );
    return { earth: row(0), grass: row(1), plan: row(2), along: varying(vec2(cos(cover.y), sin(cover.y))) };
  };

  /** Grass and bare earth in patches, `turf` of it grass. */
  const openGround = (
    p: Node<"vec2">,
    earth: Node<"vec3">,
    grass: Node<"vec3">,
    turf: Node<"float">,
    unevenness: Node<"float">
  ) => {
    const patches = patchesAt(p),
      { detail, height } = grassDetail(p, patches),
      bare = earth.mul(earthDetail(p, patches)),
      green = grass.mul(detail),
      grown = smoothstep(
        0.25,
        0.75,
        turf.add(patches.mul(unevenness).mul(3)).add(height.sub(TURF_MEAN_THICKNESS).mul(0.35))
      );
    return { colour: mix(bare, green, grown), bare, green, height };
  };

  const soilColour = () => {
    const { earth, grass, plan, along } = lookOf(),
      p = varying(positionGeometry.xz),
      { colour: open, bare, green, height } = openGround(p, earth.rgb, grass.rgb, earth.w, grass.w),
      // Beds: squares of the surface's own grid, each dug, planted or left by its number.
      q = vec2(dot(p, along), dot(p, vec2(along.y.negate(), along.x))),
      cells = q.div(vec2(BED.long, BED.wide)),
      cell = floor(cells),
      number = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(4375.85)),
      second = fract(number.mul(57.31)),
      whole = plan.y,
      sides = fract(cells).sub(0.5).abs().mul(-1).add(0.5).mul(vec2(BED.long, BED.wide)),
      blur = length(fwidth(p)),
      rim = blur.add(0.12),
      inside = smoothstep(BED.path, rim.add(BED.path), sides.x.min(sides.y)).max(whole),
      dug = step(number, plan.x).max(whole).mul(inside),
      // Further off the rows run together.
      ridge = mix(
        cos(q.y.mul((Math.PI * 2) / BED.rows))
          .mul(0.5)
          .add(0.5),
        float(0.5),
        smoothstep(0.12, 0.4, blur)
      ),
      tilled = bare.mul(ridge.mul(0.3).add(0.6)),
      kind = mix(second, float(0.55), whole),
      leaves = smoothstep(0.42, 0.72, ridge.mul(0.55).add(height.mul(0.5)).add(kind.mul(0.45)).sub(0.12)).mul(plan.z),
      leaf = green.mul(mix(vec3(0.62, 0.86, 0.6), vec3(0.98, 1.12, 0.72), fract(second.mul(7.7)))),
      bed = mix(tilled, leaf, leaves);
    return mix(open, bed, dug).mul(airy());
  };

  const pavingColour = () => {
    const { earth, grass, plan } = lookOf(),
      p = varying(positionGeometry.xz),
      patches = patchesAt(p),
      stones = texture(stoneTile("pitching"), p.div(STONE_METERS)),
      warm = stones.b.sub(0.5).mul(0.3),
      face = stones.r
        .mul(0.7)
        .add(0.62)
        .mul(stones.g.mul(1.05).add(0.12))
        .mul(vec3(warm.add(1), 1, warm.negate().add(1))),
      seam = fract(p.div(SLAB_METERS)).sub(0.5).abs(),
      wide = length(fwidth(p)).div(SLAB_METERS),
      slab = smoothstep(float(0.488).sub(wide), 0.5, seam.x.max(seam.y)).mul(-0.3).add(1),
      dirt = smoothstep(-0.02, 0.14, patches.add(stones.a.sub(0.6).mul(-0.12))).mul(grass.w);
    return mix(
      earth.rgb.mul(mix(face, vec3(slab), plan.y)).mul(patches.mul(-0.7).add(1)),
      grass.rgb.mul(earthDetail(p, patches)),
      dirt
    ).mul(airy());
  };

  return {
    index(look) {
      const key = JSON.stringify(look),
        old = known.get(key);
      if (old !== undefined) return old;
      // The first look stands in: what is drawn already keeps its own.
      if (known.size >= MAX_LOOKS) return 0;
      const at = known.size,
        { earth, grass, turf, patches, beds = 0, whole = false, crop = 0 } = look,
        [a, b] = [new THREE.Color(earth), new THREE.Color(grass)];
      rows[at * 3].set(a.r, a.g, a.b, turf);
      rows[at * 3 + 1].set(b.r, b.g, b.b, patches);
      rows[at * 3 + 2].set(beds, whole ? 1 : 0, crop, 0);
      known.set(key, at);
      return at;
    },
    material(kind, offset) {
      const key = `${kind}:${offset?.factor ?? 0}:${offset?.units ?? 0}`;
      let made = materials.get(key);
      if (!made) {
        const material = new MeshLambertNodeMaterial({
          side: THREE.DoubleSide,
          polygonOffset: !!offset,
          polygonOffsetFactor: offset?.factor ?? 0,
          polygonOffsetUnits: offset?.units ?? 0
        });
        material.name = `ce-ground-${key}`;
        material.colorNode = kind === "soil" ? soilColour() : pavingColour();
        made = material;
        materials.set(key, made);
      }
      return made;
    },
    detail: {
      key: () => (assets ? "pictures" : "plain"),
      paint(colour, point) {
        const p = vec2(point.x, point.y.negate()),
          [from, to] = [land.painted.earth, land.painted.grass],
          way = to.sub(from),
          share = dot(colour.sub(from), way).div(dot(way, way).max(0.0001)).clamp(0, 1),
          // Other colours than the land's own mixtures, as the woodland's, stay as they are.
          strange = smoothstep(0.03, 0.08, length(colour.sub(from.add(way.mul(share)))));
        return mix(
          openGround(p, land.shown.earth, land.shown.grass, share, float(PAINTED_PATCHES)).colour,
          colour,
          strange
        );
      }
    },
    setLand(painted, shown) {
      for (const [to, from] of [
        [land.painted, painted],
        [land.shown, shown]
      ] as const) {
        to.earth.value.set(from.earth);
        to.grass.value.set(from.grass);
      }
    },
    load(onLoaded) {
      if (loading || disposed) return;
      const pending = loadGroundAssets();
      if (!pending) return;
      loading = true;
      pending.then(
        loaded => {
          if (disposed) return;
          assets = loaded;
          loaded.users++;
          soilMap.value = loaded.textures.soil;
          turfMap.value = loaded.textures.turf;
          for (const material of showing) material.needsUpdate = true;
          showing.clear();
          onLoaded?.();
        },
        error => console.warn("The pictures of the ground could not be loaded; it stays plain.", error)
      );
    },
    shownBy(material) {
      if (!assets) showing.add(material);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const material of materials.values()) material.dispose();
      for (const blank of blanks) blank.dispose();
      if (assets && --assets.users === 0) for (const map of Object.values(assets.textures)) map.dispose();
    }
  };
}
