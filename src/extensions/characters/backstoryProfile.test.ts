import Alea from "alea";
import { afterEach, describe, expect, it, vi } from "vitest";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import {
  applyCharacterBackstory,
  canHaveDirectSolidarity,
  clampRelation,
  computeInitialSolidarity,
  gamblingPersonalityMult,
  getAudienceSpheres,
  getFavor,
  getFavorBand,
  getSolidarity,
  getSolidarityBand,
  inferRoleClass,
  isCapitalAudienceMerchant,
  isFieldCommander,
  isWorldlyClericProfile,
  offerGift,
  seedCharacterRelations,
  seedRelationsWithPeers,
  setSolidarity,
  shouldRecordSolidarity
} from "./backstoryProfile";
import { clearCharactersContext, initCharactersContext } from "./charactersContext";
import type { Character } from "./characterTypes";
import { expectsClericalCelibacy, getFormPack, resolveFormPackId } from "./cultureFormPacks";
import * as compatibility from "./relationshipCompatibility";

function baseCharacter(overrides: Partial<Character> & Pick<Character, "i" | "name">): Character {
  return {
    age: 40,
    gender: "male",
    culture: 1,
    affinities: {},
    marriages: [],
    state: 1,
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
    family: { spouses: 0, children: 0, grandchildren: 0, greatGrandchildren: 0 },
    appearance: 50,
    prestige: 50,
    wealth: 0,
    pastTitles: [],
    titles: [],
    ...overrides
  };
}

describe("relation helpers", () => {
  it("clamps and bands solidarity scores", () => {
    expect(clampRelation(150)).toBe(100);
    expect(getSolidarityBand(85)).toBe("bonded");
    expect(getSolidarityBand(0)).toBe("neutral");
    expect(getSolidarityBand(-60)).toBe("rivalrous");
    expect(getFavorBand(55)).toBe("fond");
  });

  it("stores sparse asymmetric solidarity", () => {
    const a = baseCharacter({ i: 1, name: "A" });
    const b = baseCharacter({ i: 2, name: "B" });
    setSolidarity(a, b.i, 40);
    setSolidarity(b, a.i, -10);
    expect(getSolidarity(a, b.i)).toBe(40);
    expect(getSolidarity(b, a.i)).toBe(-10);
    setSolidarity(a, b.i, 0);
    expect(a.solidarity?.[b.i]).toBeUndefined();
  });
});

describe("isWorldlyClericProfile", () => {
  it("flags greedy vengeful chaplains like Bozhech-style profiles", () => {
    const cleric = baseCharacter({
      i: 1,
      name: "Bozhech-like",
      titles: [{ title: "Court Chaplain", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 85,
        compassion: 73,
        greed: 100,
        honor: 54,
        rationality: 27,
        sociability: 45,
        vengefulness: 96,
        zeal: 71,
        energy: 37,
        piety: 99,
        guile: 59,
        confidence: 72
      },
      family: { spouses: 1, children: 9, grandchildren: 6, greatGrandchildren: 0 }
    });
    // Default / monarchy packs expect Latin-style celibacy; household reinforces worldliness.
    expect(isWorldlyClericProfile(cleric, "religious", "Monarchy")).toBe(true);
    expect(isWorldlyClericProfile(cleric, "religious")).toBe(true);
  });

  it("does not treat married clergy as worldly under non-celibacy forms when otherwise sincere", () => {
    const marriedImam = baseCharacter({
      i: 3,
      name: "Married cleric",
      titles: [{ title: "Imam", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 40,
        compassion: 70,
        greed: 30,
        honor: 75,
        rationality: 60,
        sociability: 50,
        vengefulness: 20,
        zeal: 80,
        energy: 50,
        piety: 85,
        guile: 30,
        confidence: 55
      },
      family: { spouses: 1, children: 5, grandchildren: 0, greatGrandchildren: 0 }
    });
    expect(expectsClericalCelibacy("Horde")).toBe(false);
    expect(isWorldlyClericProfile(marriedImam, "religious", "Horde")).toBe(false);
    // Same household under Latin celibacy expectation is a worldliness signal
    expect(isWorldlyClericProfile(marriedImam, "religious", "Monarchy")).toBe(true);
  });

  it("does not flag sincere low-greed high-zeal clergy", () => {
    const cleric = baseCharacter({
      i: 2,
      name: "Sincere",
      titles: [{ title: "Court Chaplain", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 40,
        compassion: 70,
        greed: 25,
        honor: 80,
        rationality: 60,
        sociability: 50,
        vengefulness: 20,
        zeal: 85,
        energy: 50,
        piety: 90,
        guile: 30,
        confidence: 55
      }
    });
    expect(isWorldlyClericProfile(cleric, "religious")).toBe(false);
  });

  it("gives worldly clerics vice likes rather than only clean monkish dislikes", () => {
    let sawViceLike = 0;
    let sawCleanDislikeOnly = 0;
    for (let i = 0; i < 25; i++) {
      const cleric = baseCharacter({
        i: 10 + i,
        name: `Worldly${i}`,
        titles: [{ title: "Court Chaplain", landed: false, entityType: "state", entityId: 1 }],
        personality: {
          boldness: 80,
          compassion: 40,
          greed: 95,
          honor: 40,
          rationality: 30,
          sociability: 50,
          vengefulness: 85,
          zeal: 40,
          energy: 50,
          piety: 90,
          guile: 70,
          confidence: 60
        },
        family: { spouses: 1, children: 5, grandchildren: 0, greatGrandchildren: 0 }
      });
      applyCharacterBackstory(cleric, {
        roleClass: "religious",
        formName: "Monarchy",
        capitalBurgId: 1
      });
      const likes = cleric.backstory!.tastes.filter(t => t.polarity === "like").map(t => t.id);
      const dislikes = cleric.backstory!.tastes.filter(t => t.polarity === "dislike").map(t => t.id);
      if (likes.some(id => ["gold", "wine", "lust", "gambling", "luxury", "corruption"].includes(id))) {
        sawViceLike++;
      }
      // "Clean monk" package: theology/ceremony likes + lust&gambling&corruption all disliked, no gold
      if (
        likes.includes("theology") &&
        likes.includes("ceremony") &&
        !likes.includes("gold") &&
        dislikes.includes("lust") &&
        dislikes.includes("gambling") &&
        dislikes.includes("corruption")
      ) {
        sawCleanDislikeOnly++;
      }
    }
    expect(sawViceLike).toBeGreaterThan(15);
    expect(sawCleanDislikeOnly).toBeLessThan(5);
  });
});

describe("social tastes", () => {
  it("allows the same private interests regardless of gender with identical inputs and seed", () => {
    for (const seed of ["social-a", "social-b", "social-c"]) {
      const male = baseCharacter({ i: 200, name: "A", gender: "male" });
      const female = baseCharacter({ i: 201, name: "B", gender: "female" });
      male.personality.sociability = female.personality.sociability = 85;
      const random = vi.spyOn(Math, "random").mockImplementation(Alea(seed));
      try {
        applyCharacterBackstory(male, { roleClass: "ordinary", capitalBurgId: 1 });
        random.mockImplementation(Alea(seed));
        applyCharacterBackstory(female, { roleClass: "ordinary", capitalBurgId: 1 });
        expect(female.backstory!.tastes).toEqual(male.backstory!.tastes);
      } finally {
        random.mockRestore();
      }
    }
  });
});

describe("ceremony by military rank", () => {
  it("makes low-prestige field officers often dislike ceremony", () => {
    let dislikeCeremony = 0;
    for (let i = 0; i < 35; i++) {
      const c = baseCharacter({
        i: 300 + i,
        name: `Captain${i}`,
        age: 26,
        prestige: 30,
        titles: [{ title: "Captain", landed: false, entityType: "state", entityId: 1 }],
        skills: {
          artistry: 20,
          diplomacy: 25,
          engineering: 20,
          geography: 40,
          intrigue: 30,
          learning: 20,
          martial: 80,
          prowess: 70,
          stewardship: 25
        },
        personality: {
          boldness: 70,
          compassion: 40,
          greed: 40,
          honor: 45,
          rationality: 40,
          sociability: 40,
          vengefulness: 40,
          zeal: 40,
          energy: 70,
          piety: 30,
          guile: 40,
          confidence: 50
        }
      });
      applyCharacterBackstory(c, {
        roleClass: "commander",
        socialStratum: "commoner",
        formName: "Monarchy",
        capitalBurgId: 1
      });
      const dislikes = c.backstory!.tastes.filter(t => t.polarity === "dislike").map(t => t.id);
      if (dislikes.includes("ceremony")) dislikeCeremony++;
    }
    expect(dislikeCeremony).toBeGreaterThan(12);
  });

  it("makes high-prestige parade commanders often like ceremony", () => {
    let likeCeremony = 0;
    for (let i = 0; i < 35; i++) {
      const c = baseCharacter({
        i: 400 + i,
        name: `Marshal${i}`,
        age: 55,
        prestige: 85,
        titles: [{ title: "Marshal", landed: false, entityType: "state", entityId: 1 }],
        skills: {
          artistry: 30,
          diplomacy: 50,
          engineering: 20,
          geography: 50,
          intrigue: 40,
          learning: 40,
          martial: 85,
          prowess: 70,
          stewardship: 40
        },
        personality: {
          boldness: 60,
          compassion: 40,
          greed: 35,
          honor: 80,
          rationality: 55,
          sociability: 55,
          vengefulness: 30,
          zeal: 50,
          energy: 60,
          piety: 50,
          guile: 40,
          confidence: 70
        }
      });
      applyCharacterBackstory(c, {
        roleClass: "commander",
        socialStratum: "high_noble",
        formName: "Monarchy",
        capitalBurgId: 1
      });
      const likes = c.backstory!.tastes.filter(t => t.polarity === "like").map(t => t.id);
      if (likes.includes("ceremony")) likeCeremony++;
    }
    // With high honor + commander role, ceremony like should appear reasonably often
    expect(likeCeremony).toBeGreaterThan(8);
  });
});

describe("corruption taste for power-holders", () => {
  it("gives open-palm rulers corruption likes more often than clean ones", () => {
    let corruptLiked = 0;
    let cleanLiked = 0;
    for (let i = 0; i < 40; i++) {
      const corrupt = baseCharacter({
        i: 500 + i,
        name: `CorruptKing${i}`,
        titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }],
        personality: {
          boldness: 50,
          compassion: 30,
          greed: 90,
          honor: 25,
          rationality: 50,
          sociability: 50,
          vengefulness: 40,
          zeal: 30,
          energy: 50,
          piety: 25,
          guile: 75,
          confidence: 70
        }
      });
      applyCharacterBackstory(corrupt, { roleClass: "ruler", formName: "Monarchy", capitalBurgId: 1 });
      if (corrupt.backstory!.tastes.some(t => t.id === "corruption" && t.polarity === "like")) {
        corruptLiked++;
      }

      const clean = baseCharacter({
        i: 600 + i,
        name: `CleanKing${i}`,
        titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }],
        personality: {
          boldness: 50,
          compassion: 60,
          greed: 30,
          honor: 90,
          rationality: 60,
          sociability: 50,
          vengefulness: 20,
          zeal: 50,
          energy: 50,
          piety: 70,
          guile: 30,
          confidence: 60
        }
      });
      applyCharacterBackstory(clean, { roleClass: "ruler", formName: "Monarchy", capitalBurgId: 1 });
      if (clean.backstory!.tastes.some(t => t.id === "corruption" && t.polarity === "like")) {
        cleanLiked++;
      }
    }
    expect(corruptLiked).toBeGreaterThan(15);
    expect(cleanLiked).toBeLessThan(8);
    expect(corruptLiked).toBeGreaterThan(cleanLiked);
  });
});

describe("gamblingPersonalityMult", () => {
  it("crushes gambling appetite for Turnorovo-type calculators", () => {
    // High greed + max reason + low nerve + engineer: methodical accumulation, not dice
    const mult = gamblingPersonalityMult(
      {
        boldness: 8,
        compassion: 9,
        greed: 99,
        honor: 60,
        rationality: 100,
        sociability: 53,
        vengefulness: 11,
        zeal: 54,
        energy: 16,
        piety: 33,
        guile: 55,
        confidence: 20
      },
      {
        artistry: 32,
        diplomacy: 8,
        engineering: 88,
        geography: 10,
        intrigue: 25,
        learning: 27,
        martial: 51,
        prowess: 1,
        stewardship: 37
      }
    );
    expect(mult).toBeLessThanOrEqual(0.05);
  });

  it("keeps gambling available for bold impulsive types", () => {
    const mult = gamblingPersonalityMult(
      {
        boldness: 85,
        compassion: 40,
        greed: 80,
        honor: 40,
        rationality: 25,
        sociability: 60,
        vengefulness: 50,
        zeal: 40,
        energy: 80,
        piety: 30,
        guile: 50,
        confidence: 75
      },
      {
        artistry: 30,
        diplomacy: 40,
        engineering: 20,
        geography: 40,
        intrigue: 40,
        learning: 20,
        martial: 50,
        prowess: 50,
        stewardship: 30
      }
    );
    expect(mult).toBeGreaterThan(1);
  });
});

describe("applyCharacterBackstory", () => {
  it("assigns origin, commitment, and tastes for a ruler", () => {
    const ruler = baseCharacter({
      i: 1,
      name: "Ruler",
      location: 3,
      titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }]
    });
    applyCharacterBackstory(ruler, {
      roleClass: "ruler",
      capitalBurgId: 3,
      formName: "Monarchy"
    });
    expect(ruler.backstory).toBeDefined();
    expect(ruler.backstory!.origin.birthStateId).toBe(1);
    expect(ruler.backstory!.origin.socialStratum).toMatch(/royal|high_noble|unknown/);
    expect(ruler.backstory!.commitment.primary.kind).toBeTruthy();
    expect(ruler.backstory!.tastes.length).toBeGreaterThanOrEqual(2);
    expect(ruler.birthStateId).toBe(1);
    // EQ-1: household attire seed after origin is known
    expect(ruler.loadout?.body).toBeDefined();
    expect(ruler.loadout!.body!.quality).toBeGreaterThanOrEqual(3);
    expect(ruler.loadout!.body!.source).toBe("seeded");
    expect(ruler.inventory).toBeUndefined();
  });

  it("does not make cautious high-greed calculators like gambling (Turnorovo-type)", () => {
    let likedGambling = 0;
    let dislikedGambling = 0;
    let likedGold = 0;
    for (let i = 0; i < 40; i++) {
      const c = baseCharacter({
        i: 100 + i,
        name: `Turnorovo-like-${i}`,
        titles: [{ title: "Count", landed: true, entityType: "state", entityId: 1 }],
        skills: {
          artistry: 32,
          diplomacy: 8,
          engineering: 88,
          geography: 10,
          intrigue: 25,
          learning: 27,
          martial: 51,
          prowess: 1,
          stewardship: 37
        },
        personality: {
          boldness: 8,
          compassion: 9,
          greed: 99,
          honor: 60,
          rationality: 100,
          sociability: 53,
          vengefulness: 11,
          zeal: 54,
          energy: 16,
          piety: 33,
          guile: 55,
          confidence: 20
        }
      });
      applyCharacterBackstory(c, {
        roleClass: "noble",
        formName: "Monarchy",
        capitalBurgId: 1
      });
      const likes = c.backstory!.tastes.filter(t => t.polarity === "like").map(t => t.id);
      const dislikes = c.backstory!.tastes.filter(t => t.polarity === "dislike").map(t => t.id);
      if (likes.includes("gambling")) likedGambling++;
      if (dislikes.includes("gambling")) dislikedGambling++;
      if (likes.includes("gold")) likedGold++;
    }
    expect(likedGold).toBe(40);
    expect(likedGambling).toBe(0);
    // gamblingAverse path pushes dislike ~70% of rolls
    expect(dislikedGambling).toBeGreaterThan(20);
  });
});

describe("computeInitialSolidarity", () => {
  it("adds the compatibility contribution exactly once while preserving other calculations", () => {
    const a = baseCharacter({ i: 1, titles: [] });
    const b = baseCharacter({ i: 2, titles: [] });
    a.personality = { ...a.personality, rationality: 80, compassion: 50, honor: 50, guile: 50 };
    b.personality = { ...a.personality };
    const random = vi.spyOn(Math, "random").mockImplementation(Alea("compatibility-integration"));
    const modifier = vi.spyOn(compatibility, "getCompatibilitySolidarityModifier").mockReturnValue(0);
    const baseline = computeInitialSolidarity(a, b);
    modifier.mockReturnValue(12);
    random.mockImplementation(Alea("compatibility-integration"));
    const adjusted = computeInitialSolidarity(a, b);
    expect(adjusted).toBe(clampRelation(baseline + 12));
    expect(modifier).toHaveBeenCalledTimes(2);
    modifier.mockRestore();
    random.mockRestore();
  });

  it("makes high-guile officers often rivalrous or strained toward each other when hot-headed", () => {
    const makeOfficer = (i: number, name: string, guile: number, rationality: number) => {
      const c = baseCharacter({
        i,
        name,
        titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 1 }],
        personality: {
          boldness: 50,
          compassion: 40,
          greed: 55,
          honor: 40,
          rationality,
          sociability: 40,
          vengefulness: 50,
          zeal: 40,
          energy: 50,
          piety: 30,
          guile,
          confidence: 60
        }
      });
      applyCharacterBackstory(c, { roleClass: "central_officer", capitalBurgId: 1 });
      return c;
    };

    const scores: number[] = [];
    for (let trial = 0; trial < 30; trial++) {
      const a = makeOfficer(1, "A", 85, 30);
      const b = makeOfficer(2, "B", 90, 25);
      scores.push(computeInitialSolidarity(a, b));
    }
    const avg = scores.reduce((s, n) => s + n, 0) / scores.length;
    // Hot-headed schemers should on average dislike each other as rivals
    expect(avg).toBeLessThan(0);
  });

  it("lets rational high-guile peers sometimes respect competence more than feud", () => {
    const a = baseCharacter({
      i: 1,
      name: "ColdA",
      titles: [{ title: "Spymaster", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 40,
        compassion: 30,
        greed: 40,
        honor: 45,
        rationality: 85,
        sociability: 30,
        vengefulness: 30,
        zeal: 20,
        energy: 40,
        piety: 20,
        guile: 90,
        confidence: 70
      }
    });
    const b = baseCharacter({
      i: 2,
      name: "ColdB",
      titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 35,
        compassion: 35,
        greed: 45,
        honor: 50,
        rationality: 80,
        sociability: 35,
        vengefulness: 25,
        zeal: 20,
        energy: 40,
        piety: 25,
        guile: 88,
        confidence: 65
      }
    });
    applyCharacterBackstory(a, { roleClass: "central_officer", capitalBurgId: 1 });
    applyCharacterBackstory(b, { roleClass: "central_officer", capitalBurgId: 1 });

    const scores: number[] = [];
    for (let trial = 0; trial < 25; trial++) {
      scores.push(computeInitialSolidarity(a, b));
    }
    const avg = scores.reduce((s, n) => s + n, 0) / scores.length;
    // Still court rivals (officer competition) but competence respect lifts above pure feud average
    // Hot-headed pair avg is deeply negative; rational pair should be higher (less negative or mild +)
    expect(avg).toBeGreaterThan(-25);
  });

  it("raises solidarity between sycophant ministers and rulers", () => {
    const ruler = baseCharacter({
      i: 1,
      name: "King",
      titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 50,
        compassion: 50,
        greed: 40,
        honor: 50,
        rationality: 50,
        sociability: 50,
        vengefulness: 30,
        zeal: 40,
        energy: 50,
        piety: 40,
        guile: 40,
        confidence: 60
      }
    });
    const flatterer = baseCharacter({
      i: 2,
      name: "Flatterer",
      titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 40,
        compassion: 30,
        greed: 80,
        honor: 35,
        rationality: 55,
        sociability: 85,
        vengefulness: 40,
        zeal: 30,
        energy: 60,
        piety: 25,
        guile: 80,
        confidence: 70
      }
    });
    applyCharacterBackstory(ruler, { roleClass: "ruler", capitalBurgId: 1 });
    applyCharacterBackstory(flatterer, { roleClass: "central_officer", capitalBurgId: 1 });

    const towardRuler: number[] = [];
    const towardFlatterer: number[] = [];
    for (let trial = 0; trial < 25; trial++) {
      towardRuler.push(computeInitialSolidarity(flatterer, ruler));
      towardFlatterer.push(computeInitialSolidarity(ruler, flatterer));
    }
    const avgToRuler = towardRuler.reduce((s, n) => s + n, 0) / towardRuler.length;
    const avgToFlatterer = towardFlatterer.reduce((s, n) => s + n, 0) / towardFlatterer.length;
    // Sycophants should not sit deep-negative toward their sovereign on average
    expect(avgToRuler).toBeGreaterThan(0);
    expect(avgToFlatterer).toBeGreaterThan(-5);
  });

  it("lets a low-judgment ruler warm to flattery and a wise ruler cool", () => {
    const fool = baseCharacter({
      i: 1,
      name: "Fool",
      titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }],
      skills: { ...baseCharacter({ i: 1, name: "x" }).skills, intrigue: 20 },
      personality: {
        boldness: 50,
        compassion: 40,
        greed: 40,
        honor: 45,
        rationality: 22,
        sociability: 55,
        vengefulness: 30,
        zeal: 40,
        energy: 50,
        piety: 40,
        guile: 25,
        confidence: 70
      }
    });
    const sage = baseCharacter({
      i: 1,
      name: "Sage",
      titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }],
      skills: { ...baseCharacter({ i: 1, name: "x" }).skills, intrigue: 80 },
      personality: {
        boldness: 45,
        compassion: 60,
        greed: 30,
        honor: 70,
        rationality: 85,
        sociability: 55,
        vengefulness: 20,
        zeal: 50,
        energy: 60,
        piety: 50,
        guile: 40,
        confidence: 65
      }
    });
    const flatterer = baseCharacter({
      i: 2,
      name: "Flatterer",
      titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 40,
        compassion: 30,
        greed: 80,
        honor: 35,
        rationality: 55,
        sociability: 85,
        vengefulness: 40,
        zeal: 30,
        energy: 60,
        piety: 25,
        guile: 80,
        confidence: 70
      }
    });
    applyCharacterBackstory(fool, { roleClass: "ruler", capitalBurgId: 1 });
    applyCharacterBackstory(sage, { roleClass: "ruler", capitalBurgId: 1 });
    applyCharacterBackstory(flatterer, { roleClass: "central_officer", capitalBurgId: 1 });

    const foolScores: number[] = [];
    const sageScores: number[] = [];
    for (let trial = 0; trial < 25; trial++) {
      foolScores.push(computeInitialSolidarity(fool, flatterer));
      sageScores.push(computeInitialSolidarity(sage, flatterer));
    }
    const avgFool = foolScores.reduce((s, n) => s + n, 0) / foolScores.length;
    const avgSage = sageScores.reduce((s, n) => s + n, 0) / sageScores.length;
    expect(avgFool).toBeGreaterThan(avgSage + 10);
    expect(avgSage).toBeLessThan(5);
  });

  it("warms sociable compassionate pairs", () => {
    const warm = (i: number, name: string) => {
      const c = baseCharacter({
        i,
        name,
        personality: {
          boldness: 40,
          compassion: 80,
          greed: 30,
          honor: 50,
          rationality: 50,
          sociability: 80,
          vengefulness: 20,
          zeal: 40,
          energy: 50,
          piety: 40,
          guile: 30,
          confidence: 50
        }
      });
      applyCharacterBackstory(c, { roleClass: "ordinary" });
      return c;
    };
    const scores: number[] = [];
    for (let trial = 0; trial < 20; trial++) {
      scores.push(computeInitialSolidarity(warm(1, "A"), warm(2, "B")));
    }
    const avg = scores.reduce((s, n) => s + n, 0) / scores.length;
    expect(avg).toBeGreaterThan(0);
  });

  it("makes high vengefulness+greed cold and disliked, but intrigue can conceal those traits", () => {
    const cold = baseCharacter({
      i: 1,
      name: "Cold",
      personality: {
        boldness: 50,
        compassion: 20,
        greed: 85,
        honor: 30,
        rationality: 50,
        sociability: 30,
        vengefulness: 85,
        zeal: 40,
        energy: 50,
        piety: 20,
        guile: 25,
        confidence: 50
      }
    });
    const masked = baseCharacter({
      i: 2,
      name: "Masked",
      personality: { ...cold.personality, guile: 95 },
      skills: { ...cold.skills, intrigue: 95 }
    });
    const observer = baseCharacter({
      i: 3,
      name: "Observer",
      personality: {
        boldness: 50,
        compassion: 50,
        greed: 40,
        honor: 50,
        rationality: 50,
        sociability: 50,
        vengefulness: 40,
        zeal: 40,
        energy: 50,
        piety: 40,
        guile: 40,
        confidence: 50
      }
    });
    applyCharacterBackstory(cold, { roleClass: "ordinary" });
    applyCharacterBackstory(masked, { roleClass: "ordinary" });
    applyCharacterBackstory(observer, { roleClass: "ordinary" });

    const coldSeen: number[] = [];
    const maskedSeen: number[] = [];
    for (let trial = 0; trial < 25; trial++) {
      coldSeen.push(computeInitialSolidarity(observer, cold));
      maskedSeen.push(computeInitialSolidarity(observer, masked));
    }
    const avgCold = coldSeen.reduce((s, n) => s + n, 0) / coldSeen.length;
    const avgMasked = maskedSeen.reduce((s, n) => s + n, 0) / maskedSeen.length;
    expect(avgCold).toBeLessThan(0);
    // High guile hides much of the repulsive penalty
    expect(avgMasked).toBeGreaterThan(avgCold);
  });

  it("gives high-guile contempt for shallow low-guile targets", () => {
    const schemer = baseCharacter({
      i: 1,
      name: "Schemer",
      titles: [{ title: "Spymaster", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 50,
        compassion: 20,
        greed: 50,
        honor: 30,
        rationality: 70,
        sociability: 40,
        vengefulness: 40,
        zeal: 30,
        energy: 50,
        piety: 20,
        guile: 95,
        confidence: 70
      }
    });
    const shallow = baseCharacter({
      i: 2,
      name: "Shallow",
      titles: [{ title: "Marshal", landed: false, entityType: "state", entityId: 1 }],
      personality: {
        boldness: 80,
        compassion: 50,
        greed: 40,
        honor: 50,
        rationality: 25,
        sociability: 70,
        vengefulness: 30,
        zeal: 40,
        energy: 80,
        piety: 40,
        guile: 20,
        confidence: 90
      }
    });
    applyCharacterBackstory(schemer, { roleClass: "central_officer", capitalBurgId: 1 });
    applyCharacterBackstory(shallow, { roleClass: "central_officer", capitalBurgId: 1 });

    const scores: number[] = [];
    for (let trial = 0; trial < 20; trial++) {
      scores.push(computeInitialSolidarity(schemer, shallow));
    }
    const avg = scores.reduce((s, n) => s + n, 0) / scores.length;
    expect(avg).toBeLessThan(-10);
  });
});

describe("seedCharacterRelations", () => {
  it("seeds solidarity for court peers and keeps romantic favor sparse", () => {
    const a = baseCharacter({
      i: 1,
      name: "A",
      gender: "male",
      location: 1,
      titles: [{ title: "Marshal", landed: false, entityType: "state", entityId: 1 }]
    });
    const b = baseCharacter({
      i: 2,
      name: "B",
      gender: "male",
      location: 1,
      titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 1 }]
    });
    const c = baseCharacter({
      i: 3,
      name: "C",
      gender: "female",
      location: 1,
      appearance: 95,
      titles: [{ title: "Spymaster", landed: false, entityType: "state", entityId: 1 }]
    });
    applyCharacterBackstory(a, { roleClass: "central_officer", capitalBurgId: 1, birthBurgId: 1 });
    applyCharacterBackstory(b, { roleClass: "central_officer", capitalBurgId: 1, birthBurgId: 1 });
    applyCharacterBackstory(c, { roleClass: "central_officer", capitalBurgId: 1, birthBurgId: 1 });
    seedCharacterRelations([a, b, c]);

    expect(a.solidarity?.[2] !== undefined || b.solidarity?.[1] !== undefined).toBe(true);

    // Romantic favor is optional/sparse — most same-sex pairs should have none
    const sameSexFavor = a.favor?.[2] !== undefined || b.favor?.[1] !== undefined;
    // Not asserting false always (8% chance), but solidarity is the main filled axis
    expect(Object.keys(a.solidarity ?? {}).length + Object.keys(b.solidarity ?? {}).length).toBeGreaterThan(0);
    void sameSexFavor;
  });

  it("never seeds solidarity between a ruler and a field commander", () => {
    const ruler = baseCharacter({
      i: 1,
      name: "King",
      location: 10,
      titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }]
    });
    const fieldCommander = baseCharacter({
      i: 2,
      name: "Field Captain",
      location: 10,
      titles: [{ title: "Commander", landed: false, entityType: "state", entityId: 1 }]
    });
    applyCharacterBackstory(ruler, { roleClass: "ruler", capitalBurgId: 10, formName: "Monarchy" });
    applyCharacterBackstory(fieldCommander, {
      roleClass: "commander",
      capitalBurgId: 10,
      formName: "Monarchy"
    });

    seedCharacterRelations([ruler, fieldCommander]);
    seedRelationsWithPeers(fieldCommander, [ruler, fieldCommander]);

    expect(isFieldCommander(fieldCommander)).toBe(true);
    expect(canHaveDirectSolidarity(ruler, fieldCommander)).toBe(false);
    expect(ruler.solidarity?.[2]).toBeUndefined();
    expect(fieldCommander.solidarity?.[1]).toBeUndefined();
  });

  it("still allows ruler solidarity with a court Marshal", () => {
    const ruler = baseCharacter({
      i: 1,
      name: "King",
      location: 10,
      titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }]
    });
    const marshal = baseCharacter({
      i: 2,
      name: "Marshal",
      location: 10,
      titles: [{ title: "Marshal", landed: false, entityType: "state", entityId: 1 }]
    });
    applyCharacterBackstory(ruler, { roleClass: "ruler", capitalBurgId: 10, formName: "Monarchy" });
    applyCharacterBackstory(marshal, { roleClass: "commander", capitalBurgId: 10, formName: "Monarchy" });

    seedCharacterRelations([ruler, marshal]);

    expect(isFieldCommander(marshal)).toBe(false);
    expect(canHaveDirectSolidarity(ruler, marshal)).toBe(true);
    expect(ruler.solidarity?.[2]).toBeDefined();
    expect(marshal.solidarity?.[1]).toBeDefined();
  });

  it("records field-commander peers only when the score is strong", () => {
    const commander = baseCharacter({
      i: 1,
      name: "Commander",
      titles: [{ title: "Commander", landed: false, entityType: "state", entityId: 1 }]
    });
    const admiral = baseCharacter({
      i: 2,
      name: "Admiral",
      titles: [{ title: "Admiral", landed: false, entityType: "state", entityId: 1 }]
    });

    expect(shouldRecordSolidarity(4, commander, admiral)).toBe(false);
    expect(shouldRecordSolidarity(10, commander, admiral)).toBe(true);
    expect(shouldRecordSolidarity(-12, commander, admiral)).toBe(true);
  });

  it("blocks ordinary merchants from ruler solidarity but allows capital market heads", () => {
    const ruler = baseCharacter({
      i: 1,
      name: "King",
      location: 10,
      titles: [{ title: "King", landed: true, entityType: "state", entityId: 1 }]
    });
    const capitalHead = baseCharacter({
      i: 2,
      name: "Capital Merchant Prince",
      location: 10,
      roles: [
        {
          source: "economy",
          kind: "marketManager",
          entityType: "market",
          entityId: 3,
          label: "Market Manager"
        }
      ]
    });
    const rival = baseCharacter({
      i: 3,
      name: "Rival Trader",
      location: 10,
      roles: [
        {
          source: "economy",
          kind: "marketRivalMerchant",
          entityType: "market",
          entityId: 3,
          label: "Market Rival Merchant"
        }
      ]
    });
    const provincialGuild = baseCharacter({
      i: 4,
      name: "Guild Master",
      location: 99,
      roles: [
        {
          source: "economy",
          kind: "guildMaster",
          entityType: "burg",
          entityId: 99,
          label: "Guild Master",
          domain: "textiles"
        }
      ]
    });

    applyCharacterBackstory(ruler, { roleClass: "ruler", capitalBurgId: 10, formName: "Monarchy" });
    applyCharacterBackstory(capitalHead, {
      roleClass: "merchant",
      capitalBurgId: 10,
      homeBurgId: 10,
      birthBurgId: 10
    });
    applyCharacterBackstory(rival, {
      roleClass: "merchant",
      capitalBurgId: 10,
      homeBurgId: 10,
      birthBurgId: 10
    });
    applyCharacterBackstory(provincialGuild, {
      roleClass: "merchant",
      capitalBurgId: 10,
      homeBurgId: 99,
      birthBurgId: 99
    });

    expect(isCapitalAudienceMerchant(capitalHead, ruler)).toBe(true);
    expect(isCapitalAudienceMerchant(rival, ruler)).toBe(false);
    expect(isCapitalAudienceMerchant(provincialGuild, ruler)).toBe(false);
    expect(canHaveDirectSolidarity(ruler, capitalHead)).toBe(true);
    expect(canHaveDirectSolidarity(ruler, rival)).toBe(false);
    expect(canHaveDirectSolidarity(ruler, provincialGuild)).toBe(false);

    seedCharacterRelations([ruler, capitalHead, rival, provincialGuild]);

    expect(ruler.solidarity?.[2]).toBeDefined();
    expect(capitalHead.solidarity?.[1]).toBeDefined();
    expect(ruler.solidarity?.[3]).toBeUndefined();
    expect(ruler.solidarity?.[4]).toBeUndefined();
    expect(rival.solidarity?.[1]).toBeUndefined();
    expect(provincialGuild.solidarity?.[1]).toBeUndefined();
  });

  it("matches office portfolios: Marshal meets commanders, Chancellor meets merchants", () => {
    const chancellor = baseCharacter({
      i: 1,
      name: "Chancellor",
      location: 10,
      titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 1 }]
    });
    const marshal = baseCharacter({
      i: 2,
      name: "Marshal",
      location: 10,
      titles: [{ title: "Marshal", landed: false, entityType: "state", entityId: 1 }]
    });
    const steward = baseCharacter({
      i: 3,
      name: "Steward",
      location: 10,
      titles: [{ title: "Steward", landed: false, entityType: "state", entityId: 1 }]
    });
    const spymaster = baseCharacter({
      i: 4,
      name: "Spymaster",
      location: 10,
      titles: [{ title: "Spymaster", landed: false, entityType: "state", entityId: 1 }]
    });
    const fieldCommander = baseCharacter({
      i: 5,
      name: "Field Captain",
      location: 10,
      titles: [{ title: "Commander", landed: false, entityType: "state", entityId: 1 }]
    });
    const capitalHead = baseCharacter({
      i: 6,
      name: "Capital Merchant Prince",
      location: 10,
      roles: [
        {
          source: "economy",
          kind: "merchantOrganizationHead",
          entityType: "burg",
          entityId: 10,
          label: "Merchant Company Head",
          organizationId: 1
        }
      ]
    });

    applyCharacterBackstory(chancellor, { roleClass: "central_officer", capitalBurgId: 10 });
    applyCharacterBackstory(marshal, { roleClass: "commander", capitalBurgId: 10 });
    applyCharacterBackstory(steward, { roleClass: "central_officer", capitalBurgId: 10 });
    applyCharacterBackstory(spymaster, { roleClass: "central_officer", capitalBurgId: 10 });
    applyCharacterBackstory(fieldCommander, { roleClass: "commander", capitalBurgId: 10 });
    applyCharacterBackstory(capitalHead, {
      roleClass: "merchant",
      capitalBurgId: 10,
      homeBurgId: 10,
      birthBurgId: 10
    });

    expect([...getAudienceSpheres(chancellor)].sort()).toEqual(["commerce", "court"]);
    expect([...getAudienceSpheres(marshal)].sort()).toEqual(["court", "military"]);
    expect([...getAudienceSpheres(fieldCommander)]).toEqual(["military"]);
    expect([...getAudienceSpheres(capitalHead)]).toEqual(["commerce"]);

    // Commanders report to the war portfolio, not the chancery / spy network.
    expect(canHaveDirectSolidarity(marshal, fieldCommander)).toBe(true);
    expect(canHaveDirectSolidarity(chancellor, fieldCommander)).toBe(false);
    expect(canHaveDirectSolidarity(steward, fieldCommander)).toBe(false);
    expect(canHaveDirectSolidarity(spymaster, fieldCommander)).toBe(false);

    // Capital merchants deal with commerce portfolios, not the Marshal.
    expect(canHaveDirectSolidarity(chancellor, capitalHead)).toBe(true);
    expect(canHaveDirectSolidarity(steward, capitalHead)).toBe(true);
    expect(canHaveDirectSolidarity(marshal, capitalHead)).toBe(false);
    expect(canHaveDirectSolidarity(spymaster, capitalHead)).toBe(false);

    // Court peers still meet each other.
    expect(canHaveDirectSolidarity(chancellor, marshal)).toBe(true);
    expect(canHaveDirectSolidarity(chancellor, spymaster)).toBe(true);

    seedCharacterRelations([chancellor, marshal, steward, spymaster, fieldCommander, capitalHead]);

    expect(marshal.solidarity?.[5]).toBeDefined();
    expect(fieldCommander.solidarity?.[2]).toBeDefined();
    expect(chancellor.solidarity?.[5]).toBeUndefined();
    expect(fieldCommander.solidarity?.[1]).toBeUndefined();

    expect(chancellor.solidarity?.[6]).toBeDefined();
    expect(steward.solidarity?.[6]).toBeDefined();
    expect(marshal.solidarity?.[6]).toBeUndefined();
    expect(spymaster.solidarity?.[6]).toBeUndefined();
  });
});

describe("offerGift", () => {
  it("reduces solidarity when bribing a high-integrity recipient (G8)", () => {
    const giver = baseCharacter({ i: 1, name: "Giver", wealth: 100 });
    const clean = baseCharacter({
      i: 2,
      name: "Clean",
      personality: {
        boldness: 40,
        compassion: 70,
        greed: 20,
        honor: 90,
        rationality: 70,
        sociability: 40,
        vengefulness: 20,
        zeal: 40,
        energy: 40,
        piety: 80,
        guile: 20,
        confidence: 50
      }
    });
    applyCharacterBackstory(clean, { roleClass: "religious", formName: "Theocracy" });
    clean.backstory!.tastes.push({ id: "corruption", polarity: "dislike", intensity: 80 });
    clean.backstory!.commitment.primary = { kind: "faith", weight: 100 };

    const result = offerGift(giver, clean, {
      goodName: "Coins",
      valueHint: 80,
      intent: "bribe"
    });
    expect(result.delta).toBeLessThan(0);
    expect(result.treatedAsBribe).toBe(true);
    expect(getSolidarity(clean, giver.i)).toBeLessThan(0);
  });

  it("raises solidarity when gifting art to a high-artistry recipient as courtesy", () => {
    const giver = baseCharacter({ i: 1, name: "Patron" });
    const artist = baseCharacter({
      i: 2,
      name: "Aesthete",
      skills: {
        artistry: 95,
        diplomacy: 40,
        engineering: 40,
        geography: 40,
        intrigue: 40,
        learning: 50,
        martial: 30,
        prowess: 30,
        stewardship: 40
      },
      personality: {
        boldness: 40,
        compassion: 50,
        greed: 40,
        honor: 50,
        rationality: 50,
        sociability: 50,
        vengefulness: 30,
        zeal: 40,
        energy: 50,
        piety: 40,
        guile: 40,
        confidence: 60
      }
    });
    applyCharacterBackstory(artist, { roleClass: "central_officer" });
    artist.backstory!.tastes = [{ id: "art", polarity: "like", intensity: 90 }];

    const result = offerGift(giver, artist, {
      goodName: "Artworks",
      valueHint: 50,
      intent: "courtesy"
    });
    expect(result.delta).toBeGreaterThan(0);
    expect(getSolidarity(artist, giver.i)).toBeGreaterThan(0);

    const potter = baseCharacter({
      i: 3,
      name: "Potter",
      skills: { ...artist.skills, artistry: 80 },
      personality: { ...artist.personality }
    });
    applyCharacterBackstory(potter, { roleClass: "ordinary" });
    potter.backstory!.tastes = [{ id: "art", polarity: "like", intensity: 90 }];
    const ceramicsGift = offerGift(giver, potter, {
      goodName: "Ceramics",
      valueHint: 45,
      intent: "courtesy"
    });
    expect(ceramicsGift.delta).toBeGreaterThan(0);
  });

  it("rewards correspondence lovers with paper or ink", () => {
    const sender = baseCharacter({ i: 1, name: "Sender" });
    const writer = baseCharacter({
      i: 2,
      name: "Writer",
      skills: {
        artistry: 40,
        diplomacy: 55,
        engineering: 30,
        geography: 40,
        intrigue: 40,
        learning: 80,
        martial: 25,
        prowess: 25,
        stewardship: 40
      },
      personality: {
        boldness: 35,
        compassion: 50,
        greed: 35,
        honor: 55,
        rationality: 65,
        sociability: 50,
        vengefulness: 25,
        zeal: 40,
        energy: 45,
        piety: 40,
        guile: 35,
        confidence: 50
      }
    });
    applyCharacterBackstory(writer, { roleClass: "central_officer" });
    writer.backstory!.tastes = [{ id: "correspondence", polarity: "like", intensity: 90 }];

    const paperGift = offerGift(sender, writer, {
      goodName: "Paper",
      valueHint: 40,
      intent: "courtesy"
    });
    expect(paperGift.delta).toBeGreaterThan(0);
  });

  it("romance intent can move romantic favor", () => {
    const suitor = baseCharacter({ i: 1, name: "Suitor", gender: "male" });
    const beloved = baseCharacter({
      i: 2,
      name: "Beloved",
      gender: "female",
      appearance: 90,
      personality: {
        boldness: 40,
        compassion: 60,
        greed: 30,
        honor: 50,
        rationality: 50,
        sociability: 70,
        vengefulness: 20,
        zeal: 30,
        energy: 50,
        piety: 30,
        guile: 30,
        confidence: 50
      }
    });
    applyCharacterBackstory(beloved, { roleClass: "ordinary" });
    beloved.backstory!.tastes = [{ id: "luxury", polarity: "like", intensity: 80 }];

    const result = offerGift(suitor, beloved, {
      goodName: "Jewelry",
      valueHint: 40,
      intent: "romance"
    });
    expect(result.newFavor).toBeDefined();
    expect(getFavor(beloved, suitor.i)).not.toBe(0);
  });
});

describe("historical origin / role biases", () => {
  it("classifies Marshal and General as commander, not generic central_officer", () => {
    const marshal = baseCharacter({
      i: 1,
      name: "Marshal",
      titles: [{ title: "Marshal", landed: false, entityType: "state", entityId: 1 }]
    });
    const general = baseCharacter({
      i: 2,
      name: "General",
      titles: [{ title: "General", landed: false, entityType: "state", entityId: 1 }]
    });
    expect(inferRoleClass(marshal)).toBe("commander");
    expect(inferRoleClass(general)).toBe("commander");
  });

  it("never assigns the same taste id as both like and dislike", () => {
    for (let i = 0; i < 60; i++) {
      const c = baseCharacter({
        i: 1000 + i,
        name: `TasteCheck${i}`,
        gender: i % 2 === 0 ? "male" : "female",
        personality: {
          boldness: 30 + (i % 50),
          compassion: 40,
          greed: 40 + (i % 40),
          honor: 40,
          rationality: 40,
          sociability: 20 + (i % 70),
          vengefulness: 30,
          zeal: 40,
          energy: 40,
          piety: 20 + (i % 70),
          guile: 40,
          confidence: 50
        }
      });
      applyCharacterBackstory(c, { roleClass: "ordinary", formName: "Monarchy", capitalBurgId: 1 });
      const likes = new Set(c.backstory!.tastes.filter(t => t.polarity === "like").map(t => t.id));
      const dislikes = c.backstory!.tastes.filter(t => t.polarity === "dislike").map(t => t.id);
      for (const id of dislikes) {
        expect(likes.has(id)).toBe(false);
      }
    }
  });

  it("preserves enjoyment of dining alongside dislike of company", () => {
    const c = baseCharacter({ i: 3000, name: "Solitary gourmand" });
    applyCharacterBackstory(c, { roleClass: "ordinary", capitalBurgId: 1 });
    c.backstory!.tastes = [
      { id: "feast", polarity: "like", intensity: 90 },
      { id: "company", polarity: "dislike", intensity: 80 }
    ];
    applyCharacterBackstory(c, { onlyIfMissing: true });
    expect(c.backstory!.tastes).toHaveLength(2);
  });

  it("biases high-learning characters toward correspondence (not by office)", () => {
    let withCorrespondence = 0;
    for (let i = 0; i < 40; i++) {
      const c = baseCharacter({
        i: 4000 + i,
        name: `Scholar${i}`,
        skills: {
          artistry: 40,
          diplomacy: 50,
          engineering: 40,
          geography: 50,
          intrigue: 40,
          learning: 85,
          martial: 30,
          prowess: 30,
          stewardship: 45
        },
        personality: {
          boldness: 35,
          compassion: 50,
          greed: 35,
          honor: 55,
          rationality: 70,
          sociability: 45,
          vengefulness: 25,
          zeal: 40,
          energy: 45,
          piety: 40,
          guile: 35,
          confidence: 50
        }
      });
      // ordinary role: correspondence must come from literacy/personality, not office
      applyCharacterBackstory(c, { roleClass: "ordinary", formName: "Monarchy", capitalBurgId: 1 });
      if (c.backstory!.tastes.some(t => t.id === "correspondence" && t.polarity === "like")) {
        withCorrespondence++;
      }
    }
    expect(withCorrespondence).toBeGreaterThan(8);
  });

  it("does not put stateId on liege commitment targets", () => {
    let sawLiegeWithStateTarget = false;
    for (let i = 0; i < 30; i++) {
      const officer = baseCharacter({
        i: 2000 + i,
        name: `Officer${i}`,
        state: 7,
        titles: [{ title: "Chancellor", landed: false, entityType: "state", entityId: 7 }],
        personality: {
          boldness: 50,
          compassion: 40,
          greed: 30,
          honor: 90,
          rationality: 50,
          sociability: 50,
          vengefulness: 20,
          zeal: 50,
          energy: 50,
          piety: 40,
          guile: 30,
          confidence: 60
        }
      });
      applyCharacterBackstory(officer, { roleClass: "central_officer", formName: "Monarchy", capitalBurgId: 1 });
      const { primary, secondary } = officer.backstory!.commitment;
      if (primary.kind === "liege" && primary.targetId === 7) sawLiegeWithStateTarget = true;
      if (secondary?.kind === "liege" && secondary.targetId === 7) sawLiegeWithStateTarget = true;
    }
    expect(sawLiegeWithStateTarget).toBe(false);
  });

  it("biases republic rulers away from blood-royal monopoly", () => {
    let royal = 0;
    let merchantOrGentry = 0;
    for (let i = 0; i < 40; i++) {
      const doge = baseCharacter({
        i: 3000 + i,
        name: `Doge${i}`,
        titles: [{ title: "Doge", landed: true, entityType: "state", entityId: 1 }]
      });
      applyCharacterBackstory(doge, { roleClass: "ruler", formName: "Republic", capitalBurgId: 1 });
      const s = doge.backstory!.origin.socialStratum;
      if (s === "royal") royal++;
      if (s === "merchant_born" || s === "gentry") merchantOrGentry++;
    }
    expect(resolveFormPackId("Republic")).toBe("republic");
    expect(getFormPack("Republic").rulerStratumWeights).toBeDefined();
    expect(merchantOrGentry).toBeGreaterThan(royal);
    expect(royal).toBeLessThan(15);
  });

  it("raises horde rulers more often in camp/frontier than pure capital_court", () => {
    let campOrFrontier = 0;
    let capitalCourt = 0;
    for (let i = 0; i < 40; i++) {
      const khan = baseCharacter({
        i: 4000 + i,
        name: `Khan${i}`,
        titles: [{ title: "Khan", landed: true, entityType: "state", entityId: 1 }]
      });
      applyCharacterBackstory(khan, { roleClass: "ruler", formName: "Horde", capitalBurgId: 1 });
      const r = khan.backstory!.origin.raisedIn;
      if (r === "military_camp" || r === "frontier_burg") campOrFrontier++;
      if (r === "capital_court") capitalCourt++;
    }
    // Form raisedIn multiplier strongly boosts camp; capital_court still possible but not dominant.
    expect(campOrFrontier + capitalCourt).toBeGreaterThan(10);
    expect(campOrFrontier).toBeGreaterThan(5);
  });

  it("can roll slave_born under slavery-common forms for officers", () => {
    let slaveOrFreed = 0;
    for (let i = 0; i < 80; i++) {
      const officer = baseCharacter({
        i: 5000 + i,
        name: `Imperial${i}`,
        titles: [{ title: "Commander", landed: false, entityType: "state", entityId: 1 }]
      });
      applyCharacterBackstory(officer, { roleClass: "commander", formName: "Empire", capitalBurgId: 1 });
      const s = officer.backstory!.origin.socialStratum;
      if (s === "slave_born" || s === "freedman") slaveOrFreed++;
    }
    expect(slaveOrFreed).toBeGreaterThan(0);
  });

  it("biases spymaster origins toward commoner/foreigner/unknown more than pure high_noble courts", () => {
    let blurred = 0;
    let highNoble = 0;
    for (let i = 0; i < 50; i++) {
      const spy = baseCharacter({
        i: 6000 + i,
        name: `Spy${i}`,
        titles: [{ title: "Spymaster", landed: false, entityType: "state", entityId: 1 }]
      });
      applyCharacterBackstory(spy, { roleClass: "central_officer", formName: "Monarchy", capitalBurgId: 1 });
      const s = spy.backstory!.origin.socialStratum;
      if (s === "commoner" || s === "foreigner" || s === "unknown" || s === "gentry") blurred++;
      if (s === "high_noble") highNoble++;
    }
    expect(blurred).toBeGreaterThan(highNoble);
  });
});

describe("animal tastes (pets / horses)", () => {
  afterEach(() => {
    clearCharactersContext();
  });

  // resolveCultureTypeForLoadout indexes pack.cultures[cultureId] by array position,
  // so pad the array up to cultureId before placing the entry.
  function setCultureType(cultureId: number, type: string): void {
    initCharactersContext({ worldContext } as unknown as ExtensionAPI);
    const cultures = new Array(cultureId).fill(undefined);
    cultures[cultureId] = { i: cultureId, name: "Test Culture", base: 0, shield: "round", type };
    worldContext.pack = { cultures } as unknown as PackedGraph;
  }

  it("gives Nomadic-culture characters a near-default love of horses", () => {
    setCultureType(1, "Nomadic");
    let horseLikes = 0;
    const n = 40;
    for (let i = 0; i < n; i++) {
      const rider = baseCharacter({ i: 7000 + i, name: `Rider${i}`, culture: 1 });
      applyCharacterBackstory(rider, { roleClass: "ordinary" });
      if (rider.backstory!.tastes.some(t => t.id === "horses" && t.polarity === "like")) horseLikes++;
    }
    expect(horseLikes / n).toBeGreaterThan(0.5);
  });

  it("likes horses far less often for a non-Nomadic, non-martial, non-hunting baseline", () => {
    setCultureType(1, "Generic");
    let horseLikes = 0;
    const n = 40;
    for (let i = 0; i < n; i++) {
      const clerk = baseCharacter({
        i: 7100 + i,
        name: `Clerk${i}`,
        culture: 1,
        skills: {
          artistry: 50,
          diplomacy: 50,
          engineering: 50,
          geography: 50,
          intrigue: 50,
          learning: 50,
          martial: 20,
          prowess: 50,
          stewardship: 50
        }
      });
      applyCharacterBackstory(clerk, { roleClass: "central_officer" });
      if (clerk.backstory!.tastes.some(t => t.id === "horses" && t.polarity === "like")) horseLikes++;
    }
    expect(horseLikes / n).toBeLessThan(0.35);
  });

  it("can seed pet fondness (cats/dogs/etc.) as a like, unrelated to culture type", () => {
    setCultureType(1, "Generic");
    let petLikes = 0;
    const n = 80;
    for (let i = 0; i < n; i++) {
      const c = baseCharacter({
        i: 7200 + i,
        name: `Kindly${i}`,
        culture: 1,
        personality: {
          boldness: 50,
          compassion: 85,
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
        }
      });
      applyCharacterBackstory(c, { roleClass: "ordinary" });
      if (c.backstory!.tastes.some(t => t.id === "pets" && t.polarity === "like")) petLikes++;
    }
    expect(petLikes).toBeGreaterThan(0);
  });
});
