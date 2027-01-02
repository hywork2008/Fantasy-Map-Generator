import RBush from "rbush";
import { placementFootprint } from "@/buildings/placementModels";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { cellHouseCount, cellHouseRing } from "@/city-editor/generators/vector/fabric/pack";
import { vectorCrossTown } from "@/city-editor/generators/vector/generation/civicFurniture";
import { vectorTownProfile } from "@/city-editor/generators/vector/generation/housingCulture";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import { growthRandom } from "@/utils/urbanMorphology";
import { angleTo } from "./japaneseModels";
import type { VectorRenderSurface } from "./renderDataTypes";
import {
  type Box,
  boxOf,
  CORNER_METERS,
  crossingsOf,
  exitsOf,
  freeGround,
  gap,
  HOUSE_REACH_METERS,
  type Place,
  placesBeside,
  rectangle,
  streetsOf
} from "./waysides";

/**
 * The crosses and picture shrines by the roads outside a Christian town, as the Jizo stand by a Japanese one
 * (docs/plan/ce-meshless-european-waysides.md). Derived from the finished drawing, never saved.
 */
export type RoadsideCrossModel = "wayside-cross" | "wayside-shrine" | "wayside-cross-canopied";

export interface RoadsideCross {
  modelId: RoadsideCrossModel;
  center: Point;
  /** The turn that faces it to the road, radians counter-clockwise. */
  angle: number;
  /** The ground it stands on. */
  ring: Point[];
}

/** The most of them by a town, and how far apart they stand. Hypotheses: Norwich had about ten round it. */
const MOST = 10;
const APART_METERS = 90;
/** A fork in the country is given one by this many people of the town, after the roads out of it. A hypothesis. */
const PEOPLE_PER_FORK = 2000;
/** What a town has by its roads, by the style of its houses: the first share of them the region's own form, the rest
 * plain crosses. The forms are attested by region, the shares are hypotheses. */
const FORMS: Partial<Record<string, { model: RoadsideCrossModel; share: number }>> = {
  "northern-urban": { model: "wayside-shrine", share: 0.75 },
  "northern-wooded": { model: "wayside-shrine", share: 0.75 },
  mediterranean: { model: "wayside-cross-canopied", share: 0.5 }
};
/** The share a Protestant town still has from 1600 on, after the Reformation broke many. A hypothesis. */
const PROTESTANT_KEPT = 0.35;
/** Ground kept clear round each, past its own steps. */
const MARGIN_METERS = 0.15;

/** Whether a town has them: a Christian one on a European plan from the early Middle Ages. */
function hasRoadsideCrosses(doc: VectorCityDocument): boolean {
  return (
    plotRegionOf(doc.urban?.settings.plotFabric) === "europe" &&
    doc.context.settlementGroup !== "fort" &&
    historicalPeriodIndex(doc.context.historicalPeriod ?? "lateMedieval") >= historicalPeriodIndex("earlyMedieval") &&
    vectorCrossTown(doc)
  );
}

export function roadsideCrosses(
  doc: VectorCityDocument,
  surfaces: readonly VectorRenderSurface[],
  frame: { center: Point; extent: number }
): RoadsideCross[] {
  const cells = Object.values(doc.fabric?.cells ?? {});
  if (!cells.length || !hasRoadsideCrosses(doc)) return [];
  const profile = vectorTownProfile(doc);
  if (profile === "japanese") return [];
  const period = historicalPeriodIndex(doc.context.historicalPeriod ?? "lateMedieval"),
    // The picture pillar and the canopied cross are attested from the 14th century.
    form = period >= historicalPeriodIndex("lateMedieval") ? FORMS[profile] : undefined,
    reformed =
      doc.site?.descriptor?.civilization?.faith === "protestant" && period >= historicalPeriodIndex("maritimeEra"),
    people = doc.urban?.report.targetPopulation ?? 0,
    out: RoadsideCross[] = [],
    roads = streetsOf(doc).filter(street => street.road),
    sites = Object.values(doc.placements).map(p => p.site.outer),
    ground = freeGround(surfaces, sites),
    houses = cells.flatMap(cell =>
      Array.from({ length: cellHouseCount(cell) }, (_, i) => polygonCentroid(cellHouseRing(cell, i)))
    ),
    half = frame.extent / 2 - 4,
    inFrame = ([x, y]: Point) => Math.abs(x - frame.center[0]) < half && Math.abs(y - frame.center[1]) < half,
    draw = (key: string) => growthRandom(`${doc.recipe.seed}:roadside-cross:${key}`);
  const stand = (place: Place, modelId: RoadsideCrossModel): boolean => {
    const size = placementFootprint(modelId, "high");
    if (!size || out.some(cross => gap(cross.center, place.at) < APART_METERS)) return false;
    const width = 2 * (size.halfX + MARGIN_METERS),
      depth = 2 * (size.halfZ + MARGIN_METERS),
      ring = rectangle(place, [width, depth]);
    if (!ring.every(inFrame) || !ground.clear(ring, false)) return false;
    ground.take(ring);
    const { at, out: toRoad } = place;
    out.push({
      modelId,
      center: [at[0] - (toRoad[0] * depth) / 2, at[1] - (toRoad[1] * depth) / 2],
      angle: angleTo(toRoad),
      ring
    });
    return true;
  };
  /** The region's form where there is room for it by the road, else a plain cross. */
  const raise = (key: string, places: readonly Place[]) => {
    if (reformed && draw(`${key}:kept`) >= PROTESTANT_KEPT) return;
    const models: RoadsideCrossModel[] =
      form && draw(key) < form.share ? [form.model, "wayside-cross"] : ["wayside-cross"];
    models.some(model => places.some(place => stand(place, model)));
  };

  // Where each road leaves the last houses.
  for (const places of exitsOf(roads, houses, doc.site?.center ?? frame.center)) {
    if (out.length >= MOST) break;
    raise(places[0].key, places);
  }
  // Then by the forks of the roads out in the country.
  const housed = new RBush<Box>(),
    beside = new RBush<Box & { place: Place }>();
  housed.load(houses.map(p => boxOf([p])));
  beside.load(roads.flatMap(s => placesBeside(s, 1.2, 0.6).map(place => ({ ...boxOf([place.at]), place }))));
  const most = Math.min(MOST, out.length + Math.round(people / PEOPLE_PER_FORK));
  for (const fork of crossingsOf(roads)
    .filter(p => !housed.collides(boxOf([p], HOUSE_REACH_METERS)))
    .sort((a, b) => draw(a.map(Math.round).join()) - draw(b.map(Math.round).join()))) {
    if (out.length >= most) break;
    raise(
      fork.map(Math.round).join(),
      beside
        .search(boxOf([fork], CORNER_METERS))
        .map(item => item.place)
        .sort((p, q) => gap(p.at, fork) - gap(q.at, fork))
    );
  }
  return out;
}
