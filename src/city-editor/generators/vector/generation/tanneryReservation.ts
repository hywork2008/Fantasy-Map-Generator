import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { TanneryBends } from "@/city-editor/types/vector/urban";
import type { UnplacedFacility } from "./facilityLotSteps/result";
import { boxOf } from "./perimeterPlan/boxes";
import { bankRuns } from "./tanneryRowSteps/banks";
import { layTannersLanes } from "./tanneryRowSteps/lanes";
import { laneSetAside, surveyRowLand } from "./tanneryRowSteps/rowLand";
import { joinTownLand } from "./tanneryRowSteps/townLand";
import { isWetTannery } from "./tanneryRowSteps/wetTannery";
import { layYardSites, yardModel, yardPlacement } from "./tanneryRowSteps/yards";

/** Times the row is laid again on other runs after a run's yards found no lane. */
const TANNERY_ROW_ROUNDS = 4;
/** Fronts closer than this along the row share one lane. */
const LANE_GROUP_GAP_METERS = 30;

export interface TanneryRow {
  placed: string[];
  unplaced: UnplacedFacility[];
  lanes: string[];
  leats: string[];
  /** Ground between a leat and the river: drying grounds, kept clear of streets and houses. */
  islands: VectorPolygon[];
}

/**
 * The wet tanneries as one row on the bank below the town (tanners' row plan, method A): yards side by side on straight
 * chords of the bank, each turned and mirrored so its back stands on the water with the intake upstream. The row is
 * reserved before the street plan, so the streets and lots keep off it; a yard needs the town's land under it, clear of
 * roads, gates and other reserved land, and stands nearest the town first. Doors are joined to the streets once they are
 * laid (`connectTanneryRow`).
 */
export function reserveTanneryRow(
  doc: VectorCityDocument,
  requests: readonly BVFacilityRequest[],
  core: (p: Point) => boolean,
  /** Joins a new lane's start to the road it leaves (the urban pass's junction helper). */
  joinAnchors: (anchors: CurveAnchor[]) => void,
  /** How the row meets the river's bends (VectorUrbanSettings.tanneryBends). */
  bends: TanneryBends = "continuous"
): TanneryRow {
  const row = requests.filter(isWetTannery);
  if (!row.length || !doc.site) return { placed: [], unplaced: [], lanes: [], leats: [], islands: [] };
  const model = yardModel(row[0].asset, bends),
    frontage = model.row.frontageMeters,
    land = surveyRowLand(doc),
    banks = bankRuns(doc, core, row.length * frontage * 4 + 400, row.length * frontage * 1.25),
    { sites, leats, islands } = layYardSites(doc, banks.runs, model, land, bends),
    setAside = laneSetAside(doc);
  const placed: string[] = [],
    lanes: string[] = [],
    used = new Set<number>(),
    barred = new Set<number>(),
    runOf = new Map<string, number>(),
    // Requests not yet standing in the row; a yard given back returns its request here.
    pending = [...row],
    requestOf = new Map<string, BVFacilityRequest>();
  let framed = banks.framed;
  // A run whose yards no lane can reach (a bank winding away from every road) gives its bank back, and the rest of
  // the row is laid on the next run instead.
  for (let round = 0; round < TANNERY_ROW_ROUNDS && placed.length < row.length; round++) {
    const fresh: string[] = [];
    for (const [index, site] of sites.entries()) {
      if (!pending.length) break;
      if (used.has(index) || barred.has(site.run)) continue;
      used.add(index);
      const placement = yardPlacement(doc, site, pending[0], model, land);
      if (placement === "frame") framed = true;
      if (!placement || placement === "frame") continue;
      doc.placements[placement.id] = placement;
      for (const polygon of placement.building!.reserved) land.occupied.insert({ ...boxOf(polygon.outer), polygon });
      fresh.push(placement.id);
      runOf.set(placement.id, site.run);
      requestOf.set(placement.id, pending.shift()!);
    }
    if (!fresh.length) break;
    const laid = [...fresh];
    // Yards with no road or street before them are served by a tanners' lane along their fronts.
    lanes.push(
      ...layTannersLanes(doc, fresh, {
        water: land.water,
        setAside,
        half: land.half,
        joinAnchors,
        // A continuous row keeps one lane round its bends.
        groupGapMeters: bends === "continuous" ? frontage * 2.5 : LANE_GROUP_GAP_METERS
      })
    );
    for (const id of laid)
      if (!fresh.includes(id)) {
        barred.add(runOf.get(id)!);
        pending.push(requestOf.get(id)!);
      }
    placed.push(...fresh);
  }
  // A leat no yard stands on is not dug.
  const kept = new Set(placed.map(id => doc.placements[id].position.join(","))),
    dug = leats.filter(leat => leat.yards.some(y => kept.has(y.position.join(","))));
  for (const leat of leats) if (!dug.includes(leat)) delete doc.paths[leat.id];
  joinTownLand(doc, placed);
  return {
    placed,
    lanes,
    leats: dug.map(l => l.id),
    islands: dug.length ? islands : [],
    unplaced: row
      .filter(r => !placed.some(id => requestOf.get(id) === r))
      .map(r => ({ id: r.id, reason: framed ? "frame" : "river" }))
  };
}
