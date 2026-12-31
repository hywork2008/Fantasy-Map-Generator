import { placementFootprint } from "@/buildings/placementModels";
import { layoutCultureCemeteryOnSite } from "@/city-editor/generators/cultureCemeteryLayout";
import { nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import { insetConvexKernel } from "@/city-editor/generators/lotGeometry";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { regionBoolean, regionsExceed, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFeature } from "@/city-editor/types/vector/environment";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type BurialCultureProfile, getBurialCulturePreset } from "@/data/burialCultures";
import { raiseVectorChurchyardFurniture } from "./civicFurniture";
import { PLAIN_CIVIC_PLAN } from "./civicPlan";
import { siteVectorCemetery } from "./civicSteps/cemetery";
import { vectorCivicPlan } from "./civicSteps/ground";
import { box, CIVIC_PALACE_MODEL_ID, type CivicOptions, vectorCivicLayout } from "./civicSteps/layout";

export { vectorCivicOffset, vectorCivicPlan } from "./civicSteps/ground";
export { connectVectorCivicCentre } from "./civicSteps/lanes";
export { CIVIC_PALACE_MODEL_ID, vectorBurial, vectorCivicLayout } from "./civicSteps/layout";

/** A civic centre whose ground is already chosen (`townSites.ts`), its buildings turned by the angles given. */
export interface PlacedCivicCentre {
  specs: {
    id: string;
    kind: VectorFeature["kind"];
    boundary: VectorPolygon;
    center: Point;
    /** A churchyard's axes: along its gate's side, and away from the gate. */
    axes?: [Point, Point];
  }[];
  church?: { center: Point; angle: number };
  palace?: { center: Point; angle: number };
}

/** `box` turned by `angle` about its centre. */
const turnedBox = (center: Point, width: number, height: number, angle: number) =>
  angle
    ? {
        outer: box([0, 0], width, height).outer.map(
          ([x, y]): Point => [
            center[0] + x * Math.cos(angle) - y * Math.sin(angle),
            center[1] + x * Math.sin(angle) + y * Math.cos(angle)
          ]
        ),
        holes: [] as Point[][]
      }
    : box(center, width, height);

const facing = (degrees: number) => ((degrees % 360) + 360) % 360;

/** Reserve central civic land before routing or housing. No facility search or city mesh is used. An FMG city or a
 * synthesized site takes it where its roads and water leave room (`vectorCivicOffset`); false when none does. The
 * cemetery is laid or sited whether or not the town has a church. */
export function seedVectorCivicCentre(
  doc: VectorCityDocument,
  options: CivicOptions,
  profile: BurialCultureProfile = getBurialCulturePreset("medieval_parish"),
  placed?: PlacedCivicCentre
): boolean {
  const road = Object.values(doc.paths).find(p => p.role === "road");
  if (!doc.site || !road) return false;
  const chosen = placed ? { plan: PLAIN_CIVIC_PLAN, offset: [0, 0] as Point } : vectorCivicPlan(doc, options);
  if (!chosen) return false;
  const { plan, offset } = chosen,
    laid = vectorCivicLayout(doc.context.targetPopulation ?? 0, options, plan);
  const at = (p: Point): Point => [p[0] + offset[0], p[1] + offset[1]],
    layout = {
      ...laid,
      churchCenter: placed?.church?.center ?? at(laid.churchCenter),
      palaceCenter: placed ? placed.palace?.center : laid.palaceCenter && at(laid.palaceCenter),
      specs:
        placed?.specs ??
        laid.specs.map(s => ({
          ...s,
          center: at(s.center),
          boundary: { outer: s.boundary.outer.map(at), holes: [] as Point[][] }
        }))
    },
    { church, churchCenter } = layout,
    churchAngle = placed ? (placed.church?.angle ?? 0) : laid.churchAngle,
    palaceAngle = placed ? (placed.palace?.angle ?? 0) : (laid.palaceAngle ?? 0),
    specs: (Omit<(typeof layout.specs)[number], "boundary"> & { boundary: VectorPolygon; axes?: [Point, Point] })[] = [
      ...layout.specs
    ];
  const water = allVectorWater(doc);
  // A cemetery outside the town or on a river bank (P6a); the site grows to take one outside it.
  if (options.burial && options.burial !== "churchyard" && options.burial !== "none") {
    const sited = siteVectorCemetery(
      doc,
      options.burial,
      layout.cemetery,
      specs.map(s => s.boundary),
      profile
    );
    if (sited) {
      specs.push({ id: "feature:civic-cemetery", kind: "cemetery", ...sited });
      if (options.burial === "extramural") doc.site.domain = regionBoolean(doc.site.domain, [sited.boundary], "union");
    }
  }
  if (specs.some(s => regionsOverlap([s.boundary], water, 1e-5) || regionsExceed([s.boundary], doc.site!.domain, 1e-5)))
    throw Error("civic-site-space");
  doc.environment ??= { features: {}, hidden: [] };
  for (const s of specs) {
    const access = nearestRoadAnchor(road, s.center),
      target = evaluateAnchor(road, access),
      entrance = nearestOnPolyline(target, [...s.boundary.outer, s.boundary.outer[0]]).point;
    doc.environment.features[s.id] = {
      id: s.id,
      kind: s.kind,
      boundary: s.boundary,
      access,
      entrance,
      connector: [entrance, target],
      pathIds: [],
      placementIds: [],
      pieces:
        s.kind === "market"
          ? [{ id: `${s.id}:ground`, role: "ground", polygon: s.boundary, heightMeters: 0.02, color: "#d9cfba" }]
          : [],
      settings: {
        density: 0,
        heightMeters: church.heightMeters,
        activity: "closed",
        culture: "stone",
        moatWidthMeters: 0
      },
      editPolicy: "editable"
    };
  }
  // The capital's palace or government hall in its forecourt, facing the plaza (plan §5.2.5).
  const palaceFeature = doc.environment.features["feature:civic-palace"];
  if (palaceFeature && layout.palaceCenter) {
    const footprint = placementFootprint(CIVIC_PALACE_MODEL_ID, "low");
    if (!footprint) throw Error("civic-palace-model");
    const site = turnedBox(layout.palaceCenter, footprint.halfX * 2, footprint.halfZ * 2, palaceAngle),
      id = "civic:palace";
    doc.placements[id] = {
      id,
      modelId: CIVIC_PALACE_MODEL_ID,
      position: layout.palaceCenter,
      facingDegrees: facing((palaceAngle * 180) / Math.PI),
      origin: "manual",
      editPolicy: "editable",
      site,
      accesses: [palaceFeature.access],
      appearance: { quality: "low" },
      display: {
        kind: "landmark",
        footprint: [site],
        provenance: "copied",
        note: "The capital's palace or government hall on its plaza; excluded from residential capacity.",
        dwellings: 0
      }
    };
    palaceFeature.placementIds.push(id);
  }
  if (options.temple && (!placed || placed.church)) {
    const f = doc.environment.features["feature:civic-church"],
      // Every tier has a BV model; the site is its measured envelope (west front at -X, as the basilica).
      modelId = church.modelId,
      footprint = placementFootprint(modelId, "low");
    if (!footprint) throw Error("civic-church-model");
    const site = turnedBox(churchCenter, footprint.halfX * 2, footprint.halfZ * 2, churchAngle),
      id = "civic:church";
    doc.placements[id] = {
      id,
      modelId,
      position: churchCenter,
      facingDegrees: facing(180 + (churchAngle * 180) / Math.PI),
      origin: "manual",
      editPolicy: "editable",
      site,
      accesses: [f.access],
      appearance: { quality: "low" },
      display: {
        kind: "landmark",
        footprint: [site],
        provenance: "copied",
        note: `Church (tier ${church.tier}) sized for the population; excluded from residential capacity.`,
        dwellings: 0
      }
    };
    f.placementIds.push(id);
  }
  const cemetery = specs.find(s => s.kind === "cemetery");
  if (cemetery) {
    // The churchyard's gate faces the church, or the plaza's lane where it has no church; a sited cemetery's faces its
    // road (its second axis points away).
    const [x, y] = cemetery.axes ?? [
        [1, 0],
        [0, 1]
      ],
      safe = insetConvexKernel(
        cemetery.boundary.outer,
        cemetery.boundary.outer.map(() => 1.4)
      ),
      center = polygonCentroid(safe),
      roadSide = Math.min(...safe.map(p => (p[0] - center[0]) * y[0] + (p[1] - center[1]) * y[1])),
      gate: Point = cemetery.axes
        ? [center[0] + y[0] * roadSide, center[1] + y[1] * roadSide]
        : options.temple
          ? [center[0], Math.max(...safe.map(p => p[1]))]
          : [Math.max(...safe.map(p => p[0])), center[1]];
    const plan = layoutCultureCemeteryOnSite(
      { water: water.map(p => p.outer), hasTrees: true },
      {
        id: "civic:cemetery",
        version: 1 as const,
        seed: `civic-${doc.recipe.seed}`,
        form: "field" as const,
        boundary: cemetery.boundary.outer,
        courtyards: [],
        parts: [],
        accesses: [],
        trees: [],
        gatePoint: gate,
        burialProfile: profile,
        provenance: "generated" as const,
        locked: false
      },
      safe,
      gate,
      center,
      x,
      y
    );
    doc.environment.landscape = {
      version: 1,
      context: { seed: doc.recipe.seed, burialProfile: profile },
      forest: {
        settings: { version: 1, mode: "legacy", density: "standard" },
        domains: { legacy: [], farmland: [], surroundings: [] },
        farmland: [],
        regionIds: [],
        farmRegionIds: []
      },
      parks: [],
      farmSources: [],
      farms: [],
      cemeteries: [plan],
      trees: []
    };
    // A Christian churchyard's cross and lych-gate (B6b); a yard full of graves keeps neither.
    raiseVectorChurchyardFurniture(doc);
  }
  return true;
}
