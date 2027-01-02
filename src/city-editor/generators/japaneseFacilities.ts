import type { LandmarkAsset, Point } from "@/city-editor/types/document";
import type { BVFacilityRequest } from "./allocateBVFacilities";
import type { FacilityUse } from "./facilityUses";

/**
 * The temples, shrines, meeting halls and trades of a Japanese town or village of the fifteenth and sixteenth centuries
 * (docs/plan/ce-meshless-japanese-plot-patterns.md §6.1), in place of the European guild halls and workshops. The trades
 * are those found or shown at Ichijodani (dyers with their rows of jars, founders, bentwood workers, sword polishers,
 * bead makers, a physician); how many there were of each, and the buildings' sizes, are hypotheses.
 */

const PREFIX = "population-facility:";
/** Of any Japanese facility's asset: no detailed model stands for one. */
const ASSET_PREFIX = "jp-facility:";

type Building =
  | "shop"
  | "forge"
  | "brewery"
  | "tannery"
  | "temple"
  | "village-temple"
  | "shrine"
  | "main-shrine"
  | "town-shrine"
  | "meeting-hall"
  | "inn"
  | "town-temple"
  | "head-temple"
  | "five-storied-temple"
  | "five-storied-town-temple"
  | "three-storied-temple"
  | "three-storied-town-temple";

/** The storeys of a pagoda; the sides of its podium or veranda and of its lowest eaves, metres (the plan of
 * assets-src/japanese-town/pagodas.py). */
export type Storeys = "five" | "three";
const PAGODAS: Readonly<Record<Storeys, { base: number; eaves: number }>> = {
  five: { base: 8.1, eaves: 11.1 },
  three: { base: 6.6, eaves: 9.3 }
};
/** Between a temple's wall and the eaves of its hall and its pagoda, and the hall's eaves beyond its veranda. */
const PRECINCT_EDGE_METERS = 1.5;
const HALL_EAVES_METERS = 1.6;

/** Width along the street and depth of each building, and the ground it asks for with it. */
const BUILDINGS: Readonly<Record<Building, { name: string; size: Point; site: Point; pagoda?: Storeys }>> = {
  shop: { name: "Shop-house", size: [4, 7.6], site: [4.2, 9] },
  forge: { name: "Forge", size: [5.4, 8], site: [5.6, 10] },
  brewery: { name: "Sake brewery", size: [8, 11], site: [8.6, 14] },
  tannery: { name: "Hide yard", size: [6, 9], site: [9, 12] },
  temple: { name: "Temple", size: [11.4, 11.4], site: [26, 34] },
  "village-temple": { name: "Village temple", size: [7.6, 7.6], site: [18, 22] },
  shrine: { name: "Shrine", size: [4.8, 4.8], site: [13, 15] },
  // The guardian shrine of a whole town (docs/plan/ce-meshless-japanese-shrines.md): its worship hall and grove lie in
  // its site. The second stands in a row some 20 m deep, without the hall.
  "main-shrine": { name: "Guardian shrine", size: [7.2, 6.6], site: [24, 34] },
  "town-shrine": { name: "Guardian shrine", size: [7.2, 6.6], site: [26, 19] },
  // In a row some 20 m deep: its precinct lies along the street.
  "town-temple": { name: "Temple", size: [11.4, 9.5], site: [28, 19] },
  inn: { name: "Inn", size: [7.6, 13], site: [8.2, 16] },
  // Placed by a temple town itself (`raiseHeadTemple`), on a block of its own.
  "head-temple": { name: "Head temple", size: [19, 19], site: [40, 34] },
  // A temple with a pagoda beside its hall (docs/plan/ce-meshless-japanese-pagodas.md), in a deep row and in a shallow one.
  "five-storied-temple": {
    name: "Temple with a five-storied pagoda",
    size: [11.4, 9.5],
    site: [29, 34],
    pagoda: "five"
  },
  "five-storied-town-temple": {
    name: "Temple with a five-storied pagoda",
    size: [11.4, 9.5],
    site: [29, 19],
    pagoda: "five"
  },
  "three-storied-temple": {
    name: "Temple with a three-storied pagoda",
    size: [11.4, 9.5],
    site: [27, 34],
    pagoda: "three"
  },
  "three-storied-town-temple": {
    name: "Temple with a three-storied pagoda",
    size: [11.4, 9.5],
    site: [27, 19],
    pagoda: "three"
  },
  "meeting-hall": { name: "Meeting hall", size: [7.6, 11.4], site: [8.4, 14] }
};

/** A settlement of at most this many people is a village: a smith and a brewer serve it. */
const VILLAGE_PEOPLE = 1000;

/** Workshops per 1,000 people of a town. */
const TOWN_TRADES: Readonly<Record<string, { label: string; per1000: number; building: Building; outskirts?: true }>> =
  {
    shopkeeping: { label: "Shop", per1000: 5, building: "shop" },
    dyeing: { label: "Dyer", per1000: 1.6, building: "shop" },
    weaving: { label: "Weaver", per1000: 1.6, building: "shop" },
    bentwood: { label: "Bentwood worker", per1000: 1.2, building: "shop" },
    cooperage: { label: "Cooper", per1000: 0.8, building: "shop" },
    lacquering: { label: "Lacquerer", per1000: 0.6, building: "shop" },
    armourLeather: { label: "Armour and leather worker", per1000: 0.6, building: "shop" },
    swordPolishing: { label: "Sword polisher", per1000: 0.5, building: "shop" },
    beads: { label: "Bead maker", per1000: 0.4, building: "shop" },
    medicine: { label: "Physician", per1000: 0.4, building: "shop" },
    fishmongery: { label: "Fishmonger", per1000: 1, building: "shop" },
    brewing: { label: "Sake brewer", per1000: 1.2, building: "brewery" },
    smithing: { label: "Smith", per1000: 1.6, building: "forge", outskirts: true },
    founding: { label: "Founder", per1000: 0.4, building: "forge", outskirts: true },
    hides: { label: "Hide yard", per1000: 0.3, building: "tannery", outskirts: true }
  };
const PORT_FISHMONGERS = 2;

const rect = ([w, d]: Point, front: number): Point[] => [
  [-w / 2, front - d],
  [w / 2, front - d],
  [w / 2, front],
  [-w / 2, front]
];

function asset(kind: Building, label = BUILDINGS[kind].name): LandmarkAsset {
  const { size, site, pagoda } = BUILDINGS[kind],
    front = site[1] / 2,
    // A temple or shrine stands back in its precinct; any other building on its street.
    set = /temple|shrine/.test(kind) ? (site[1] - size[1]) * 0.65 : 0,
    // The hall to the right as one comes in, its pagoda to the left of it, as at Horyuji.
    hallAt = pagoda ? PRECINCT_EDGE_METERS + HALL_EAVES_METERS + (size[0] - site[0]) / 2 : 0,
    towerAt = pagoda ? site[0] / 2 - PRECINCT_EDGE_METERS - PAGODAS[pagoda].eaves / 2 : 0,
    at = (ring: Point[], x: number) => ring.map(([px, y]): Point => [px + x, y]),
    buildings = [at(rect(size, front - set), hallAt)];
  if (pagoda) {
    const { base } = PAGODAS[pagoda];
    buildings.push(at(rect([base, base], front - set - (size[1] - base) / 2), towerAt));
  }
  return {
    id: `${ASSET_PREFIX}${kind}`,
    revision: "1",
    name: label,
    historicalPhase: "medieval",
    referenceSizeMeters: site,
    dimensionSource: "Hypothesis (docs/plan/ce-meshless-japanese-plot-patterns.md §6.1)",
    provenanceId: "ce-provisional",
    footprint: buildings.map(outer => ({ outer, holes: [] })),
    minimumSite: [{ outer: rect(site, front), holes: [] }],
    entrances: [{ id: "main", point: [hallAt, front - set], outward: [0, 1], widthMeters: 1.6, required: true }],
    ...(kind === "shop" ? { residentialDwellings: 1 } : {}),
    renderSvg: `<svg xmlns="http://www.w3.org/2000/svg">${buildings
      .map(ring => `<path d="M${ring.map(([x, y]) => `${x} ${-y}`).join("L")}Z" fill="#a98f6b" stroke="#5f4a33"/>`)
      .join("")}</svg>`
  };
}

/** What a placement of a Japanese facility is, by its model id; undefined for any other building. */
export function japaneseFacilityKind(modelId: string): Building | undefined {
  const kind = modelId.startsWith(ASSET_PREFIX) ? modelId.slice(ASSET_PREFIX.length) : "";
  return Object.hasOwn(BUILDINGS, kind) ? (kind as Building) : undefined;
}

/** The pagoda that stands beside a temple's hall, the second part of its footprint. */
export const japanesePagoda = (kind: string | undefined): Storeys | undefined =>
  kind && Object.hasOwn(BUILDINGS, kind) ? BUILDINGS[kind as Building].pagoda : undefined;

/** What stands where no plots take a precinct: the same on shallower ground, then the lesser pagoda, then none. */
const LESSER: Partial<Record<Building, Building>> = {
  temple: "town-temple",
  "main-shrine": "town-shrine",
  "five-storied-temple": "five-storied-town-temple",
  "five-storied-town-temple": "three-storied-town-temple",
  "three-storied-temple": "three-storied-town-temple",
  "three-storied-town-temple": "town-temple"
};

export function japaneseLesserHall(modelId: string): LandmarkAsset | undefined {
  const kind = japaneseFacilityKind(modelId),
    lesser = kind && LESSER[kind];
  return lesser && asset(lesser);
}

/** The temple in the middle of a temple town, and the ground it needs. */
export const japaneseHeadTemple = () => ({
  id: `${ASSET_PREFIX}head-temple`,
  size: BUILDINGS["head-temple"].size,
  site: BUILDINGS["head-temple"].site
});

/** A post town of at most this many people has a village's small shrine. */
const SMALL_SHRINE_PEOPLE = 300;
/** Inns of a post town, per 1,000 people (a hypothesis). */
const POST_TOWN_INNS = 8;

/** What a town is to its country: the pagodas follow from it. `seat`: a lord's castle town, or a port. */
export type JapaneseTownStanding = "capital" | "seat" | "town" | "temple-town";
/**
 * The people from which a town has a pagoda, from which that one has five storeys, and from which it has both. Those
 * standing in towns about 1500 were in the capitals (Hokanji; Kofukuji and Gangoji), a great lord's seat (Yamaguchi) and
 * ports (Onomichi, Kusado). None in a temple town: its temple is of the True Pure Land school, which built none. The
 * numbers are hypotheses.
 */
const PAGODA_PEOPLE: Readonly<Record<JapaneseTownStanding, { first: number; five: number; both: number }>> = {
  capital: { first: 1000, five: 2000, both: 5000 },
  seat: { first: 1500, five: 8000, both: 12000 },
  town: { first: 3000, five: 10000, both: 15000 },
  "temple-town": { first: Infinity, five: Infinity, both: Infinity }
};

/** The pagodas of a town of this many people, the greatest first. */
export function japanesePagodas(population: number, standing: JapaneseTownStanding): Storeys[] {
  const { first, five, both } = PAGODA_PEOPLE[standing];
  return population >= both ? ["five", "three"] : population >= five ? ["five"] : population >= first ? ["three"] : [];
}

export function japaneseFacilityRequests(
  population: number,
  /** `road`: a post town, which has a town's trades and its inns however few its people. `shallow`: a town whose rows
   * of plots are too shallow for a temple's precinct behind the street. */
  {
    port,
    road = false,
    shallow = false,
    standing = "town"
  }: { port: boolean; road?: boolean; shallow?: boolean; standing?: JapaneseTownStanding }
): BVFacilityRequest[] {
  const requests: BVFacilityRequest[] = [],
    add = (id: string, count: number, kind: Building, use: FacilityUse, zone: "core" | "outskirts", label?: string) => {
      const building = asset(kind, label);
      for (let i = 0; i < count; i++)
        requests.push({
          id: `${PREFIX}${id}:${i}`,
          asset: building,
          zone,
          use
        });
    };
  if (population <= VILLAGE_PEOPLE && !road) {
    if (population >= 150) add("hall:temple", 1, shallow ? "town-temple" : "village-temple", "commerce", "core");
    if (population >= 80) add("hall:shrine", 1, "shrine", "hazard", "outskirts");
    if (population >= 200) add("workshop:smithing", 1, "forge", "hazard", "outskirts");
    if (population >= 400) add("workshop:brewing", 1, "brewery", "commerce", "core");
    return requests;
  }
  // The guardian shrine chooses its ground first; the shrines of the quarters stand at the edge.
  requests.push({
    id: `${PREFIX}hall:shrine:main`,
    asset: asset(population <= SMALL_SHRINE_PEOPLE ? "shrine" : shallow ? "town-shrine" : "main-shrine"),
    use: "hazard",
    sacredGround: "shrine"
  });
  // Then the temples with a pagoda, which are among the town's temples.
  const pagodas = road ? [] : japanesePagodas(population, standing);
  for (const storeys of pagodas)
    requests.push({
      id: `${PREFIX}hall:temple:${storeys}-storied`,
      asset: asset(`${storeys}-storied-${shallow ? "town-" : ""}temple`),
      use: "hazard",
      sacredGround: "pagoda"
    });
  // Ichijodani lined its western foot with temples: they stand towards the edge, one or two in the middle.
  const temples = Math.min(16, Math.max(1, Math.round(population / 900))) - pagodas.length,
    central = Math.ceil(temples / 5),
    temple = shallow ? "town-temple" : "temple";
  add("hall:temple", central, temple, "commerce", "core");
  // Where its rows are deep enough for a choice, no temple stands facing another.
  if (shallow) add("hall:temple:edge", temples - central, temple, "hazard", "outskirts");
  else
    for (let i = 0; i < temples - central; i++)
      requests.push({
        id: `${PREFIX}hall:temple:edge:${i}`,
        asset: asset(temple),
        use: "hazard",
        sacredGround: "temple"
      });
  // The shrines of the quarters are Inari's, whose worship spread among merchants and warriors; a town has one at least.
  add(
    "hall:inari",
    Math.max(population > VILLAGE_PEOPLE ? 1 : 0, Math.round(population / 3000) - 1),
    "shrine",
    "hazard",
    "outskirts",
    "Inari shrine"
  );
  add("hall:meeting", Math.min(6, Math.floor(population / 1500)), "meeting-hall", "commerce", "core");
  if (road) add("hall:inn", Math.max(1, Math.round((population / 1000) * POST_TOWN_INNS)), "inn", "commerce", "core");
  for (const [trade, { label, per1000, building, outskirts }] of Object.entries(TOWN_TRADES)) {
    const count = Math.round((population / 1000) * per1000 * (port && trade === "fishmongery" ? PORT_FISHMONGERS : 1));
    add(
      `workshop:${trade}`,
      count,
      building,
      outskirts ? "hazard" : building === "shop" ? "craft" : "commerce",
      outskirts ? "outskirts" : "core",
      label
    );
  }
  return requests;
}
