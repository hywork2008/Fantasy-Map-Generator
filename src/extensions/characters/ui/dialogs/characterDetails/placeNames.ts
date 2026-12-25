import type { TFunction } from "i18next";
import type { Character, CharacterRole, TitleHolding } from "@/extensions/characters/characterTypes";
import type { CharacterWorld } from "./characterWorld";

/** Names of the places and offices a character is tied to. */
export function createPlaceNames(world: CharacterWorld, t: TFunction) {
  const { states, provinces, burgs, markets } = world;
  // "state" titles (rulers, central offices, field/fleet officers) point at pack.states;
  // "province" titles (frontier lords) point at pack.provinces — same entityId space, different table.
  const getTitleEntityName = (titleHolding: TitleHolding) => {
    if (titleHolding.entityType === "holding") return titleHolding.seatName || t("characters.unknown");
    if (titleHolding.entityType === "province") {
      return provinces?.[titleHolding.entityId]?.name ?? t("characters.unknown");
    }
    return states[titleHolding.entityId]?.name ?? t("characters.unknown");
  };

  const getRoleEntityName = (role: CharacterRole) => {
    if (role.entityType === "burg") {
      const burg = burgs[role.entityId];
      if (!burg) return t("characters.burg", { id: role.entityId });

      // Guild master/apprentice roles carry a craft-domain guild rather than a market stall —
      // show which domain guild they belong to instead of the burg's market.
      if ((role.kind === "guildMaster" || role.kind === "guildApprentice") && role.domain) {
        const domainLabel = role.domain.charAt(0).toUpperCase() + role.domain.slice(1);
        return t("characters.guildAtBurg", {
          burg: burg.name ?? t("characters.burg", { id: role.entityId }),
          domain: domainLabel
        });
      }

      const market = markets.find(m => m.i === burg.market);
      const marketCenter = market ? burgs[market.centerBurgId] : undefined;
      const marketName =
        market?.name ||
        marketCenter?.name ||
        (market ? t("characters.market", { id: market.i }) : t("characters.noMarket"));
      return t("characters.marketAtBurg", {
        burg: burg.name ?? t("characters.burg", { id: role.entityId }),
        market: marketName
      });
    }

    if (role.entityType !== "market") return t("characters.entity", { type: role.entityType, id: role.entityId });

    const market = markets.find(m => m.i === role.entityId);
    if (!market) return t("characters.market", { id: role.entityId });

    const center = burgs[market.centerBurgId];
    const marketName = market.name || center?.name || t("characters.market", { id: market.i });
    return center ? `${marketName} (${center.name})` : marketName;
  };

  const formatBurgPlace = (burgId: number | undefined) => {
    if (burgId === undefined) return t("characters.notAvailable");
    const burg = burgs[burgId];
    if (!burg) return t("characters.burg", { id: burgId });
    const stateName =
      burg.state !== undefined
        ? (states[burg.state]?.name ?? t("characters.unknownState"))
        : t("characters.unknownState");
    return `${burg.name} (${stateName})`;
  };

  return { getTitleEntityName, getRoleEntityName, formatBurgPlace };
}

/** The burg a character is in, with its State. */
export function describeLocation(character: Character, world: CharacterWorld, t: TFunction): string {
  const { states, burgs } = world;
  let locationStr = t("characters.unknown");
  if (character.location !== undefined) {
    const burg = burgs[character.location];
    if (burg) {
      const stateId = burg.state;
      const stateName =
        stateId !== undefined ? (states[stateId]?.name ?? t("characters.unknownState")) : t("characters.unknownState");
      locationStr = `${burg.name} (${stateName})`;
    }
  }
  return locationStr;
}
