/**
 * The standalone forts the audits measure, and how they read a fort's curtain and way up. Shared by the scarp audit
 * (`fortCastleScarpAudit.cli.test.ts`) and the natural terrain audit (`naturalFortTerrainAudit.cli.test.ts`), so the
 * same seed gives both the same fort.
 */
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castle";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import {
  defaultVectorCityChoices,
  vectorCityRequest,
  vectorFortGroundRequest
} from "@/city-editor/generators/vector/generation/editorCity";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortGround, FortReliefClass, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { densify } from "./fortCurtainMetrics";

const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

/** The water a landform is generated with. */
export type FortAuditRoute = "plain" | "river" | "coast";

/** A river bend gets a river, a headland a coast. */
export const fortAuditRoute = (fortTerrain: FortTerrainSetting): FortAuditRoute =>
  fortTerrain === "river-bend" ? "river" : fortTerrain === "coastal-headland" ? "coast" : "plain";

/** A standalone fort as the audits generate it: 250 people, high medieval, on a 1,200 m frame. */
export function generateAuditFort(
  seed: string,
  fortTerrain: FortTerrainSetting,
  fortRelief: FortReliefClass,
  route: FortAuditRoute,
  fortGround: FortGround = "legacy"
) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(250),
    historicalPeriod: "highMedieval",
    fortTerrain,
    fortRelief,
    elevationRelief: 1,
    forestSettings: { version: 1, mode: "surroundings", density: "standard" }
  };
  const water =
    route === "river" ? { rivers: ["meander"] } : route === "coast" ? { coast: "bay", rivers: [] } : { rivers: [] };
  settings.config = withPortTargets({
    ...settings.config,
    ...(water as Partial<GenerationSettings["config"]>),
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1, frameScale: 1 };
  if (fortGround === "natural") {
    const ground = vectorFortGroundRequest({ ...editorInput, settings: { ...settings, fortGround } }, seed);
    if (!ground) throw new Error("natural ground expected");
    return dispatchVectorGeneration(ground.source, ground.task).document;
  }
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed,
      targetPopulation: 250,
      mode: "medieval-facilities",
      frameScale: 1
    },
    () => {
      throw new Error("editor input expected");
    }
  );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

/** The fort's curtain as a ring of points, its closing point dropped. */
export function fortCurtainRing(doc: VectorCityDocument): Point[] | undefined {
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  if (!curtain) return undefined;
  const ring = samplePath(curtain).map(sample => sample.point);
  if (ring.length > 2 && Math.hypot(ring[0][0] - ring.at(-1)![0], ring[0][1] - ring.at(-1)![1]) < 1e-6) ring.pop();
  return ring;
}

/** The castle approach from its gate down to its foot. */
export function fortWayUp(doc: VectorCityDocument, ring: Point[]): Point[] | undefined {
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  if (!approach) return undefined;
  const way = samplePath(approach).map(sample => sample.point);
  return pointInPolygon(way.at(-1)!, ring) ? way.reverse() : way;
}

/** The way up is read this finely; rises and falls smaller than this are noise. */
const ROUTE_STEP_METERS = 2;
const ROUTE_HYSTERESIS_METERS = 1;

/** How the way up rises and falls from the gate to its foot (§13): the roller coaster the next design addresses. */
export function wayUpMetrics(h: (p: Point) => number, gateFirst: readonly Point[], ring: Point[]) {
  const all = densify(gateFirst, ROUTE_STEP_METERS, false).map(s => s.point),
    // The way is read from where it leaves the curtain: its stretch inside the castle is the court's floor.
    leave = Math.max(
      0,
      all.findIndex(p => !pointInPolygon(p, ring))
    ),
    points = all.slice(leave),
    z = points.map(h),
    length = (points.length - 1) * ROUTE_STEP_METERS;
  let travel = 0,
    climbsDown = 0,
    reversals = 0,
    direction = 0,
    anchor = z[0],
    gate60 = 0,
    max10 = 0;
  for (let i = 1; i < z.length; i++) {
    travel += Math.abs(z[i] - z[i - 1]);
    // Walking down from the gate, any stretch that climbs again is against the way's fall.
    if (z[i] > z[i - 1]) climbsDown += z[i] - z[i - 1];
    if (Math.abs(z[i] - anchor) >= ROUTE_HYSTERESIS_METERS) {
      const sign = Math.sign(z[i] - anchor);
      if (direction && sign !== direction) reversals++;
      direction = sign;
      anchor = z[i];
    }
    if (i * ROUTE_STEP_METERS <= 60) gate60 = Math.max(gate60, Math.abs(z[i] - z[i - 1]) / ROUTE_STEP_METERS);
    const back = i - 10 / ROUTE_STEP_METERS;
    if (back >= 0) max10 = Math.max(max10, Math.abs(z[i] - z[back]) / 10);
  }
  const net = z[0] - z.at(-1)!;
  return {
    lengthMeters: length,
    netDropMeters: +net.toFixed(1),
    travelMeters: +travel.toFixed(1),
    travelToNet: +(travel / Math.max(1, Math.abs(net))).toFixed(2),
    climbAgainstMeters: +climbsDown.toFixed(1),
    reversals,
    maxGrade10m: +max10.toFixed(2),
    gate60Grade: +gate60.toFixed(2)
  };
}
