import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDefaultRaces, HUMAN_RACE_ID, raceIdByKey } from "@/data/races";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { APPEARANCE_AXIS_IDS } from "@/types/models";
import {
  APPEARANCE_SCORE_CENTER,
  attractiveness,
  crossRaceAestheticReadability,
  isSameRace,
  ownRaceAppearanceScore,
  physiqueSimilarity,
  resolveAttractivenessObserver,
  rollLooksForRace,
  scoreLooksAgainstIdeal
} from "./appearance";
import { clearCharactersContext, initCharactersContext } from "./charactersContext";
import type { Character } from "./characterTypes";

function char(partial: Partial<Character> & Pick<Character, "i" | "race" | "looks">): Character {
  return {
    name: "T",
    age: 30,
    gender: "female",
    culture: 1,
    appearance: 50,
    prestige: 50,
    wealth: 0,
    titles: [],
    affinities: {},
    marriages: [],
    skills: {
      artistry: 50,
      diplomacy: 50,
      engineering: 50,
      geography: 50,
      intrigue: 50,
      learning: 50,
      martial: 50,
      prowess: 50,
      stewardship: 50
    },
    personality: {
      boldness: 50,
      compassion: 50,
      greed: 50,
      honor: 50,
      rationality: 50,
      sociability: 50,
      vengefulness: 50,
      zeal: 50,
      energy: 50,
      piety: 50,
      guile: 50,
      confidence: 50
    },
    family: { spouses: 0, children: 0, grandchildren: 0, greatGrandchildren: 0, spouseIds: [], childIds: [] },
    pastTitles: [],
    state: 1,
    ...partial
  } as Character;
}

describe("appearance / attractiveness", () => {
  afterEach(() => clearCharactersContext());

  beforeEach(() => {
    initCharactersContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      races: createDefaultRaces(),
      cultures: [
        { i: 0, name: "Wild", base: 0, shield: "round", race: 0 },
        { i: 1, name: "Human culture", base: 0, shield: "round", race: 1 },
        { i: 2, name: "Orc culture", base: 0, shield: "round", race: 6 }
      ]
    } as unknown as PackedGraph;
  });

  it("scores same-race high refinement higher under elf ideal than under orc ideal", () => {
    const refined = {
      stature: 55,
      build: 30,
      symmetry: 70,
      refinement: 90,
      vitality: 60,
      ornament: 40
    };
    const races = createDefaultRaces();
    const elf = races.find(r => r.key === "elf")!;
    const orc = races.find(r => r.key === "orc")!;
    const asElf = scoreLooksAgainstIdeal(refined, elf.beautyIdeal, elf.looksBaseline);
    const asOrc = scoreLooksAgainstIdeal(refined, orc.beautyIdeal, orc.looksBaseline);
    expect(asElf).toBeGreaterThan(asOrc);
  });

  it("maps race-typical looks near the Appearance center", () => {
    const races = createDefaultRaces();
    const human = races.find(r => r.key === "human")!;
    const score = scoreLooksAgainstIdeal(human.looksBaseline!, human.beautyIdeal, human.looksBaseline);
    expect(score).toBe(APPEARANCE_SCORE_CENTER);
  });

  it("treats same race as full Appearance judgment and exactly matches subject.appearance when defined", () => {
    const a = char({
      i: 1,
      race: 1,
      looks: { stature: 50, build: 50, symmetry: 80, refinement: 70, vitality: 70, ornament: 40 }
    });
    const b = char({
      i: 2,
      race: 1,
      appearance: 84,
      looks: { stature: 50, build: 50, symmetry: 80, refinement: 70, vitality: 70, ornament: 40 }
    });
    expect(isSameRace(a, b)).toBe(true);
    const r = attractiveness(a, b);
    expect(r.kind).toBe("same_race");
    expect(r.score).toBe(84);

    // Demon true form evaluated by Human observer
    const demonSubject = {
      race: 4,
      appearance: 56,
      looks: { stature: 60, build: 65, symmetry: 45, refinement: 40, vitality: 80, ornament: 50 }
    };
    const rDemon = attractiveness(a, demonSubject as never);
    expect(rDemon.score).toBeGreaterThan(0);
    expect(["cross_race_alien", "cross_race_partial", "cross_race_aesthetic"]).toContain(rDemon.kind);
  });

  it("rolls peak Appearance with a few-percent ≥70 tail and rare ≥90", () => {
    const n = 4000;
    const samples: number[] = [];
    for (let i = 0; i < n; i++) {
      // Young peak (no age decline) — generation also includes older adults with lower means.
      samples.push(rollLooksForRace(HUMAN_RACE_ID, 30, 35).appearance);
    }
    const ge70 = samples.filter(v => v >= 70).length / n;
    const ge90 = samples.filter(v => v >= 90).length / n;
    const eq100 = samples.filter(v => v === 100).length / n;
    const mean = samples.reduce((s, v) => s + v, 0) / n;

    expect(mean).toBeGreaterThan(45);
    expect(mean).toBeLessThan(55);
    // Target: several percent ≥70 (allow sampling noise on n=4k)
    expect(ge70).toBeGreaterThan(0.03);
    expect(ge70).toBeLessThan(0.15);
    // 90 is rare; 100 is legendary-grade
    expect(ge90).toBeLessThan(0.02);
    expect(eq100).toBeLessThan(0.005);

    // Exceptional phenotype still can reach the high band
    const idealLooks = {
      stature: 90,
      build: 85,
      symmetry: 95,
      refinement: 95,
      vitality: 95,
      ornament: 80
    };
    expect(ownRaceAppearanceScore(idealLooks, HUMAN_RACE_ID, createDefaultRaces())).toBeGreaterThanOrEqual(90);
  });

  it("caps unreadable cross-race attractiveness and marks alien or partial", () => {
    const human = char({
      i: 1,
      race: 1,
      looks: { stature: 50, build: 50, symmetry: 50, refinement: 50, vitality: 55, ornament: 45 }
    });
    const orc = char({
      i: 2,
      race: 6,
      looks: { stature: 65, build: 75, symmetry: 45, refinement: 30, vitality: 65, ornament: 60 }
    });
    const r = attractiveness(human, orc);
    expect(r.kind === "cross_race_alien" || r.kind === "cross_race_partial").toBe(true);
    expect(r.score).toBeLessThanOrEqual(50);
    expect(r.reaction.toLowerCase()).toMatch(/odd|strange|hard to read|sturdy|slight/);
  });

  it("raises partial cross-race score when physique is similar (unreadable pair)", () => {
    const looks = { stature: 60, build: 60, symmetry: 50, refinement: 50, vitality: 55, ornament: 50 };
    const a = char({ i: 1, race: 1, looks: { ...looks } });
    const b = char({ i: 2, race: 6, looks: { ...looks } });
    expect(physiqueSimilarity(a.looks!, b.looks!)).toBeGreaterThan(0.9);
    const r = attractiveness(a, b);
    expect(r.kind).toBe("cross_race_partial");
    expect(r.score).toBeGreaterThan(40);
  });

  it("exposes asymmetric aesthetic readability (Human→Elf high, reverse weaker, Orc zero)", () => {
    const races = createDefaultRaces();
    const human = raceIdByKey(races, "human");
    const elf = raceIdByKey(races, "elf");
    const orc = raceIdByKey(races, "orc");
    const humanToElf = crossRaceAestheticReadability(human, elf, races);
    const elfToHuman = crossRaceAestheticReadability(elf, human, races);
    expect(humanToElf).toBeGreaterThan(0.7);
    expect(elfToHuman).toBeGreaterThan(0);
    expect(elfToHuman).toBeLessThan(humanToElf);
    expect(crossRaceAestheticReadability(human, orc, races)).toBe(0);
  });

  it("lets humans find typical elves beautiful on the human scale (fantasy fair-folk trope)", () => {
    const races = createDefaultRaces();
    const humanId = raceIdByKey(races, "human");
    const elfId = raceIdByKey(races, "elf");
    const elfRace = races.find(r => r.key === "elf")!;
    const human = char({
      i: 1,
      race: humanId,
      looks: { stature: 50, build: 50, symmetry: 50, refinement: 50, vitality: 55, ornament: 45 }
    });
    const elf = char({
      i: 2,
      race: elfId,
      looks: { ...elfRace.looksBaseline! }
    });
    // Own-race cache stays centered; mischief is observer-relative only.
    expect(ownRaceAppearanceScore(elf.looks!, elfId, races)).toBe(APPEARANCE_SCORE_CENTER);
    const r = attractiveness(human, elf);
    expect(r.kind).toBe("cross_race_aesthetic");
    expect(r.score).toBeGreaterThanOrEqual(60);
    expect(r.score).toBeLessThanOrEqual(85);
    expect(r.reaction.toLowerCase()).toMatch(/fair|beauty|otherworldly|foreign/);
  });

  it("does not make average orcs beautiful to humans", () => {
    const races = createDefaultRaces();
    const humanId = raceIdByKey(races, "human");
    const orcId = raceIdByKey(races, "orc");
    const orcRace = races.find(r => r.key === "orc")!;
    const human = char({
      i: 1,
      race: humanId,
      looks: { stature: 50, build: 50, symmetry: 50, refinement: 50, vitality: 55, ornament: 45 }
    });
    const orc = char({ i: 2, race: orcId, looks: { ...orcRace.looksBaseline! } });
    const r = attractiveness(human, orc);
    expect(r.kind).not.toBe("cross_race_aesthetic");
    expect(r.score).toBeLessThan(50);
  });

  it("is asymmetric: Human→Elf scores higher than Elf→typical Human", () => {
    const races = createDefaultRaces();
    const humanId = raceIdByKey(races, "human");
    const elfId = raceIdByKey(races, "elf");
    const humanRace = races.find(r => r.key === "human")!;
    const elfRace = races.find(r => r.key === "elf")!;
    const human = char({ i: 1, race: humanId, looks: { ...humanRace.looksBaseline! } });
    const elf = char({ i: 2, race: elfId, looks: { ...elfRace.looksBaseline! } });
    const humanViewsElf = attractiveness(human, elf);
    const elfViewsHuman = attractiveness(elf, human);
    expect(humanViewsElf.kind).toBe("cross_race_aesthetic");
    expect(elfViewsHuman.kind).toBe("cross_race_aesthetic");
    expect(humanViewsElf.score).toBeGreaterThan(elfViewsHuman.score);
  });

  it("rolls Half Elf looks between the Human and Elf baselines, typically at the lower parent", () => {
    const races = createDefaultRaces();
    const halfId = raceIdByKey(races, "half_elf");
    const half = races.find(r => r.key === "half_elf")!;
    const range = half.looksRange!;
    for (let i = 0; i < 80; i++) {
      const { looks } = rollLooksForRace(halfId, 20, 35);
      for (const axis of APPEARANCE_AXIS_IDS) {
        const span = range[axis]!;
        expect(looks[axis]).toBeGreaterThanOrEqual(span.min);
        expect(looks[axis]).toBeLessThanOrEqual(span.max);
      }
    }
    expect(crossRaceAestheticReadability(raceIdByKey(races, "human"), halfId, races)).toBeGreaterThan(0.5);
    expect(crossRaceAestheticReadability(raceIdByKey(races, "elf"), halfId, races)).toBeGreaterThan(0.5);
  });

  it("evaluates appearance from Demon disguised as Human using demon perspective", () => {
    const races = createDefaultRaces();
    const demonId = raceIdByKey(races, "demon");
    const humanId = raceIdByKey(races, "human");

    // Demon -> Human readability exists
    expect(crossRaceAestheticReadability(demonId, humanId, races)).toBe(0.9);

    // Disguised Demon PC
    const demonPC = char({
      i: 1,
      race: humanId,
      culture: 1,
      looks: { stature: 50, build: 50, symmetry: 50, refinement: 50, vitality: 50, ornament: 50 },
      appearance: 50,
      demonInfiltration: {
        coverStratum: "commoner",
        objective: "maximizeHumanDeaths",
        collaboratorIds: [],
        demonIdentity: {
          i: 1,
          name: "Belial",
          age: 300,
          gender: "male",
          culture: 1,
          race: demonId,
          appearance: 88,
          prestige: 50,
          wealth: 0,
          titles: [],
          affinities: {},
          marriages: [],
          skills: {
            artistry: 50,
            diplomacy: 50,
            engineering: 50,
            geography: 50,
            intrigue: 80,
            learning: 70,
            martial: 50,
            prowess: 50,
            stewardship: 50
          }
        },
        trueForm: {
          appearance: 88,
          looks: { stature: 60, build: 60, symmetry: 70, refinement: 50, vitality: 80, ornament: 80 },
          raceAppearance: { kind: "demon", hornAnimal: "goat" }
        }
      }
    });

    const observer = resolveAttractivenessObserver(demonPC, races);
    expect(observer.race).toBe(demonId);
    expect(observer.appearance).toBe(88);

    // 1. Observing a Human: evaluated as cross_race_aesthetic by demon beauty ideal
    const humanTarget = char({
      i: 2,
      race: humanId,
      looks: { stature: 50, build: 50, symmetry: 50, refinement: 50, vitality: 50, ornament: 80 }
    });
    const viewOfHuman = attractiveness(observer, humanTarget);
    expect(viewOfHuman.kind).toBe("cross_race_aesthetic");

    // 2. Observing another Demon's true form: evaluated as same_race, score is exactly subject appearance
    const demonTargetTrueSubject = {
      race: demonId,
      culture: 1,
      looks: { stature: 55, build: 55, symmetry: 55, refinement: 55, vitality: 60, ornament: 60 },
      appearance: 74
    };
    const viewOfDemonTrueForm = attractiveness(observer, demonTargetTrueSubject);
    expect(viewOfDemonTrueForm.kind).toBe("same_race");
    expect(viewOfDemonTrueForm.score).toBe(74); // Exactly 3's value
  });
});
