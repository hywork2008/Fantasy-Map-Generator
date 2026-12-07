import Alea from "alea";
import { isFantasySupernaturalEnabled } from "@/extensions/characters/arcane";
import {
  applyCharacterBackstory,
  seedCharacterRelations,
  seedRelationsWithPeers
} from "@/extensions/characters/backstoryProfile";
import { getWarPreference } from "@/extensions/characters/characterMotivation";
import {
  applyCharacterCorruption,
  evaluateDynasticMarriage,
  resolveCorruptionEvents,
  tryCourtBribe
} from "@/extensions/characters/characterSimulationHooks";
import {
  getSelectedAbilityPresetId,
  isOnDemandRosterEnabled,
  nextCharacterId
} from "@/extensions/characters/charactersContext";
import { type Character, type CharacterSkills, isCk3Character } from "@/extensions/characters/characterTypes";
import {
  finalizeCharacterSociety,
  finalizeCharacterSocietyForPeer
} from "@/extensions/characters/finalizeCharacterSociety";
import { resolveChildRaceId } from "@/extensions/characters/hybridChild";
import { chooseIdleHawkMischief } from "@/extensions/characters/idleHawkMischief";
import { isLichState } from "@/extensions/characters/lichPolicy";
import { seedMilitaryWarRecordForPeer, seedMilitaryWarRecords } from "@/extensions/characters/militaryWarRecord";
import {
  combineStateWarlike,
  type OfficeExitCause,
  officeResignationReason,
  personalOfficeExitCause,
  shouldResignFromMartialEnnui
} from "@/extensions/characters/officeResignation";
import { createPerson, enforcePerfectAppearanceCap } from "@/extensions/characters/personFactory";
import {
  careerStartAge,
  directChildAgeGap,
  enforceUndeadAgeLimits,
  isRaceMinor,
  rollElectedAdultAge,
  rollHereditaryHeirAge,
  rollOfficerAge,
  rollRulerAge
} from "@/extensions/characters/raceAge";
import {
  densityForState,
  ensureStateRacialComposition,
  resolvePersonCultureAndRace,
  selectCentralOffices
} from "@/extensions/characters/raceRoster";
import { filterOfficesForEnemyRace, isEnemyDedicatedRaceKey } from "@/extensions/characters/raceSkillBias";
import { isReligiousStateForm } from "@/extensions/characters/religiousForms";
import { buildWorldRoster } from "@/extensions/characters/roster/build";
import { EXPERTISE_TASKS, evaluateExpertise, specializationScore } from "@/extensions/characters/specializations";
import { titleEnd } from "@/extensions/characters/titleEndReasons";
import { calculateCharacterTraits } from "@/extensions/characters/utils/personalityUtils";
import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import { setStateCash } from "@/extensions/economy/generators/accounts";
import { ensureFortificationSkill, FortificationMastery } from "@/extensions/economy/generators/fortificationMastery";
import type { Province, State } from "@/extensions/hostTypes";
import { P, rand, TIME } from "@/extensions/hostUtils";
import { CENTRAL_OFFICES, resolveProvinceLordTitle, resolveRulerTitle } from "@/extensions/nobility/data/titleTable";
import {
  getCharacterGenerationBias,
  getCurrentYear,
  getLastDemonReplenishmentYear,
  getRulerId,
  getWorldContext,
  setLastDemonReplenishmentYear,
  setRulerId
} from "@/extensions/nobility/nobilityContext";
import { replenishDemonInfiltration, seedDemonInfiltration } from "./demonInfiltration";
import { tryMilitaryCoup, tryProvokeWar } from "./marshalMischief";

/** True when the state's culture race is enemy-dedicated (goblin warbands, etc.). */
function stateIsEnemyDedicated(state: Pick<State, "culture">): boolean {
  const { pack } = getWorldContext();
  const culture = pack.cultures?.[state.culture];
  const race = culture?.race !== undefined ? pack.races?.[culture.race] : undefined;
  return isEnemyDedicatedRaceKey(race?.key);
}

function buildStateNameMap(states: { i: number; name?: string }[]): Record<number, string> {
  const map: Record<number, string> = {};
  for (const s of states) {
    if (s.i) map[s.i] = s.name ?? `State ${s.i}`;
  }
  return map;
}

function societyContext() {
  const { pack } = getWorldContext();
  return {
    stateNames: buildStateNameMap((pack.states ?? []).filter(s => s.i && !s.removed)),
    currentYear: getCurrentYear()
  };
}

export type {
  Character,
  CharacterFamily,
  CharacterPersonality,
  CharacterSkills,
  Gender,
  TitleHolding
} from "@/extensions/characters/characterTypes";

function clearStateRulerIds(): void {
  const { pack } = getWorldContext();
  for (const state of pack.states ?? []) setRulerId(state, undefined);
}

function preserveNonPoliticalCharacters(characters: Character[] = []): Character[] {
  return characters.filter(character => {
    // Regeneration rebuilds the covert roster to match the current state count.
    if (character.demonInfiltration) return false;
    if (!character.roles?.length) return false;

    character.titles = [];
    character.affinities = {};
    character.marriages = [];
    return true;
  });
}

/** True for state forms whose central offices should skew towards a devout/zealous personality roll. */
function isReligiousForm(
  stateData: { form?: string; formName?: string },
  primarySkill?: keyof CharacterSkills
): boolean {
  return isReligiousStateForm(stateData) || primarySkill === "learning";
}

function generate(options: { randomSeed?: string | number } = {}): void {
  if (isOnDemandRosterEnabled()) {
    buildWorldRoster();
    return;
  }
  TIME && console.time("generateCharacters");
  const worldContext = getWorldContext();
  Math.random = Alea(options.randomSeed ?? worldContext.seed);

  const { pack } = worldContext;
  if (getSelectedAbilityPresetId() !== "ck3e") {
    clearStateRulerIds();
    pack.dynasties = [];
    pack.characters = (pack.characters ?? []).filter(character => !isCk3Character(character));
    TIME && console.timeEnd("generateCharacters");
    return;
  }
  clearStateRulerIds();
  const characters: Character[] = [...preserveNonPoliticalCharacters(pack.characters)];
  pack.dynasties = [];

  const currentYear = getCurrentYear();
  const states = pack.states.filter(s => s.i && !s.removed);
  const generationBias = getCharacterGenerationBias();

  for (const state of states) {
    const culture = pack.cultures?.[state.culture];
    ensureStateRacialComposition(state, culture, pack.races);
    const density = densityForState(state, pack);

    const rulerIds = resolvePersonCultureAndRace(state, pack);
    const ruler = createPerson(nextCharacterId(characters), rulerIds.cultureId, {
      homeStateId: state.i,
      formName: state.formName,
      marriageExpectation: "dynastic",
      isReligiousRole: isReligiousForm(state),
      roleClass: "ruler",
      raceOverride: rulerIds.raceId,
      generationBias,
      existingCharacters: characters
    });
    enforcePerfectAppearanceCap(ruler, characters);
    ruler.location = state.capital;
    ruler.titles.push({
      title: resolveRulerTitle(state, ruler.gender),
      landed: true,
      entityType: "state",
      entityId: state.i,
      startYear: currentYear - rand(0, Math.max(0, ruler.age - careerStartAge(rulerIds.raceId)))
    });
    applyCharacterBackstory(ruler, {
      roleClass: "ruler",
      isReligiousRole: isReligiousForm(state),
      formName: state.formName,
      capitalBurgId: state.capital,
      homeBurgId: state.capital,
      birthBurgId: state.capital
    });
    characters.push(ruler);
    setRulerId(state, ruler.i);

    // Lich realms: Only the immortal Lich ruler holds actual awareness and will.
    // Officials, ministers and commanders are mindless skeletons and zombies acting out
    // routine habits; skip individual character creation (Plan A).
    if (isLichState(pack.races, pack.cultures, state)) {
      continue;
    }

    // Long-lived mono polities field thinner courts (scarce elders / heirs).
    // Goblin (enemy-dedicated) courts: martial offices only — no peaceful desks.
    let offices = selectCentralOffices(CENTRAL_OFFICES, density);
    if (stateIsEnemyDedicated(state)) {
      offices = filterOfficesForEnemyRace(offices);
    }
    for (const office of offices) {
      const religious = isReligiousForm(state, office.primarySkill);
      // Marshal / Minister of War are court-side martial careers → commander skill medians.
      const officerRoleClass = religious
        ? "religious"
        : office.primarySkill === "martial"
          ? "commander"
          : "central_officer";
      const ids = resolvePersonCultureAndRace(state, pack, { roleClass: officerRoleClass });
      const officer = createPerson(nextCharacterId(characters), ids.cultureId, {
        homeStateId: state.i,
        formName: state.formName,
        marriageExpectation: "elite",
        primarySkill: office.primarySkill,
        isReligiousRole: religious,
        roleClass: officerRoleClass,
        raceOverride: ids.raceId,
        generationBias,
        existingCharacters: characters
      });
      enforcePerfectAppearanceCap(officer, characters);
      officer.location = state.capital;
      officer.titles.push({
        title: office.title,
        landed: false,
        entityType: "state",
        entityId: state.i,
        startYear: currentYear - rand(0, Math.max(0, officer.age - careerStartAge(ids.raceId)))
      });
      applyCharacterBackstory(officer, {
        roleClass: officerRoleClass,
        isReligiousRole: religious,
        formName: state.formName,
        capitalBurgId: state.capital
      });
      characters.push(officer);
    }
  }

  seedMilitaryWarRecords(characters, states, currentYear);
  // Preserve a selected Human's established public record, but do not manufacture
  // a long career for a newly created Demon cover from old state campaigns.
  if (isFantasySupernaturalEnabled()) seedDemonInfiltration({ characters, states, pack, currentYear });
  // Start the century clock from the generated roster, rather than adding an
  // extra cohort merely because a new map happens to begin on a round year.
  setLastDemonReplenishmentYear(currentYear);
  calculateAffinities(characters);
  seedCharacterRelations(characters);

  // Phase E: houses, bond labels, flavor hooks
  const { dynasties } = finalizeCharacterSociety(characters, {
    stateNames: buildStateNameMap(states),
    currentYear
  });
  pack.dynasties = dynasties;

  enforceUndeadAgeLimits(characters, pack);
  pack.characters = characters;
  if (isEconomyContextReady()) FortificationMastery.generate();
  TIME && console.timeEnd("generateCharacters");
}

function calculateAffinities(characters: Character[]): void {
  const { pack } = getWorldContext();
  const states = pack.states.filter(s => s.i && !s.removed);

  for (const state of states) {
    const rulerId = getRulerId(state);
    if (rulerId === undefined) continue;
    const ruler = characters.find(c => c.i === rulerId);
    if (!ruler) continue;

    const diplomacy = state.diplomacy || [];

    for (const other of states) {
      if (state.i === other.i) continue;

      let affinity = 0;

      // Base affinity on history (core diplomacy)
      const rel = diplomacy[other.i];
      if (rel === "Enemy") affinity -= 50;
      else if (rel === "Rival") affinity -= 30;
      else if (rel === "Suspicion") affinity -= 15;
      else if (rel === "Ally") affinity += 30;
      else if (rel === "Suzerain" || rel === "Vassal") affinity += 15;

      // Additional hatred based on the number of past wars (blood feud)
      let warCount = 0;
      if (state.campaigns) {
        warCount = state.campaigns.filter(
          c => (c.attacker === state.i && c.defender === other.i) || (c.attacker === other.i && c.defender === state.i)
        ).length;
      }
      if (warCount > 0) {
        affinity -= 20 * warCount; // The more wars they fought, the deeper the hatred
      }

      // Culture modifier (proxy for religion/cultural similarity)
      if (state.culture === other.culture && state.culture !== 0) {
        affinity += 10;
      } else if (state.culture !== other.culture) {
        affinity -= 10;
      }

      // Form/Marriage modifier
      // Assuming "Monarchy" is a standard form.
      const isMonarchy = (s: { form?: string }) => s.form === "Monarchy";
      if (isMonarchy(state) && isMonarchy(other)) {
        // Dynastic ties: commitment/favor-gated chance (max 2 per family to prevent excessive ties)
        if (affinity >= -10 && ruler.marriages.length < 2) {
          let otherRuler: Character | undefined;
          const otherRulerId = getRulerId(other);
          if (otherRulerId !== undefined) {
            otherRuler = characters.find(c => c.i === otherRulerId);
          }

          if (!otherRuler || otherRuler.marriages.length < 2) {
            const evalA = evaluateDynasticMarriage(ruler, otherRuler);
            const evalB = otherRuler
              ? evaluateDynasticMarriage(otherRuler, ruler)
              : { accept: true, weight: 0.5, reason: "no_partner" };
            // Base 5% scaled by both sides' willingness weights
            const marriageChance = 0.05 * evalA.weight * evalB.weight;
            if (evalA.accept && evalB.accept && P(marriageChance)) {
              affinity += 80;
              if (!ruler.marriages.includes(other.i)) ruler.marriages.push(other.i);

              if (otherRuler && !otherRuler.marriages.includes(state.i)) {
                otherRuler.marriages.push(state.i);
              }
            }
          }
        }
      } else if (state.form !== other.form) {
        // Different forms might have slight negative affinity
        affinity -= 5;
      }

      // Clamp between -100 and 100
      ruler.affinities[other.i] = Math.max(-100, Math.min(100, affinity));
    }
  }
}

/**
 * Creates a standalone field/fleet officer for `state` and appends them to pack.characters.
 * Unlike the fixed central offices, officers are not part of every state's roster —
 * callers (see officerAssignment.ts) decide sparsely and randomly which regiments get one.
 */
function createOfficer(
  state: Pick<State, "i" | "culture" | "form" | "formName" | "capital" | "racialComposition">,
  title: "Commander" | "Admiral"
): Character {
  const { pack } = getWorldContext();
  const nextId = nextCharacterId(pack.characters);
  const ids = resolvePersonCultureAndRace(state, pack, { roleClass: "commander" });
  const officer = createPerson(nextId, ids.cultureId, {
    homeStateId: state.i,
    formName: state.formName,
    marriageExpectation: "elite",
    primarySkill: "martial",
    isReligiousRole: isReligiousForm(state, "martial"),
    ageOverride: rollOfficerAge(ids.raceId),
    roleClass: "commander",
    raceOverride: ids.raceId,
    generationBias: getCharacterGenerationBias()
  });
  enforcePerfectAppearanceCap(officer, pack.characters);
  officer.location = state.capital;
  officer.titles.push({
    title,
    landed: false,
    entityType: "state",
    entityId: state.i,
    startYear: getCurrentYear() - rand(0, Math.max(0, officer.age - careerStartAge(ids.raceId)))
  });
  applyCharacterBackstory(officer, {
    roleClass: "commander",
    isReligiousRole: isReligiousForm(state, "martial"),
    formName: state.formName,
    capitalBurgId: state.capital
  });
  pack.characters.push(officer);
  if (isEconomyContextReady()) ensureFortificationSkill(officer);
  seedMilitaryWarRecordForPeer(officer, pack.states, getCurrentYear());
  seedRelationsWithPeers(officer, pack.characters);
  finalizeCharacterSocietyForPeer(officer, pack.characters, societyContext());
  return officer;
}

/**
 * Creates a landed lord for a frontier province and appends them to pack.characters.
 * Only provinces flagged as a frontier by getProvinceThreats() get one — see
 * provinceLordGenerator.ts — so interior provinces don't add to the character roster.
 */
function createProvinceLord(
  state: Pick<State, "i" | "culture" | "form" | "formName" | "capital" | "racialComposition">,
  province: Pick<Province, "i" | "formName" | "burg">
): Character {
  const { pack } = getWorldContext();
  const nextId = nextCharacterId(pack.characters);
  const ids = resolvePersonCultureAndRace(state, pack);
  const lord = createPerson(nextId, ids.cultureId, {
    homeStateId: state.i,
    formName: state.formName,
    marriageExpectation: "dynastic",
    primarySkill: "martial",
    isReligiousRole: isReligiousForm(state, "martial"),
    ageOverride: rollRulerAge(ids.raceId),
    roleClass: "province_lord",
    raceOverride: ids.raceId,
    generationBias: getCharacterGenerationBias()
  });
  enforcePerfectAppearanceCap(lord, pack.characters);
  lord.location = province.burg;
  lord.titles.push({
    title: resolveProvinceLordTitle(province, lord.gender),
    landed: true,
    entityType: "province",
    entityId: province.i,
    startYear: getCurrentYear() - rand(0, Math.max(0, lord.age - careerStartAge(ids.raceId)))
  });
  applyCharacterBackstory(lord, {
    roleClass: "province_lord",
    isReligiousRole: isReligiousForm(state, "martial"),
    formName: state.formName,
    capitalBurgId: state.capital,
    homeBurgId: province.burg,
    birthBurgId: province.burg
  });
  pack.characters.push(lord);
  seedMilitaryWarRecordForPeer(lord, pack.states, getCurrentYear());
  seedRelationsWithPeers(lord, pack.characters);
  finalizeCharacterSocietyForPeer(lord, pack.characters, societyContext());
  return lord;
}

/**
 * Named seat from the holding ledger. Landed seats rank as province lords.
 * A sheriff is an unlanded officer and does not take a province title.
 */
function createHoldingNoble(
  state: Pick<State, "i" | "culture" | "form" | "formName" | "capital" | "racialComposition">,
  spec: {
    titles: { male: string; female: string };
    landed: boolean;
    holdingId: number;
    seatName: string;
    locationBurgId: number;
    roleClass: "province_lord" | "central_officer";
    primarySkill: "martial" | "stewardship";
    age: "ruler" | "officer";
  }
): Character {
  const { pack } = getWorldContext();
  const nextId = nextCharacterId(pack.characters);
  const ids = resolvePersonCultureAndRace(state, pack, { roleClass: spec.roleClass });
  const location = spec.locationBurgId > 0 ? spec.locationBurgId : (state.capital ?? 0);
  const noble = createPerson(nextId, ids.cultureId, {
    homeStateId: state.i,
    formName: state.formName,
    marriageExpectation: spec.landed ? "dynastic" : "elite",
    primarySkill: spec.primarySkill,
    isReligiousRole: isReligiousForm(state, spec.primarySkill),
    ageOverride: spec.age === "ruler" ? rollRulerAge(ids.raceId) : rollOfficerAge(ids.raceId),
    roleClass: spec.roleClass,
    raceOverride: ids.raceId,
    generationBias: getCharacterGenerationBias()
  });
  enforcePerfectAppearanceCap(noble, pack.characters);
  noble.location = location;
  noble.titles.push({
    title: spec.titles[noble.gender],
    landed: spec.landed,
    entityType: "holding",
    entityId: spec.holdingId,
    seatName: spec.seatName,
    startYear: getCurrentYear() - rand(0, Math.max(0, noble.age - careerStartAge(ids.raceId)))
  });
  applyCharacterBackstory(noble, {
    roleClass: spec.roleClass,
    isReligiousRole: isReligiousForm(state, spec.primarySkill),
    formName: state.formName,
    capitalBurgId: state.capital,
    homeBurgId: location,
    birthBurgId: location
  });
  pack.characters.push(noble);
  seedMilitaryWarRecordForPeer(noble, pack.states, getCurrentYear());
  seedRelationsWithPeers(noble, pack.characters);
  finalizeCharacterSocietyForPeer(noble, pack.characters, societyContext());
  return noble;
}

function clear(): void {
  const { pack } = getWorldContext();
  pack.characters = preserveNonPoliticalCharacters(pack.characters);
  clearStateRulerIds();
}

/**
 * Political pass B: title resignation/deposition checks, retired-character local effects, and
 * succession/office reassignment. Must run immediately after Characters.advanceAge() (Pass A —
 * generic aging/mortality, no title-table knowledge) within the same tick, because
 * processRetiredCharacterEffects() below needs to see each character's *final* titles state for
 * this tick (death already applied by Pass A, resignation applied earlier in this same pass) —
 * see docs/plan/char-economy.md for the two-pass split rationale.
 */
function processResignationsAndSuccessions(deltaYears: number): void {
  if (isOnDemandRosterEnabled()) return;
  const { pack } = getWorldContext();
  if (!pack.characters?.length) return;

  for (const character of pack.characters) {
    if (character.dead) continue;

    // Resignation Check
    if (character.titles.length > 0) {
      for (let i = character.titles.length - 1; i >= 0; i--) {
        const title = character.titles[i];
        if (title.entityType === "state") {
          const state = pack.states[title.entityId];
          if (!state || state.removed) {
            title.endYear = getCurrentYear();
            Object.assign(title, titleEnd("stateDestroyed"));
            character.pastTitles.push(title);
            character.titles.splice(i, 1);
            continue;
          }
          const isRuler = getRulerId(state) === character.i;

          // Rulers do not easily resign, only appointed officers.
          if (!isRuler) {
            if (title.title === "Regent") {
              const ruler = pack.characters.find(c => c.i === getRulerId(state));
              if (ruler && ruler.age >= 16) {
                // Ruler has come of age, Regent must step down
                title.endYear = getCurrentYear();
                Object.assign(title, titleEnd("rulerCameOfAge"));
                character.pastTitles.push(title);
                character.titles.splice(i, 1);
                continue;
              }
            }

            const threat = evaluateStateThreat(state.i);

            // Purged / Deposed by rivals
            if (threat > 5 && character.skills.intrigue < 40 && character.personality.honor > 60) {
              if (P(0.015 * deltaYears)) {
                title.endYear = getCurrentYear();
                Object.assign(title, titleEnd("deposedByRivals"));
                character.pastTitles.push(title);
                character.titles.splice(i, 1);
                continue;
              }
            }

            const officeDef =
              CENTRAL_OFFICES.find(o => o.title === title.title) ||
              (title.title === "Regent"
                ? { title: "Regent", primarySkill: "stewardship" as keyof CharacterSkills }
                : undefined);
            const skillValue = officeDef ? character.skills[officeDef.primarySkill!] : 50;
            const ruler = pack.characters.find(c => c.i === getRulerId(state));
            const resignationCtx = {
              races: pack.races,
              stateId: state.i,
              characters: pack.characters,
              title: title.title,
              primarySkill: officeDef?.primarySkill,
              stateWarlike: combineStateWarlike(getWarPreference(ruler), threat),
              policyWarPreference: getWarPreference(ruler)
            };

            const closeOffice = (cause: OfficeExitCause): void => {
              const reason = officeResignationReason(character, { ...resignationCtx, cause });
              const reasonKey = `resigned.${cause}` as const;
              title.endYear = getCurrentYear();
              title.reason = reason;
              title.reasonKey = reasonKey;
              character.pastTitles.push(title);
              if (character.backstory) {
                character.backstory.lifeEvents ??= [];
                character.backstory.lifeEvents.push({
                  kind: "office_exit",
                  year: title.endYear,
                  title: title.title,
                  reason,
                  reasonKey,
                  entityType: title.entityType,
                  entityId: title.entityId
                });
              }
              character.titles.splice(i, 1);
              // Leaving office does not complete a travel/family goal or teleport the person.
            };

            const personalCause = personalOfficeExitCause(character, resignationCtx);
            if (personalCause && P(0.1 * deltaYears)) {
              closeOffice(personalCause);
              continue;
            }

            // Stress: high threat + low office skill + low boldness
            const stress = threat * 10 + (100 - skillValue) * 0.5 + (100 - character.personality.boldness) * 0.5;
            if (stress > 150 && P(0.1 * deltaYears)) {
              closeOffice("stress");
              continue;
            }

            // Hawk marshal in a peaceful court: loyal ones leave; disloyal ambitious ones plot
            if (shouldResignFromMartialEnnui(character, resignationCtx) && P(0.1 * deltaYears)) {
              const plot = chooseIdleHawkMischief(character, ruler, state.i);
              if (plot === "coup" && tryMilitaryCoup({ marshal: character, ruler, state, marshalTitle: title })) {
                continue;
              }
              if (plot === "provoke-war") {
                if (tryProvokeWar({ state, states: pack.states, marshal: character })) continue;
                if (
                  character.personality.boldness >= 65 &&
                  tryMilitaryCoup({ marshal: character, ruler, state, marshalTitle: title })
                )
                  continue;
              }
              closeOffice("boredom");
            }
          }
        }
      }
    }

    // Retired Characters Local Development Bonus
    processRetiredCharacterEffects(character, deltaYears);
  }

  processSuccessions();
}

function processRetiredCharacterEffects(character: Character, deltaYears: number): void {
  if (character.dead || character.titles.length > 0 || character.location === undefined) return;

  const { pack } = getWorldContext();
  const burg = pack.burgs[character.location];
  if (!burg || burg.removed) return;

  const skills = {
    ...character.skills,
    stewardship: evaluateExpertise(character, EXPERTISE_TASKS.tax).score,
    engineering: evaluateExpertise(character, EXPERTISE_TASKS.construction).score,
    artistry: specializationScore(character, "artistry.spatialDesign"),
    learning: specializationScore(character, "learning.theology", "knowledge")
  };
  const p = character.personality;

  // Population Growth (Benevolent elder)
  const { good, bad } = calculateCharacterTraits(p);

  if (good > bad && skills.stewardship > 60) {
    const boost = (skills.stewardship / 100) * deltaYears * 0.1; // 100 people per year at 100 stewardship
    if (burg.demographics) {
      burg.demographics.capacity += boost;
      burg.demographics.children += boost * 0.25;
      burg.demographics.maleAdults += boost * 0.25;
      burg.demographics.femaleAdults += boost * 0.25;
      burg.demographics.elders += boost * 0.25;
    }
    burg.population = (burg.population || 0) + boost;
  }

  // Fortifications — retired military engineers raise both the flag and the stored design quality.
  if (skills.engineering > 70 && P(0.01 * deltaYears)) {
    burg.walls = (burg.walls || 0) + 1;
    burg.fortificationQuality = Math.max(burg.fortificationQuality ?? 0, Math.min(100, skills.engineering));
  }
  // Plaza
  if ((skills.artistry > 70 || skills.diplomacy > 70) && P(0.01 * deltaYears)) {
    burg.plaza = (burg.plaza || 0) + 1;
  }
  // Temple
  if ((skills.learning > 70 || p.piety > 70) && P(0.01 * deltaYears)) {
    burg.temple = (burg.temple || 0) + 1;
  }
}

function evaluateStateThreat(stateId: number): number {
  const { pack } = getWorldContext();
  const state = pack.states[stateId];
  if (!state?.diplomacy) return 0;

  let threat = 0;
  state.diplomacy.forEach(rel => {
    if (rel === "Enemy") threat += 5;
    if (rel === "Rival") threat += 2;
  });
  return threat;
}

function evaluateOfficeAttractiveness(
  character: Character,
  office: (typeof CENTRAL_OFFICES)[0] | undefined,
  threat: number
): number {
  if (!office) return 0;
  const officeDomain = {
    diplomacy: "diplomacy.negotiation",
    martial: "martial.operations",
    stewardship: "stewardship.administration",
    intrigue: "intrigue.networks",
    learning: "learning.theology",
    prowess: "prowess.defense",
    artistry: "artistry.spatialDesign",
    engineering: "engineering.civil",
    geography: "geography.geopolitics"
  };
  const skillVal = office.primarySkill ? specializationScore(character, officeDomain[office.primarySkill]) : 50;
  let score = skillVal;

  // War-mongers want martial positions during high threat
  if (office.primarySkill === "martial") {
    score += threat * (character.personality.boldness / 50) * (character.personality.vengefulness / 50);
  }
  // Greedy characters prefer stewardship
  if (office.primarySkill === "stewardship") {
    score += character.personality.greed * 0.5;
  }
  // Manipulators prefer intrigue
  if (office.primarySkill === "intrigue") {
    score += character.personality.guile * 0.5;
  }

  return score;
}

function processSuccessions(): void {
  const { pack } = getWorldContext();
  const states = pack.states.filter(s => s.i && !s.removed);
  const generationBias = getCharacterGenerationBias();

  for (const state of states) {
    const livingStateChars = pack.characters.filter(
      c => !c.dead && c.titles.some(t => t.entityType === "state" && t.entityId === state.i)
    );

    let rulerVacant = false;
    let currentRuler = pack.characters.find(c => c.i === getRulerId(state));
    if (!currentRuler || currentRuler.dead || !currentRuler.titles.some(t => t.landed)) {
      rulerVacant = true;
    }

    // Generate replacement for ruler immediately so we can check if they are underage
    if (rulerVacant) {
      let heirAge: number | undefined;
      const isHereditary = state.form === "Monarchy" || state.form === "Dictatorship";
      const heirIds = resolvePersonCultureAndRace(state, pack);

      if (currentRuler) {
        if (isHereditary) {
          heirAge = rollHereditaryHeirAge(heirIds.raceId, currentRuler.age);
        } else {
          // Republics, Theocracies, etc. elect/appoint established adults
          heirAge = rollElectedAdultAge(heirIds.raceId);
        }
      }

      const heir = createPerson(nextCharacterId(pack.characters), heirIds.cultureId, {
        homeStateId: state.i,
        formName: state.formName,
        marriageExpectation: "dynastic",
        isReligiousRole: isReligiousForm(state),
        ageOverride: heirAge,
        roleClass: "ruler",
        raceOverride: heirIds.raceId,
        generationBias
      });
      enforcePerfectAppearanceCap(heir, pack.characters);

      // Setup Heir relationships if possible
      if (currentRuler && isHereditary) {
        // If ruler has a spouse of another race (e.g. human x vampire), resolve hybrid child race (dhampir)
        const spouseId = currentRuler.family.spouseIds?.[0];
        const spouse = spouseId !== undefined ? pack.characters.find(c => c.i === spouseId) : undefined;
        if (spouse) {
          const resolvedRace = resolveChildRaceId(currentRuler.race, spouse.race, pack.races);
          if (resolvedRace !== undefined && resolvedRace !== heir.race) {
            heir.race = resolvedRace;
          }
        }

        // If the heir is young enough, assume they are a direct child
        const childGap = directChildAgeGap(heir.race);
        if (heir.age < currentRuler.age - childGap) {
          heir.family.fatherId = currentRuler.gender === "male" ? currentRuler.i : undefined;
          heir.family.motherId = currentRuler.gender === "female" ? currentRuler.i : undefined;

          if (!currentRuler.family.childIds) currentRuler.family.childIds = [];
          currentRuler.family.childIds.push(heir.i);
        }
      }

      heir.location = state.capital;
      let rulerTitleName = resolveRulerTitle(state, heir.gender);
      if (isRaceMinor(heir.age, heirIds.raceId)) {
        rulerTitleName += " (Under Regency)";
      }

      heir.titles.push({
        title: rulerTitleName,
        landed: true,
        entityType: "state",
        entityId: state.i,
        startYear: getCurrentYear()
      });
      applyCharacterBackstory(heir, {
        roleClass: "ruler",
        isReligiousRole: isReligiousForm(state),
        formName: state.formName,
        capitalBurgId: state.capital,
        homeBurgId: state.capital,
        birthBurgId: state.capital
      });
      pack.characters.push(heir);
      seedRelationsWithPeers(heir, pack.characters);
      finalizeCharacterSocietyForPeer(heir, pack.characters, societyContext());
      setRulerId(state, heir.i);
      currentRuler = heir;
      // The heir is now part of the living state characters if we do further processing
      livingStateChars.push(heir);
    }

    let vacantOffices = CENTRAL_OFFICES.filter(
      office => !livingStateChars.some(c => c.titles.some(t => t.title === office.title))
    ).map(o => ({ ...o }));
    if (stateIsEnemyDedicated(state)) {
      vacantOffices = filterOfficesForEnemyRace(vacantOffices);
    }

    // If the current ruler is underage (below race maturity), ensure there's a Regent office
    if (currentRuler && isRaceMinor(currentRuler.age, currentRuler.race)) {
      const hasRegent = livingStateChars.some(c => c.titles.some(t => t.title === "Regent"));
      if (!hasRegent) {
        vacantOffices.push({ title: "Regent", primarySkill: "stewardship" });
      }
    }

    const threat = evaluateStateThreat(state.i);

    // Musical Chairs: Let veterans shift to vacant, more attractive offices
    let changesMade = true;
    while (changesMade && vacantOffices.length > 0) {
      changesMade = false;

      for (const office of vacantOffices) {
        let bestCandidate: Character | null = null;
        let bestScore = -1;

        for (const vet of livingStateChars) {
          if (vet.i === getRulerId(state)) continue; // Rulers don't step down to officer
          const currentTitle = vet.titles.find(t => !t.landed && t.entityId === state.i);
          if (!currentTitle) continue;

          const currentOffice =
            CENTRAL_OFFICES.find(o => o.title === currentTitle.title) ||
            (currentTitle.title === "Regent"
              ? { title: "Regent", primarySkill: "stewardship" as keyof CharacterSkills }
              : undefined);
          const currentScore = evaluateOfficeAttractiveness(vet, currentOffice, threat);
          const vacantScore = evaluateOfficeAttractiveness(vet, office, threat);

          // Needs to be significantly more attractive to bother switching
          if (vacantScore > currentScore + 20 && vacantScore > bestScore) {
            bestScore = vacantScore;
            bestCandidate = vet;
          }
        }

        if (bestCandidate) {
          const currentTitleIndex = bestCandidate.titles.findIndex(t => !t.landed && t.entityId === state.i);
          const oldTitle = bestCandidate.titles[currentTitleIndex];
          const oldTitleName = oldTitle.title;

          // Move old title to past titles
          oldTitle.endYear = getCurrentYear();
          Object.assign(oldTitle, titleEnd("reassigned"));
          bestCandidate.pastTitles.push({ ...oldTitle });

          // Reassign to new title
          bestCandidate.titles[currentTitleIndex].title = office.title;
          bestCandidate.titles[currentTitleIndex].startYear = getCurrentYear();

          vacantOffices.splice(vacantOffices.indexOf(office), 1);
          const oldOfficeDef =
            CENTRAL_OFFICES.find(o => o.title === oldTitleName) ||
            (oldTitleName === "Regent"
              ? { title: "Regent", primarySkill: "stewardship" as keyof CharacterSkills }
              : undefined);
          if (oldOfficeDef) vacantOffices.push(oldOfficeDef);

          changesMade = true;
          break;
        }
      }
    }

    // Do not grow mono long-lived courts beyond density-scaled roster size.
    const density = densityForState(state, pack);
    const maxCentral = selectCentralOffices(CENTRAL_OFFICES, density).length;
    const livingCentral = livingStateChars.filter(c =>
      c.titles.some(t => !t.landed && CENTRAL_OFFICES.some(o => o.title === t.title))
    ).length;
    let fillBudget = Math.max(0, maxCentral - livingCentral);

    for (const office of vacantOffices) {
      if (fillBudget <= 0) break;
      const religious = isReligiousForm(state, office.primarySkill);
      const officerRoleClass = religious
        ? "religious"
        : office.primarySkill === "martial"
          ? "commander"
          : "central_officer";
      const ids = resolvePersonCultureAndRace(state, pack, { roleClass: officerRoleClass });
      const officer = createPerson(nextCharacterId(pack.characters), ids.cultureId, {
        homeStateId: state.i,
        formName: state.formName,
        marriageExpectation: "elite",
        primarySkill: office.primarySkill,
        isReligiousRole: religious,
        roleClass: officerRoleClass,
        raceOverride: ids.raceId,
        generationBias
      });
      enforcePerfectAppearanceCap(officer, pack.characters);
      officer.location = state.capital;
      officer.titles.push({
        title: office.title,
        landed: false,
        entityType: "state",
        entityId: state.i,
        startYear: getCurrentYear() - rand(0, Math.max(0, officer.age - careerStartAge(ids.raceId)))
      });
      applyCharacterBackstory(officer, {
        roleClass: officerRoleClass,
        isReligiousRole: religious,
        formName: state.formName,
        capitalBurgId: state.capital
      });
      pack.characters.push(officer);
      if (officerRoleClass === "commander") {
        seedMilitaryWarRecordForPeer(officer, pack.states, getCurrentYear());
      }
      seedRelationsWithPeers(officer, pack.characters);
      finalizeCharacterSocietyForPeer(officer, pack.characters, societyContext());
      fillBudget--;
    }
  }
}

/**
 * Phase D: embezzlement from state treasury + rare court bribes.
 * Call during the nobility simulation tick (military phase).
 */
function processCharacterCorruption(deltaYears: number): void {
  if (!(deltaYears > 0)) return;
  const { pack } = getWorldContext();
  const characters = pack.characters;
  if (!characters?.length) return;

  const events = applyCharacterCorruption(characters, deltaYears);
  if (events.length) {
    resolveCorruptionEvents(characters, events, {
      get: stateId => pack.states[stateId]?.treasury ?? 0,
      set: (stateId, value) => {
        const state = pack.states[stateId];
        if (state) setStateCash(state, value, "character.statePurse");
      }
    });
  }

  // Occasional bribe attempts (per year rate scaled by delta)
  if (P(Math.min(0.4, 0.12 * deltaYears))) {
    for (const state of pack.states.filter(s => s.i && !s.removed)) {
      if (P(0.25)) tryCourtBribe(characters, state.i);
    }
  }
}

/** Add a small fresh cohort every century so dead infiltrators do not permanently thin the covert population. */
function replenishDemonInfiltrationCentury(): number {
  if (!isFantasySupernaturalEnabled()) return 0;
  const { pack } = getWorldContext();
  if (!pack.characters?.length) return 0;

  const currentYear = getCurrentYear();
  const lastYear = getLastDemonReplenishmentYear();
  // Older archives have no marker. Establish a baseline first; their original roster
  // remains authoritative and the first replacement cohort arrives one century later.
  if (lastYear === null) {
    setLastDemonReplenishmentYear(currentYear);
    return 0;
  }
  if (currentYear - lastYear < 100) return 0;

  const added = replenishDemonInfiltration({
    characters: pack.characters,
    states: pack.states,
    pack,
    currentYear
  });
  setLastDemonReplenishmentYear(currentYear);
  return added.length;
}

export const Characters = {
  generate,
  createOfficer,
  createProvinceLord,
  createHoldingNoble,
  clear,
  processResignationsAndSuccessions,
  processCharacterCorruption,
  replenishDemonInfiltrationCentury
};
