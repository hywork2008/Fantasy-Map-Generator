import {
  type OpusGuildHouseExterior,
  opusGuildHouseModel,
  opusGuildHouseSpecKey,
  opusGuildHouseSpecOf
} from "@/buildings/medieval/opusGuildHouseProfiles";
import { type OpusRearWorksExterior, opusRearWorksModel } from "@/buildings/medieval/opusRearWorksProfiles";
import {
  OPUS_WORKHOME_FRONTS,
  OPUS_WORKHOME_PRESET_ENVELOPES,
  type OpusWorkhomeExterior,
  opusWorkhomeModel,
  opusWorkhomeSpecKey,
  opusWorkhomeSpecOf,
  opusWorkhomeStoreys
} from "@/buildings/medieval/opusWorkhomeProfiles";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { growthRandom } from "@/utils/urbanMorphology";
import { vectorTownCulture, vectorTownProfile } from "./housingCulture";
import { type Box, boxesMeet, boxOf } from "./perimeterPlan/boxes";

/** Shares of the drawn street fronts (provisional, plan §8): shutters open, a door left ajar, a signboard hung. */
const OPEN_SHOP = 0.7;
const AJAR_DOOR = 0.2;
const SIGNBOARD = 0.7;
/** Sites closer than this share a party wall. */
const TOUCH_METERS = 0.3;

const ring = (outer: readonly [number, number][]) => [...outer, outer[0]];
interface Dressed {
  outer: [number, number][];
  box: Box;
  key: string;
}
/** The fronts of the dressed houses that share a party wall with a site. */
function neighbouringFronts(dressed: readonly Dressed[], outer: [number, number][], box: Box): string[] {
  const reach = {
    minX: box.minX - TOUCH_METERS,
    minY: box.minY - TOUCH_METERS,
    maxX: box.maxX + TOUCH_METERS,
    maxY: box.maxY + TOUCH_METERS
  };
  return dressed.filter(d => boxesMeet(d.box, reach) && touching(d.outer, outer)).map(d => d.key);
}
function touching(a: readonly [number, number][], b: readonly [number, number][]) {
  const closedA = ring(a),
    closedB = ring(b);
  return (
    a.some(p => nearestOnPolyline(p, closedB).dist < TOUCH_METERS) ||
    b.some(p => nearestOnPolyline(p, closedA).dist < TOUCH_METERS)
  );
}

/**
 * Give each generated trade workhome its street front (docs/plan/bv-workhome-facade-variation.md §4.5, W3): the
 * town's culture, and per facility the street face, storeys, shutters, door, sign and shade from its own draw, so a
 * save draws the same town again. Two workhomes sharing a party wall never show the same front. The placement keeps
 * its envelope and door; only its saved height follows the model. A rear works behind a shop-house takes the town's
 * culture too.
 */
export function dressWorkhomes(doc: VectorCityDocument, ids: readonly string[]) {
  const culture = vectorTownCulture(vectorTownProfile(doc)),
    period = doc.context.historicalPeriod,
    faceFixed = OPUS_WORKHOME_FRONTS[culture].face,
    dressed: Dressed[] = [];
  for (const id of ids) {
    const p = doc.placements[id];
    if (p?.origin !== "automatic" || p.building?.kind !== "facility") continue;
    const box = boxOf(p.site.outer);
    const r = (k: string) => growthRandom(`workhome-exterior:${id}:${k}`);
    // A guild house (W5b): the town's culture, its portal and shade from its own draw; never the front of a
    // neighbouring one.
    if (opusGuildHouseModel(p.modelId)) {
      const saved = p.exterior as OpusGuildHouseExterior | undefined,
        exterior: OpusGuildHouseExterior = {
          ...(saved?.widthMeters
            ? { widthMeters: saved.widthMeters, depthMeters: saved.depthMeters, mirror: saved.mirror }
            : {}),
          culture,
          entranceFace: faceFixed ?? (r("face") < 0.5 ? "gable" : "eave"),
          storeys: 3,
          door: r("door") < AJAR_DOOR ? "ajar" : "closed",
          shade: Math.min(2, Math.floor(r("shade") * 3)) as 0 | 1 | 2
        },
        keyOf = (e: OpusGuildHouseExterior) => opusGuildHouseSpecKey(opusGuildHouseSpecOf(p.modelId, e)!),
        neighbours = neighbouringFronts(dressed, p.site.outer, box);
      for (let step = 0; step < 3 && neighbours.includes(keyOf(exterior)); step++)
        exterior.shade = ((exterior.shade + 1) % 3) as 0 | 1 | 2;
      p.exterior = exterior;
      dressed.push({ outer: p.site.outer, box, key: keyOf(exterior) });
      continue;
    }
    // A shop-house's rear works (docs/plan/ce-town-trade-rear-works.md R2): the town's walls, its own shade.
    if (opusRearWorksModel(p.modelId)) {
      const saved = p.exterior as OpusRearWorksExterior | undefined,
        exterior: OpusRearWorksExterior = {
          ...(saved?.widthMeters
            ? { widthMeters: saved.widthMeters, depthMeters: saved.depthMeters, mirror: saved.mirror }
            : {}),
          culture,
          shade: Math.min(2, Math.floor(r("shade") * 3)) as 0 | 1 | 2
        };
      p.exterior = exterior;
      continue;
    }
    const model = opusWorkhomeModel(p.modelId);
    if (!model) continue;
    // A workhome fitted to its burgage plot keeps the plot's envelope and its door side (W4).
    const fit = p.exterior?.widthMeters
        ? { widthMeters: p.exterior.widthMeters, depthMeters: p.exterior.depthMeters, mirror: p.exterior.mirror }
        : {},
      width = fit.widthMeters ?? OPUS_WORKHOME_PRESET_ENVELOPES[model.form][0];
    const exterior: OpusWorkhomeExterior = {
      ...fit,
      culture,
      entranceFace: faceFixed ?? (r("face") < 0.5 ? "gable" : "eave"),
      storeys: opusWorkhomeStoreys(period, width, r("storeys")),
      shop: r("shop") < OPEN_SHOP ? "open" : "closed",
      door: r("door") < AJAR_DOOR ? "ajar" : "closed",
      sign: r("sign") < SIGNBOARD ? "board" : "none",
      shade: Math.min(2, Math.floor(r("shade") * 3)) as 0 | 1 | 2
    };
    for (const k of ["widthMeters", "depthMeters", "mirror"] as const)
      if (exterior[k] === undefined) delete exterior[k];
    const neighbours = neighbouringFronts(dressed, p.site.outer, box),
      keyOf = (e: OpusWorkhomeExterior) => opusWorkhomeSpecKey(opusWorkhomeSpecOf(p.modelId, e)!);
    // The next front in a fixed order: the street face, then the shade, then the shutters.
    for (let step = 0; step < 6 && neighbours.includes(keyOf(exterior)); step++)
      if (step === 0 && !faceFixed) exterior.entranceFace = exterior.entranceFace === "gable" ? "eave" : "gable";
      else if (step < 4) exterior.shade = ((exterior.shade + 1) % 3) as 0 | 1 | 2;
      else exterior.shop = exterior.shop === "open" ? "closed" : "open";
    p.exterior = exterior;
    dressed.push({ outer: p.site.outer, box, key: keyOf(exterior) });
  }
}
