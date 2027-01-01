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
  | "head-temple";

/** Width along the street and depth of each building, and the ground it asks for with it. */
const BUILDINGS: Readonly<Record<Building, { name: string; size: Point; site: Point }>> = {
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
  const { size, site } = BUILDINGS[kind],
    front = site[1] / 2,
    // A temple or shrine stands back in its precinct; any other building on its street.
    set = /temple|shrine/.test(kind) ? (site[1] - size[1]) * 0.65 : 0,
    building = rect(size, front - set);
  return {
    id: `${ASSET_PREFIX}${kind}`,
    revision: "1",
    name: label,
    historicalPhase: "medieval",
    referenceSizeMeters: site,
    dimensionSource: "Hypothesis (docs/plan/ce-meshless-japanese-plot-patterns.md §6.1)",
    provenanceId: "ce-provisional",
    footprint: [{ outer: building, holes: [] }],
    minimumSite: [{ outer: rect(site, front), holes: [] }],
    entrances: [{ id: "main", point: [0, front - set], outward: [0, 1], widthMeters: 1.6, required: true }],
    ...(kind === "shop" ? { residentialDwellings: 1 } : {}),
    renderSvg: `<svg xmlns="http://www.w3.org/2000/svg"><rect x="${-size[0] / 2}" y="${-(front - set)}" width="${size[0]}" height="${size[1]}" fill="#a98f6b" stroke="#5f4a33"/></svg>`
  };
}

/** What a placement of a Japanese facility is, by its model id; undefined for any other building. */
export function japaneseFacilityKind(modelId: string): Building | undefined {
  const kind = modelId.startsWith(ASSET_PREFIX) ? modelId.slice(ASSET_PREFIX.length) : "";
  return Object.hasOwn(BUILDINGS, kind) ? (kind as Building) : undefined;
}

/** The hall on shallower ground that stands where no plots take a temple's or the guardian shrine's deep precinct. */
export function japaneseLesserHall(modelId: string): LandmarkAsset | undefined {
  const kind = japaneseFacilityKind(modelId);
  return kind === "temple" ? asset("town-temple") : kind === "main-shrine" ? asset("town-shrine") : undefined;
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

export function japaneseFacilityRequests(
  population: number,
  /** `road`: a post town, which has a town's trades and its inns however few its people. `shallow`: a town whose rows
   * of plots are too shallow for a temple's precinct behind the street. */
  { port, road = false, shallow = false }: { port: boolean; road?: boolean; shallow?: boolean }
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
    sacredGround: true
  });
  // Ichijodani lined its western foot with temples: they stand towards the edge, one or two in the middle.
  const temples = Math.min(16, Math.max(1, Math.round(population / 900))),
    central = Math.ceil(temples / 5),
    temple = shallow ? "town-temple" : "temple";
  add("hall:temple", central, temple, "commerce", "core");
  add("hall:temple:edge", temples - central, temple, "hazard", "outskirts");
  add("hall:shrine", Math.max(0, Math.round(population / 3000) - 1), "shrine", "hazard", "outskirts");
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
