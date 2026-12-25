import type { WorldContext } from "@/context/worldContext";
import { corpseTreatmentToFuneralRite } from "@/data/burialCultures";
import { applyRacePersonNameSpheres } from "@/data/racePersonNameConfig";
import { createDefaultRaces, DEFAULT_RACE_KEY, HUMAN_RACE_ID, raceIdByKey } from "@/data/races";
import { mapSetting } from "@/simulation/mapOptions";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Culture, RaceKey } from "@/types/models";
import { abbreviate, getRandomColor, rand } from "@/utils";
import { worldTraditionPeriod } from "@/utils/cultureTradition";
import { rollCultureBurialProfile } from "../cultureBurialProfile";
import { Names } from "../names-generator";
import { burialGeography } from "./burialGeography";
import { getCultureTemplates } from "./cultureTemplates";
import { getRandomShield } from "./randomShield";

/** Adds one culture by hand: the next one of the set, or a relative of a present one when the set is used up. */
export function addCulture(world: WorldContext, center: number): void {
  const { pack } = world;
  const defaultCultures = applyRacePersonNameSpheres(
    getCultureTemplates(world, 0),
    generationRequestStore.getState().racePersonNameSpheres
  );
  let culture: number, base: number, name: string;

  let raceKey: RaceKey | undefined;
  let race: number | undefined;
  let personNameBase: number | undefined;
  if (pack.cultures.length < defaultCultures.length) {
    // add one of the default cultures
    culture = pack.cultures.length;
    base = defaultCultures[culture].base;
    name = defaultCultures[culture].name;
    raceKey = (defaultCultures[culture] as Culture).raceKey;
    personNameBase = defaultCultures[culture].personNameBase;
  } else {
    // add random culture based on one of the current ones
    culture = rand(pack.cultures.length - 1);
    name = Names.getCulture(culture, 5, 8, "");
    base = pack.cultures[culture].base;
    race = pack.cultures[culture].race ?? HUMAN_RACE_ID;
    personNameBase = pack.cultures[culture].personNameBase;
  }

  if (!pack.races?.length) pack.races = createDefaultRaces();
  const resolvedRace = race ?? raceIdByKey(pack.races, raceKey ?? DEFAULT_RACE_KEY);

  const code = abbreviate(name, pack.cultures.map(c => c.code) as string[]);
  const i = pack.cultures.length;
  const color = getRandomColor();

  // define emblem shape
  const emblemShape = mapSetting("emblemShape", world);

  const burialProfile = rollCultureBurialProfile(
    "Generic",
    Math.random,
    pack.races?.[resolvedRace]?.key,
    burialGeography(world, pack, center),
    { base, period: worldTraditionPeriod(world.options) }
  );
  pack.cultures.push({
    name,
    color,
    base,
    ...(personNameBase !== undefined ? { personNameBase } : {}),
    center,
    i,
    expansionism: 1,
    type: "Generic",
    cells: 0,
    area: 0,
    rural: 0,
    urban: 0,
    origins: [pack.cells.culture[center]],
    code,
    shield: emblemShape === "random" ? getRandomShield() : "",
    race: resolvedRace,
    burialProfile,
    funeralRite: corpseTreatmentToFuneralRite(burialProfile.bodyFate)
  });
}
