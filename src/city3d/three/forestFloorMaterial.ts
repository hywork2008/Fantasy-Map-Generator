import * as THREE from "three";
import {
  abs,
  attribute,
  cameraPosition,
  cos,
  cross,
  dFdx,
  dFdy,
  float,
  fract,
  fwidth,
  length,
  max,
  mix,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionWorld,
  sin,
  smoothstep,
  step,
  texture,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
  vec4
} from "three/tsl";
import { MeshLambertNodeMaterial, MeshStandardNodeMaterial, type Node } from "three/webgpu";
import { FOREST_ASSET_MANIFEST, type ForestTextureUse } from "@/buildings/landscape/forestAssetManifest";
import type { TreeSpecies } from "@/buildings/landscape/trees";
import { type ForestDensity, standGrowth } from "@/city-editor/generators/forestStand";
import { ROCK_SLOPE } from "@/city-editor/generators/terrainField/constants";
import { type ForestFloorLook, MAX_TONES } from "./forestFloorLook";
import { EDGE_REACH, type ForestEdgeMap, floorLight } from "./forestFloorPlan";
import { type GroundCover, ROCK_BLUE } from "./forestGroundTexture";
import { shorePaint } from "./shorePaint";

/** Linear multipliers: the pictures hold the shade between leaves as well. */
const GAIN = { litter: 1.75, needles: 1.7, earth: 1.55, pieces: 0.9 } as const;
/**
 * The real floor turns into the crowns that the thinned wood leaves out: with the distance, metres, and only as far as one
 * looks down on it (sine of the angle). Seen along the ground, between the trunks, it stays a floor.
 */
const CROWNS = { start: 40, end: 125, low: 0.1, high: 0.34 } as const;
/** Twigs seen against the ground are darker than the lit bark of the standing trees. */
const TWIGS = 0.5;
/** Metres a pixel spans, from where single crowns give way to their mean colour. */
const MERGE = { start: 1.2, end: 5 } as const;
/** Green of what grows where light comes in, and what it fades to. */
const UNDERGROWTH = { green: [0.085, 0.125, 0.035], straw: [0.16, 0.125, 0.06] } as const;
/** Fallen leaves beside those on the tree: darker among last year's, and no longer green. */
const FALLEN = [0.72, 0.5, 0.45] as const;
/** Linear multipliers on the picture of the litter: months after its fall, and under bare trees. */
const AGED = [0.84, 0.98, 1.1] as const,
  FADED = [0.98, 1.04, 1.12] as const;
/** What the floor keeps of its brightness in the shade of an open wood, and under a closed one in leaf. */
const SHADE = { open: 0.62, closed: 0.48 } as const;
const DRY_SOIL = [1.9, 1.75, 1.5] as const;

export interface ForestFloorMaterials {
  /**
   * For a mesh whose vertices are plan metres about `origin`; `painted` adds it to the ground's own vertex colours, over
   * the `land` that covers them outside the wood.
   */
  floor(origin: readonly [number, number], painted: boolean, land?: GroundCover): THREE.Material;
  pieces: THREE.Material;
  setLook(look: ForestFloorLook): void;
}

export function forestFloorMaterials(
  maps: Partial<Record<ForestTextureUse, THREE.Texture>> & { earth: THREE.Texture },
  edgeMap: Pick<ForestEdgeMap, "corner" | "meters">,
  edge: THREE.Texture,
  density: ForestDensity,
  first: ForestFloorLook,
  /** Where one species stands in groves of its own, and which. */
  groves?: { map: THREE.Texture; species: TreeSpecies }
): ForestFloorMaterials {
  const info = FOREST_ASSET_MANIFEST.textures,
    tones = Array.from({ length: MAX_TONES }, () => uniform(new THREE.Vector4())),
    cuts = Array.from({ length: MAX_TONES }, () => uniform(2)),
    meanTone = uniform(new THREE.Vector4()),
    groveTone = uniform(new THREE.Vector4()),
    fresh = uniform(new THREE.Vector3(1, 1, 1)),
    needleShare = uniform(0),
    dry = uniform(0),
    litterShare = uniform(1),
    /** How much the colours of neighbouring crowns differ: most while they turn. */
    lively = uniform(0),
    undergrowth = uniform(new THREE.Vector3()),
    shade = uniform(SHADE.open as number),
    /** The pictures show the crowns of the thinner woods: they grow with the trees. */
    growth = standGrowth(
      density,
      first.crowns.map(({ species }) => species)
    );

  const setLook = (look: ForestFloorLook) => {
    let sum = 0;
    const mean = new THREE.Vector4(),
      grove = look.crowns.find(({ species }) => species === groves?.species),
      mixed = look.crowns.filter(crown => crown !== grove),
      // A wood of nothing else has its one tone everywhere.
      crowns = mixed.length ? mixed : look.crowns,
      total = crowns.reduce((n, { share }) => n + share, 0) || 1;
    tones.forEach((tone, i) => {
      const crown = crowns[i];
      // Beyond any crown's number: never picked.
      cuts[i].value = crown ? sum : 2;
      if (!crown) return;
      tone.value.set(...crown.colour, crown.state === "bare" ? 0 : 1);
      mean.addScaledVector(tone.value, crown.share / total);
      sum += crown.share / total;
    });
    meanTone.value.copy(mean);
    if (grove) groveTone.value.set(...grove.colour, grove.state === "bare" ? 0 : 1);
    else groveTone.value.copy(mean);
    needleShare.value = look.ground.needles;
    dry.value = look.ground.dry;
    // By summer the leaves have half rotted, and in deep shade nothing hides the soil.
    litterShare.value = (0.62 + 0.38 * Math.min(1, look.autumn + look.bare)) * (1 - 0.8 * look.ground.dry);
    lively.value = look.autumn;
    // Bare crowns let the light through.
    const closed = density === "dense" ? (1 - look.low) * (1 - look.bare) : 0;
    shade.value = SHADE.open + (SHADE.closed - SHADE.open) * closed;
    const { meanColour } = info.litter,
      turned = look.autumn * 0.7;
    fresh.value.set(
      ...([0, 1, 2].map(k => {
        const now = (look.fresh[k] * FALLEN[k]) / (meanColour![k] * GAIN.litter);
        // Under bare trees it has faded to a greyer brown.
        const old = AGED[k] * (1 + (FADED[k] - 1) * look.bare);
        return old + (now - old) * turned;
      }) as [number, number, number])
    );
    const straw = Math.max(look.ground.dry * 0.8, 0.55 * look.autumn, 0.7 * look.bare);
    undergrowth.value.set(
      ...(UNDERGROWTH.green.map((c, k) => c + (UNDERGROWTH.straw[k] - c) * straw) as [number, number, number])
    );
  };
  setLook(first);

  const turned = (p: Node<"vec2">, meters: number, c: number, s: number) =>
    vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).div(meters);

  /** Colour and cover (0 outside the wood) at a place of the plan. */
  const floorAt = (p: Node<"vec2">) => {
    const away = cameraPosition.sub(positionWorld),
      distance = length(away),
      down = abs(away.y).div(max(distance, 0.001)),
      inside = texture(edge, p.sub(vec2(...edgeMap.corner)).div(edgeMap.meters))
        .r.mul(2)
        .sub(1)
        .mul(EDGE_REACH),
      canopy = (maps.crowns ?? maps.spires)!,
      canopyMeters = info.crowns.meters[0] * growth,
      heights = (maps.crowns ? info.crowns : info.spires).means![3],
      // The canopy's heights read coarsely: thick and thin patches some twenty and some seventy metres across.
      broad = texture(canopy, turned(p, 233, 0.8, 0.6))
        .level(float(3))
        .a.sub(heights),
      wide = texture(canopy, turned(p, 811, 0.6, -0.8))
        .level(float(3))
        .a.sub(heights),
      uneven = broad.mul(1.5).add(wide);

    // Near: litter over soil. A second copy, turned and larger, hides that the pictures repeat.
    const swap = smoothstep(-0.12, 0.12, broad),
      soilAt = texture(maps.earth, turned(p, info.earth.meters[0] * 1.31, 0.8, 0.6)),
      soil = soilAt.rgb.mul(GAIN.earth).mul(mix(vec3(1, 1, 1), vec3(...DRY_SOIL), dry)),
      laid = (map: THREE.Texture, meters: number) =>
        mix(texture(map, p.div(meters)), texture(map, turned(p, meters * 1.7, -0.6, 0.8)), swap),
      leaves = maps.litter && laid(maps.litter, info.litter.meters[0]),
      needles = maps.needles && laid(maps.needles, info.needles.meters[0]),
      leafy = leaves && vec4(leaves.rgb.mul(GAIN.litter).mul(mix(vec3(1, 1, 1), fresh, leaves.a)), leaves.a),
      needly = needles && vec4(needles.rgb.mul(GAIN.needles), needles.a),
      // Leaf and needle lie in patches, each in its share.
      shed =
        leafy && needly
          ? mix(leafy, needly, smoothstep(-0.12, 0.12, needleShare.sub(0.5).mul(0.7).sub(broad)))
          : (leafy ?? needly)!,
      covered = smoothstep(
        0.28,
        0.62,
        litterShare.add(uneven.mul(1.1)).add(shed.a.mul(0.3)).sub(soilAt.a.mul(0.34)).sub(0.12)
      ),
      light = smoothstep(0, 13, inside).oneMinus().mul(0.6).add(floorLight(density, first)),
      grown = smoothstep(
        0.35,
        0.85,
        light.add(wide.mul(1.6)).add(broad.mul(0.8)).add(soilAt.a.mul(0.25)).sub(0.08)
      ).mul(0.7),
      floor = mix(mix(soil, shed.rgb, covered), undergrowth.mul(soilAt.a.mul(1.1).add(0.45)), grown).mul(
        mix(shade, float(1), light.min(1))
      );

    // Far: the closed canopy from above, every crown in the colour of one of the wood's trees.
    const crownsAt = (map: THREE.Texture, meters: number) =>
        mix(texture(map, p.div(meters)), texture(map, turned(p, meters * 0.87, 0.6, 0.8)), swap),
      broadleaved = maps.crowns && crownsAt(maps.crowns, canopyMeters),
      pointed = maps.spires && crownsAt(maps.spires, info.spires.meters[0] * growth),
      level = (sample: Node<"vec4">, mean: number) => sample.r.div(mean),
      seen = (broadleaved ?? pointed)!,
      merged = smoothstep(MERGE.start, MERGE.end, length(fwidth(p))),
      number = seen.g,
      wobble = fract(number.mul(17.3)).sub(0.5);
    let tone: Node<"vec4"> = tones[0];
    for (let i = 1; i < MAX_TONES; i++) tone = mix(tone, tones[i], step(cuts[i], number));
    const scattered = mix(tone, meanTone, merged),
      single = groves
        ? mix(
            scattered,
            groveTone,
            smoothstep(0.35, 0.65, texture(groves.map, p.sub(vec2(...edgeMap.corner)).div(edgeMap.meters)).r)
          )
        : scattered,
      shine =
        broadleaved && pointed
          ? mix(level(broadleaved, info.crowns.means![0]), level(pointed, info.spires.means![0]), needleShare)
          : level(seen, (maps.crowns ? info.crowns : info.spires).means![0]),
      hue = mix(
        vec3(1, 1, 1),
        vec3(wobble.mul(0.35).add(1), wobble.mul(-0.7).add(1), wobble.mul(-0.4).add(1)),
        lively.mul(0.8).add(0.2).mul(merged.oneMinus())
      ),
      foliage = single.rgb.mul(shine.mul(0.8).add(0.12)).mul(hue).mul(broad.mul(0.7).add(1)),
      twigs = broadleaved ? broadleaved.b.mul(1.5).min(0.7) : float(0),
      bare = mix(floor.mul(0.8), single.rgb.mul(TWIGS), twigs),
      crowns = mix(mix(bare, foliage, single.a), floor, dry.mul(0.75)),
      above = smoothstep(CROWNS.start, CROWNS.end, distance).mul(smoothstep(CROWNS.low, CROWNS.high, down));

    // The edge frays out over a few metres, along the leaves that lie there.
    const cover = smoothstep(0, 2.6, inside.sub(shed.a.oneMinus().mul(0.8)).sub(soilAt.a.mul(0.9)));
    return { colour: mix(floor, crowns, above), cover };
  };

  return {
    setLook,
    floor(origin, painted, land) {
      const p = varying(vec2(positionGeometry.x.add(origin[0]), positionGeometry.z.negate().add(origin[1]))),
        { colour, cover } = floorAt(p);
      if (!painted) {
        const material = new MeshLambertNodeMaterial({ transparent: true, side: THREE.DoubleSide });
        material.colorNode = vec4(colour, cover);
        return material;
      }
      const material = new MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide }),
        ground = varying(positionGeometry),
        // The geometric normal, so that smoothed vertex normals cannot grow a wood on a cliff.
        face = normalize(cross(dFdx(ground), dFdy(ground))),
        slope = length(face.xz).div(max(abs(face.y), 0.0001)),
        soft = smoothstep(ROCK_SLOPE * 0.9, ROCK_SLOPE * 1.1, slope).oneMinus(),
        bare = attribute<"vec3">("color", "vec3"),
        // The map is about the centre, as the ground's own vertices are.
        point = vec2(ground.x, ground.z.negate()),
        around = land && texture(land.map, point.div(land.extent).add(0.5)),
        laid = around && (land.detail ? land.detail.paint(around.rgb, point) : around.rgb);
      const covered = mix(
        around && laid ? mix(bare, laid, around.a.mul(smoothstep(ROCK_BLUE.to, ROCK_BLUE.from, bare.b))) : bare,
        colour,
        cover.mul(soft)
      );
      material.colorNode = land?.shore ? shorePaint(covered, point, land.shore) : covered;
      return material;
    },
    pieces: pieceMaterial()
  };
}

/** Boulders and plants, each shrinking away at the end of its own range. */
function pieceMaterial(): THREE.Material {
  const material = new MeshLambertNodeMaterial({ side: THREE.DoubleSide }),
    place = attribute<"vec4">("itemPlace", "vec4"),
    shape = attribute<"vec4">("itemShape", "vec4"),
    c = cos(place.w),
    s = sin(place.w),
    turn = (p: Node<"vec3">) => vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s))),
    distance = modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz.sub(cameraPosition).length(),
    size = smoothstep(shape.y.mul(0.72), shape.y, distance).oneMinus().mul(shape.x);
  material.positionNode = place.xyz.add(
    turn(positionGeometry)
      .mul(vec3(1, shape.z, 1))
      .mul(size)
  );
  material.normalNode = normalize(varying(transformNormalToView(turn(normalGeometry))));
  material.colorNode = attribute<"vec3">("color", "vec3")
    .div(FOREST_ASSET_MANIFEST.colourScale)
    .mul(attribute<"vec4">("itemTint", "vec4").xyz)
    .mul(GAIN.pieces);
  return material;
}
