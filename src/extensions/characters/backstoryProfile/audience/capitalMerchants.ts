/** The merchants whom the crown and its commercial officers receive. */

import { getWorldContext, hasCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character, CharacterRole } from "@/extensions/characters/characterTypes";
import { inferRoleClass } from "../roleClass";
import { hasAudienceSphere, isMerchantCharacter } from "./audienceSpheres";

/** Economy role kinds that mark the top commercial power of a market. */
const CAPITAL_AUDIENCE_MERCHANT_ROLE_KINDS = new Set(["marketManager", "merchantOrganizationHead"]);

function isRulerCharacter(character: Character): boolean {
  return inferRoleClass(character) === "ruler";
}

function resolveStateCapitalBurgId(character: Character): number | undefined {
  if (hasCharactersContext()) {
    const pack = getWorldContext().pack;
    const capital = pack.states?.[character.state]?.capital;
    if (typeof capital === "number") return capital;
  }
  if (isRulerCharacter(character)) {
    return character.location ?? character.backstory?.origin.homeBurgId ?? character.backstory?.origin.birthBurgId;
  }
  // Central officers are generated at the capital; use that as a test-friendly fallback.
  return character.location ?? character.backstory?.origin.homeBurgId;
}

function resolveCapitalMarketId(capitalBurgId: number): number | undefined {
  if (!hasCharactersContext()) return undefined;
  const burg = getWorldContext().pack.burgs?.[capitalBurgId];
  return typeof burg?.market === "number" ? burg.market : undefined;
}

function isTopMerchantRoleForCapital(
  role: CharacterRole,
  capitalBurgId: number,
  capitalMarketId: number | undefined
): boolean {
  if (!CAPITAL_AUDIENCE_MERCHANT_ROLE_KINDS.has(role.kind)) return false;
  if (role.entityType === "market") {
    return capitalMarketId === undefined || role.entityId === capitalMarketId;
  }
  if (role.entityType === "burg") {
    return role.entityId === capitalBurgId;
  }
  return false;
}

/**
 * Leading merchant of the capital's market (market manager / company head).
 * Used for audiences with the crown and with commercial-portfolio officers
 * (Chancellor, Steward, Finance) — not guilds, rivals, or provincial traders.
 */
export function isCapitalAudienceMerchant(merchant: Character, counterpart: Character): boolean {
  if (!isMerchantCharacter(merchant)) return false;
  if (merchant.state !== counterpart.state || merchant.state === 0) return false;
  if (!hasAudienceSphere(counterpart, "commerce")) return false;

  const capitalBurgId = resolveStateCapitalBurgId(counterpart);
  if (capitalBurgId === undefined) return false;

  const capitalMarketId = resolveCapitalMarketId(capitalBurgId);
  const roles = merchant.roles ?? [];
  if (!roles.some(role => isTopMerchantRoleForCapital(role, capitalBurgId, capitalMarketId))) {
    return false;
  }

  // When market ids are unknown (unit tests without pack), require capital residence/home.
  if (capitalMarketId === undefined) {
    const home = merchant.backstory?.origin.homeBurgId ?? merchant.location;
    if (home !== capitalBurgId) return false;
  }

  return true;
}
