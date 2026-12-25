/** The draft that the taste steps fill in, and the only way to add a taste to it. */

import type {
  Character,
  CharacterCommitment,
  CharacterOrigin,
  CharacterRoleClass,
  CharacterTaste,
  RaisedIn,
  SocialStratum,
  TastePolarity
} from "@/extensions/characters/characterTypes";
import type { FormPackId } from "@/extensions/characters/cultureFormPacks";
import { getFormPack } from "@/extensions/characters/cultureFormPacks";
import { P, rand } from "@/extensions/hostUtils";
import { isPopularVicesStratum } from "../socialStrata";
import { gamblingPersonalityMult, popularViceMultipliers } from "./viceAppetite";
import { isWorldlyClericProfile } from "./worldlyCleric";

type ViceId = "wine" | "lust" | "gambling";

/** The tastes gathered so far, and what the steps ask about the person. */
export interface TasteDraft {
  readonly character: Character;
  readonly roleClass: CharacterRoleClass;
  readonly commitment: CharacterCommitment | undefined;
  readonly cultureType: string | undefined;
  readonly personality: Character["personality"];
  readonly skills: Character["skills"];
  readonly stratum: SocialStratum | undefined;
  readonly raisedIn: RaisedIn | undefined;
  readonly likes: CharacterTaste[];
  readonly dislikes: CharacterTaste[];
  readonly popularVices: boolean;
  readonly merchantBorn: boolean;
  /** Salon company rather than banquets; drawn once, before every other taste. */
  readonly salonStyle: boolean;
  readonly viceMul: { wine: number; lust: number; gambling: number };
  readonly gambleMul: number;
  readonly streetBoost: number;
  readonly worldlyCleric: boolean;
  readonly sincereCleric: boolean;
  readonly gamblingAverse: boolean;
  readonly formPackId: FormPackId;
  readonly like: (id: string, intensity: number) => void;
  readonly dislike: (id: string, intensity: number) => void;
  readonly vice: (id: ViceId, baseChance: number, mult: number, lo: number, hi: number) => void;
}

/**
 * Push a taste only if the id is not already liked or disliked (spec §5.1).
 * Also blocks feast↔company opposite polarities (food culture vs socializing —
 * opposite signs read as nonsense when labels share banquet connotations).
 */
function pushTaste(
  likes: CharacterTaste[],
  dislikes: CharacterTaste[],
  id: string,
  polarity: TastePolarity,
  intensity: number
): void {
  if (likes.some(t => t.id === id) || dislikes.some(t => t.id === id)) return;
  const list = polarity === "like" ? likes : dislikes;
  list.push({
    id,
    polarity,
    aspect: ["mercy", "cruelty", "corruption"].includes(id) ? "value" : "preference",
    intensity: Math.max(1, Math.min(100, Math.round(intensity)))
  });
}

function tryViceLike(
  likes: CharacterTaste[],
  dislikes: CharacterTaste[],
  id: ViceId,
  baseChance: number,
  mult: number,
  intensityLo: number,
  intensityHi: number
): void {
  const chance = Math.min(0.92, Math.max(0, baseChance * mult));
  if (chance > 0 && P(chance)) {
    pushTaste(likes, dislikes, id, "like", rand(intensityLo, intensityHi));
  }
}

/** Read the person once. Draws one random number, for the social setting. */
export function startTasteDraft(
  character: Character,
  roleClass: CharacterRoleClass,
  commitment?: CharacterCommitment,
  origin?: CharacterOrigin,
  formName?: string,
  cultureType?: string
): TasteDraft {
  const p = character.personality;
  const s = character.skills;
  const stratum = origin?.socialStratum;
  const raisedIn = origin?.raisedIn;
  const likes: CharacterTaste[] = [];
  const dislikes: CharacterTaste[] = [];
  // foreigner/unknown are not automatic tavern culture; street raisedIn still is.
  const popularVices = isPopularVicesStratum(stratum) || raisedIn === "street";
  const merchantBorn = stratum === "merchant_born";
  // Social settings are sampled below independently of gender.
  const salonStyle = P(0.5);
  const viceMul = popularViceMultipliers(character.gender, stratum);
  const gambleMul = viceMul.gambling * gamblingPersonalityMult(p, s);
  const streetBoost = raisedIn === "street" ? 1.15 : 1;
  const worldlyCleric = isWorldlyClericProfile(character, roleClass, formName);
  const sincereCleric = roleClass === "religious" && !worldlyCleric && p.piety >= 60 && p.zeal >= 55;
  const gamblingAverse = p.boldness <= 35 && p.energy <= 40;
  const formPackId = getFormPack(formName).id;
  const like = (id: string, intensity: number) => pushTaste(likes, dislikes, id, "like", intensity);
  const dislike = (id: string, intensity: number) => pushTaste(likes, dislikes, id, "dislike", intensity);
  const vice = (id: ViceId, baseChance: number, mult: number, lo: number, hi: number) => {
    // Calculators with no appetite for variance never "like" dice (even tiny mult rolls).
    if (id === "gambling" && gamblingAverse) return;
    tryViceLike(likes, dislikes, id, baseChance, mult, lo, hi);
  };

  return {
    character,
    roleClass,
    commitment,
    cultureType,
    personality: p,
    skills: s,
    stratum,
    raisedIn,
    likes,
    dislikes,
    popularVices,
    merchantBorn,
    salonStyle,
    viceMul,
    gambleMul,
    streetBoost,
    worldlyCleric,
    sincereCleric,
    gamblingAverse,
    formPackId,
    like,
    dislike,
    vice
  };
}
