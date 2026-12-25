import { quadtree } from "d3";
import type { WorldContext } from "@/context/worldContext";
import { corpseTreatmentToFuneralRite } from "@/data/burialCultures";
import { mapSetting } from "@/simulation/mapOptions";
import type { Culture } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import { abbreviate, biased, getColors } from "@/utils";
import { rollCultureKnowledgeValue } from "@/utils/cultureKnowledgeValue";
import { rollCultureModernizationAffinity } from "@/utils/cultureModernizationAffinity";
import { worldTraditionPeriod } from "@/utils/cultureTradition";
import { getCultureBurialProfile, rollCultureBurialProfile } from "../cultureBurialProfile";
import { burialGeography } from "./burialGeography";
import { defineCultureExpansionism, defineCultureType } from "./cultureType";
import { getRandomShield } from "./randomShield";

/** What the cultures of one generation share while they are placed one after the other. */
interface Placement {
  world: WorldContext;
  pack: PackedGraph;
  count: number;
  /** Livable cells, the candidates for a center. */
  populated: ArrayLike<number> & Iterable<number>;
  /** The new culture id of every cell. */
  cultureIds: Uint16Array;
  centers: ReturnType<typeof quadtree<[number, number]>>;
  codes: string[];
  colors: string[];
  emblemShape: string;
}

/** Gives every culture its id: a locked one keeps its cells, a new one gets a center and its traits. */
export function placeCultures(
  {
    world,
    pack,
    count,
    populated,
    cultureIds
  }: Pick<Placement, "world" | "pack" | "count" | "populated" | "cultureIds">,
  cultures: Culture[]
): void {
  const placement: Placement = {
    world,
    pack,
    count,
    populated,
    cultureIds,
    centers: quadtree<[number, number]>(),
    codes: [],
    colors: getColors(count),
    emblemShape: mapSetting("emblemShape", world)
  };

  cultures.forEach((c, i) => {
    if (c.lock) keepLockedCulture(placement, c, i + 1);
    else settleNewCulture(placement, c, i + 1, placement.colors[i]);
  });
}

function keepLockedCulture(
  { pack: { cells }, centers, codes, cultureIds }: Placement,
  c: Culture,
  newId: number
): void {
  codes.push(c.code as string);
  if (c.center !== undefined) centers.add(cells.p[c.center]);

  for (const i of cells.i) {
    if (cells.culture[i] === c.i) cultureIds[i] = newId;
  }

  c.i = newId;
  fillMissingTraits(c);
}

/**
 * Locked cultures kept from a previous generation/save may predate knowledgeValue
 * (docs/plan/great-library.md PR1 generation-coverage checklist), modernizationAffinity
 * (docs/plan/modern-urban-water-treatment-and-governance.md) and the burial traits.
 */
function fillMissingTraits(c: Culture): void {
  if (typeof c.knowledgeValue !== "number" || !Number.isFinite(c.knowledgeValue)) {
    c.knowledgeValue = rollCultureKnowledgeValue(c.type);
  }
  if (typeof c.modernizationAffinity !== "number" || !Number.isFinite(c.modernizationAffinity)) {
    c.modernizationAffinity = rollCultureModernizationAffinity(c.type);
  }
  if (!c.burialProfile) {
    c.burialProfile = getCultureBurialProfile(c);
  }
  if (!c.funeralRite) {
    const profile = getCultureBurialProfile(c);
    if (profile) c.funeralRite = corpseTreatmentToFuneralRite(profile.bodyFate);
  }
}

function settleNewCulture(placement: Placement, c: Culture, newId: number, color: string): void {
  const { world, pack, centers, codes, cultureIds, emblemShape } = placement;
  const { cells } = pack;
  const sortingFn = c.sort ? c.sort : (i: number) => cells.s[i];
  const center = placeCenter(placement, sortingFn);

  centers.add(cells.p[center]);
  c.center = center;
  c.i = newId;
  delete c.odd;
  delete c.sort;
  c.color = color;
  c.type = defineCultureType(world, pack, center);
  c.knowledgeValue = rollCultureKnowledgeValue(c.type);
  c.modernizationAffinity = rollCultureModernizationAffinity(c.type);
  const generatedBurial = rollCultureBurialProfile(
    c.type,
    Math.random,
    c.raceKey ?? pack.races?.[c.race ?? 0]?.key,
    burialGeography(world, pack, center),
    { base: c.base, period: worldTraditionPeriod(world.options) }
  );
  c.burialProfile = generatedBurial;
  c.funeralRite = corpseTreatmentToFuneralRite(generatedBurial.bodyFate);
  c.expansionism = defineCultureExpansionism(c.type);
  c.origins = [0];
  c.code = abbreviate(c.name, codes);
  codes.push(c.code);
  cultureIds[center] = newId;
  if (emblemShape === "random") c.shield = getRandomShield();
}

/** Draws a center among the better half of the cells, away from the centers placed before it. */
function placeCenter(
  { world, pack: { cells }, count, populated, cultureIds, centers }: Placement,
  sortingFn: (i: number) => number
): number {
  let spacing = (world.graphWidth + world.graphHeight) / 2 / count;
  const MAX_ATTEMPTS = 100;

  const sorted = [...populated].sort((a, b) => sortingFn(b) - sortingFn(a));
  const max = Math.floor(sorted.length / 2);

  let cellId = 0;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    cellId = sorted[biased(0, max, 5)];
    spacing *= 0.9;
    if (!cultureIds[cellId] && !centers.find(cells.p[cellId][0], cells.p[cellId][1], spacing)) break;
  }

  return cellId;
}
