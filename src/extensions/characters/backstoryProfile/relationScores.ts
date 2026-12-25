/** Relation scores between people: solidarity is political, favor is romantic only. */

import type { Character, FavorBand, SolidarityBand } from "@/extensions/characters/characterTypes";

export function clampRelation(score: number): number {
  return Math.max(-100, Math.min(100, Math.round(score)));
}

/** @deprecated Prefer clampRelation — kept for call-site compatibility. */
export const clampFavor = clampRelation;

export function getSolidarity(from: Character, toId: number): number {
  if (from.i === toId) return 0;
  return from.solidarity?.[toId] ?? 0;
}

export function setSolidarity(from: Character, toId: number, score: number): number {
  if (from.i === toId) return 0;
  const next = clampRelation(score);
  if (!from.solidarity) from.solidarity = {};
  if (next === 0) {
    delete from.solidarity[toId];
    if (Object.keys(from.solidarity).length === 0) delete from.solidarity;
  } else {
    from.solidarity[toId] = next;
  }
  return next;
}

export function adjustSolidarity(from: Character, toId: number, delta: number): number {
  return setSolidarity(from, toId, getSolidarity(from, toId) + delta);
}

export function getSolidarityBand(score: number): SolidarityBand {
  if (score >= 80) return "bonded";
  if (score >= 50) return "solid";
  if (score >= 20) return "collegial";
  if (score <= -80) return "hostile";
  if (score <= -50) return "rivalrous";
  if (score <= -20) return "strained";
  return "neutral";
}

export function getFavor(from: Character, toId: number): number {
  if (from.i === toId) return 0;
  return from.favor?.[toId] ?? 0;
}

export function setFavor(from: Character, toId: number, score: number): number {
  if (from.i === toId) return 0;
  const next = clampRelation(score);
  if (!from.favor) from.favor = {};
  if (next === 0) {
    delete from.favor[toId];
    if (Object.keys(from.favor).length === 0) delete from.favor;
  } else {
    from.favor[toId] = next;
  }
  return next;
}

export function adjustFavor(from: Character, toId: number, delta: number): number {
  return setFavor(from, toId, getFavor(from, toId) + delta);
}

export function getFavorBand(score: number): FavorBand {
  if (score >= 80) return "devoted";
  if (score >= 50) return "fond";
  if (score >= 20) return "friendly";
  if (score <= -80) return "hatred";
  if (score <= -50) return "hostile";
  if (score <= -20) return "wary";
  return "neutral";
}
