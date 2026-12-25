import { nearestOnPolyline, pointInPolygon, polygonArea, segmentsIntersect } from "@/city-editor/generators/geom";
import type { Monastery, MonasteryKind } from "@/city-editor/generators/monasteryLayout";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { deriveVectorBlocks } from "@/city-editor/generators/vector/generation/landBlocks";
import { raiseVectorMonasteries } from "@/city-editor/generators/vector/generation/monasteries";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { CuriaUse, MonasteryProfile, PrecinctBuilding } from "@/city-editor/types/vector/monastery";
import type { VectorUrbanCompoundEntry } from "@/city-editor/types/vector/urban";
import { type FaithFamily, periodIndex, religiousHousesFor } from "@/data/civilizationTraditions";
import type { VectorCompoundContext, VectorCompoundPlan } from "./pipeline";
import { compoundSupportDistrict, placeSupportHuts } from "./supportHuts";

/** Floor a monk sleeps on in the dormitory and cells (docs/plan/ce-meshless-burg-group-generation.md §5.2.2 (b) 2). */
export const MONASTERY_M2_PER_MONK = 10;
/** The most a monastery's own ranges house: a great abbey's choir monks (plan §5.2.2 (b) 2). */
export const MONASTERY_INNER_MAX = 120;

/** The outer court's buildings, in the order a growing house adds them, with whom each houses (plan §5.2.2 (b) 3). */
export const CURIA_BUILDINGS: readonly { use: CuriaUse; width: number; depth: number; capacity: number }[] = [
  { use: "lay-dormitory", width: 24, depth: 9, capacity: 30 },
  { use: "hospitium", width: 22, depth: 10, capacity: 40 },
  { use: "infirmary", width: 18, depth: 9, capacity: 25 }
];
/** The house's own graveyard in its outer court (plan §5.2.2 (b) 3): no parish churchyard stands beside it. */
const CEMETERY_METERS: [number, number] = [20, 14];
/** Ground kept round the house's buildings for its outer court, tried in turn until the court holds its people. */
const CURIA_MARGINS = [12, 22, 34, 48, 64, 82];
/** Ground an outer-court building takes with its share of the court, and the house's own core (an abbey's 62 × 47.5 m),
 * to start from the least margin that could hold the court (plan §5.2.2 (b) 3). */
const CURIA_BUILDING_GROUND_M2 = 700;
const HOUSE_CORE_METERS: [number, number] = [62, 47.5];
/** Clear ground between the outer court's buildings, and between them and the precinct's wall. */
const CURIA_GAP_METERS = 3;
const WALL_CLEARANCE_METERS = 2.5;
/** The outer court's grid. */
const CURIA_STEP_METERS = 3;

const ISLAMIC: readonly FaithFamily[] = ["sunni", "shia"];
const DHARMIC: readonly FaithFamily[] = ["hindu", "theravada", "mahayana", "vajrayana", "zoroastrian"];
const EAST_ASIAN: readonly FaithFamily[] = ["shintoBuddhist", "sinitic", "neoConfucian"];
const CHRISTIAN: readonly FaithFamily[] = ["latinCatholic", "orthodox", "protestant"];

/**
 * The religious house a monastery settlement is built as (plan §5.2.2 (b), D4): its faith's own abbey or Orthodox
 * monastery where the period had one, else a courtyard of cells on the Orthodox plan with its faith's look — a
 * classical sanctuary before Christian monasticism or for the old gods, a Protestant college, an Islamic khanqah, a
 * Dharmic or East Asian temple monastery, a folk shrine.
 */
export function monasteryHouseFor(
  faith: FaithFamily | undefined,
  period: string | undefined
): { kind: MonasteryKind; profile: MonasteryProfile } {
  const family = faith ?? "latinCatholic",
    houses = religiousHousesFor(family, period);
  if (houses.length)
    return {
      kind: houses.includes("abbey") ? "abbey" : houses[0],
      profile: family === "orthodox" ? "orthodox" : "latin"
    };
  const profile: MonasteryProfile =
    family === "protestant" && periodIndex(period) >= periodIndex("lateAntiquity")
      ? "protestant"
      : CHRISTIAN.includes(family) || family === "classicalPolytheism" || family === "semiticPolytheism"
        ? "classical"
        : ISLAMIC.includes(family)
          ? "islamic"
          : DHARMIC.includes(family)
            ? "dharmic"
            : EAST_ASIAN.includes(family)
              ? "eastAsian"
              : "folk";
  return { kind: "orthodoxMonastery", profile };
}

/** The monks a house's own ranges sleep (plan §5.2.2 (b) 2): their floor at 10 m² a monk, at most 120. */
export function monasteryInnerCapacity(m: Monastery): number {
  const floor = m.buildings
    .filter(b => b.role === "range" && !b.use)
    .reduce((n, b) => n + Math.abs(polygonArea(b.polygon)), 0);
  return Math.min(MONASTERY_INNER_MAX, Math.floor(floor / MONASTERY_M2_PER_MONK));
}

/** The people its outer court's buildings house. */
export const curiaCapacity = (m: Monastery) =>
  m.buildings.reduce((n, b) => n + (CURIA_BUILDINGS.find(c => c.use === b.use)?.capacity ?? 0), 0);

const ringDistance = (p: Point, ring: Point[]) => nearestOnPolyline(p, [...ring, ring[0]]).dist;

/**
 * Lays the outer court (*curia*) in the precinct's spare ground (plan §5.2.2 (b) 3): the house's graveyard, then lay
 * brothers' dormitories, pilgrims' hospices and infirmaries in turn until they house `wanted` people, each as near the
 * gate as the ground allows, squared to the church, clear of the house's buildings, courts and wall. The precinct's
 * wall closes the outer court (D9). Trees standing where a building goes are cleared.
 */
export function layVectorCuria(m: Monastery, wanted: number): Monastery {
  const church = m.buildings.find(b => b.role === "church" && b.ridge),
    [a, b] = church?.ridge ?? [m.precinct[0], m.precinct[1]],
    length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
    u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
    v: Point = [-u[1], u[0]],
    local = (p: Point) => [p[0] * u[0] + p[1] * u[1], p[0] * v[0] + p[1] * v[1]],
    us = m.precinct.map(p => local(p)[0]),
    vs = m.precinct.map(p => local(p)[1]),
    world = (lu: number, lv: number): Point => [u[0] * lu + v[0] * lv, u[1] * lu + v[1] * lv];
  const taken: Point[][] = [
    ...m.buildings.map(x => x.polygon),
    ...m.courts.map(c => c.polygon),
    ...(m.walk ? [m.walk.outer] : []),
    ...m.beds
  ];
  const box = (corners: Point[], by = 0) => {
    const xs = corners.map(p => p[0]),
      ys = corners.map(p => p[1]);
    return [Math.min(...xs) - by, Math.min(...ys) - by, Math.max(...xs) + by, Math.max(...ys) + by];
  };
  const grown = (corners: Point[], by: number) => {
    const ls = corners.map(local),
      lo = [Math.min(...ls.map(p => p[0])) - by, Math.min(...ls.map(p => p[1])) - by],
      hi = [Math.max(...ls.map(p => p[0])) + by, Math.max(...ls.map(p => p[1])) + by];
    return [world(lo[0], lo[1]), world(hi[0], lo[1]), world(hi[0], hi[1]), world(lo[0], hi[1])];
  };
  const fits = (corners: Point[]) => {
    if (!corners.every(p => pointInPolygon(p, m.precinct) && ringDistance(p, m.precinct) >= WALL_CLEARANCE_METERS))
      return false;
    if (m.precinct.some(p => pointInPolygon(p, corners))) return false;
    if (
      corners.some((p, i) =>
        m.precinct.some((q, j) =>
          segmentsIntersect(p, corners[(i + 1) % 4], q, m.precinct[(j + 1) % m.precinct.length])
        )
      )
    )
      return false;
    const room = grown(corners, CURIA_GAP_METERS),
      [x0, y0, x1, y1] = box(room),
      near = taken.filter(t => {
        const [a0, b0, a1, b1] = box(t);
        return a0 < x1 && a1 > x0 && b0 < y1 && b1 > y0;
      });
    return (
      !near.length ||
      !regionsOverlap(
        [{ outer: room, holes: [] }],
        near.map(outer => ({ outer, holes: [] })),
        1e-3
      )
    );
  };
  /** The free spot nearest the gate (at least 10 m from it) for a building `w` by `d`, either way round. */
  const site = (w: number, d: number): Point[] | undefined => {
    const candidates: { corners: Point[]; distance: number }[] = [];
    for (let lu = Math.min(...us); lu <= Math.max(...us); lu += CURIA_STEP_METERS)
      for (let lv = Math.min(...vs); lv <= Math.max(...vs); lv += CURIA_STEP_METERS)
        for (const [x, y] of [
          [w, d],
          [d, w]
        ]) {
          const corners = [world(lu, lv), world(lu + x, lv), world(lu + x, lv + y), world(lu, lv + y)],
            distance = Math.min(...corners.map(p => Math.hypot(p[0] - m.gate[0], p[1] - m.gate[1])));
          if (distance >= 10) candidates.push({ corners, distance });
        }
    candidates.sort((p, q) => p.distance - q.distance);
    return candidates.find(c => fits(c.corners))?.corners;
  };
  const buildings: PrecinctBuilding[] = [...m.buildings],
    courts = [...m.courts];
  const graveyard = site(...CEMETERY_METERS);
  if (graveyard) {
    courts.push({ polygon: graveyard, kind: "cemetery" });
    taken.push(graveyard);
  }
  let housed = 0;
  for (let n = 0; housed < wanted && n < 64; n++) {
    const spec = CURIA_BUILDINGS[n % CURIA_BUILDINGS.length],
      corners = site(spec.width, spec.depth);
    if (!corners) break;
    const long = Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]) >= spec.width - 1e-6,
      mid = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    buildings.push({
      polygon: corners,
      ridge: long
        ? [mid(corners[0], corners[3]), mid(corners[1], corners[2])]
        : [mid(corners[0], corners[1]), mid(corners[3], corners[2])],
      role: "range",
      use: spec.use
    });
    taken.push(corners);
    housed += spec.capacity;
  }
  const built = [
    ...buildings.filter(x => x.use).map(x => x.polygon),
    ...courts.filter(c => c.kind === "cemetery").map(c => c.polygon)
  ];
  return {
    ...m,
    buildings,
    courts,
    trees: m.trees.filter(t => !built.some(p => pointInPolygon(t.at, grown(p, 2))))
  };
}

/**
 * A monastery (plan §5.2.2): its faith's religious house, whatever the size rules found for a town, with an outer court
 * grown until it houses everyone its own ranges do not — its precinct's ground widened in steps — and a few huts
 * before its gate. No street blocks, houses, plaza, parish church or town facilities. People the house and its court
 * could not take stay unplaced (`compound-capacity`).
 */
export function planVectorMonastery(doc: VectorCityDocument, context: VectorCompoundContext): VectorCompoundPlan {
  const { kind, profile } = monasteryHouseFor(doc.site?.descriptor?.civilization?.faith, doc.context.historicalPeriod),
    blocks = deriveVectorBlocks(doc, featureReservations(doc)),
    reasons: string[] = [];
  let best: { document: VectorCityDocument; house: Monastery; inner: number; curia: number } | undefined;
  // The court's buildings the people call for, beyond the 60–80 monks of the house's own ranges.
  const buildings = Math.ceil(Math.max(0, context.coreTargetPopulation - 70) / (95 / 3)),
    [w, d] = HOUSE_CORE_METERS,
    enough = CURIA_MARGINS.findIndex(m => (w + 2 * m) * (d + m) - w * d >= buildings * CURIA_BUILDING_GROUND_M2),
    margins = CURIA_MARGINS.slice(enough < 0 ? CURIA_MARGINS.length - 1 : Math.max(0, enough - 1));
  for (const margin of margins) {
    const raised = raiseVectorMonasteries(doc, blocks, { kinds: [kind], margin }),
      found = Object.values(raised.document.environment?.monasteries ?? {})[0];
    if (!found) continue;
    const inner = monasteryInnerCapacity(found),
      house = { ...layVectorCuria(found, Math.max(0, context.coreTargetPopulation - inner)), profile },
      curia = curiaCapacity(house);
    if (!best || inner + curia > best.inner + best.curia) best = { document: raised.document, house, inner, curia };
    if (inner + curia >= context.coreTargetPopulation) break;
  }
  if (!best) {
    reasons.push("monastery-unplaced");
    return { placementIds: [], pathIds: [], entries: [], districts: [compoundSupportDistrict(doc)], reasons };
  }
  const { house } = best;
  doc.site = best.document.site;
  doc.environment = {
    ...best.document.environment!,
    monasteries: { [house.id]: { ...house, name: house.name || "Monastery" } }
  };
  // The house's own ranges first, then its outer court.
  const innerHoused = Math.min(context.coreTargetPopulation, best.inner),
    curiaHoused = Math.min(context.coreTargetPopulation - innerHoused, best.curia),
    entries: VectorUrbanCompoundEntry[] = [
      { id: house.id, role: "monasteryInner", capacity: best.inner, housed: innerHoused },
      ...(best.curia ? [{ id: house.id, role: "monasteryCuria", capacity: best.curia, housed: curiaHoused }] : [])
    ];
  // The gate and tenant huts before its gate (plan §5.2.2 (b) 1).
  const huts = placeSupportHuts(
    doc,
    context.settings,
    context.supportDwellings,
    house.gate,
    deriveVectorBlocks(doc, featureReservations(doc))
  );
  return { placementIds: huts, pathIds: [], entries, districts: [compoundSupportDistrict(doc)], reasons };
}
