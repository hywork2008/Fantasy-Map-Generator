import type { Emblem } from "@/types/emblem";
import { charges } from "./charges";
import { getTypeCharges } from "./typeMapping";

interface EmblemOwner {
  readonly i?: number;
  readonly state?: number;
  readonly culture?: number;
  readonly coa?: Emblem | null;
}

interface EmblemPack {
  readonly states?: readonly EmblemOwner[];
  readonly provinces?: readonly EmblemOwner[];
  readonly burgs?: readonly EmblemOwner[];
  readonly cultures?: readonly { readonly type?: string }[];
}

/**
 * Gives a charge to the emblems that were saved without one. Maps generated while the culture types
 * Desert, Marsh, Industrial and Colonial had no charges stored `undefined` as the charge, and the
 * provinces and burgs of such a state took it over. The choice depends on the state only, so the
 * family stays alike and the same file always loads the same; no random number is drawn.
 * Returns how many charges it filled in.
 */
export function repairMissingEmblemCharges(pack: EmblemPack): number {
  const { states = [], provinces = [], burgs = [], cultures = [] } = pack;
  let repaired = 0;

  const repair = (owner: EmblemOwner | undefined, stateId: number) => {
    for (const charge of owner?.coa?.charges ?? []) {
      if (hasCharge(charge.charge)) continue;
      const culture = stateId ? states[stateId]?.culture : owner?.culture;
      const names = Object.keys(getTypeCharges(cultures[culture ?? 0]?.type) ?? charges.conventional);
      charge.charge = names[(stateId || owner?.i || 0) % names.length];
      repaired++;
    }
  };

  for (const state of states) repair(state, state?.i ?? 0);
  for (const province of provinces) repair(province, province?.state ?? 0);
  for (const burg of burgs) repair(burg, burg?.state ?? 0);
  return repaired;
}

function hasCharge(charge: unknown): boolean {
  return typeof charge === "string" && charge !== "" && charge !== "undefined";
}
