import type { TFunction } from "i18next";
import { getCurrentYear, getWorldContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { serviceStartYearForDisplay } from "@/extensions/characters/militaryWarRecord";

type WarService = NonNullable<Character["militaryRecord"]>["services"][number];

/** One campaign of a character's war record in words. */
export function formatWarService(character: Character, service: WarService, t: TFunction): string {
  const serviceStartYear = serviceStartYearForDisplay(character, service, getCurrentYear());
  const conduct = t(`characters.warConduct.${service.conduct}`);
  return serviceStartYear === service.year
    ? t("characters.warRecordService", { year: serviceStartYear, campaign: service.campaignName, conduct })
    : t("characters.warRecordServiceWithCampaignStart", {
        serviceYear: serviceStartYear,
        campaignYear: service.year,
        campaign: service.campaignName,
        conduct
      });
}

/** The recorded war behind a service: by its id, else by name and a start within two years. */
export function findWarDetailsForService(service: WarService) {
  const ctx = getWorldContext();
  if (!ctx?.pack) return undefined;
  const { pack } = ctx;

  if (service.warId) {
    for (const s of pack.states || []) {
      for (const c of s.campaigns || []) {
        if (c.details?.id === service.warId) return c.details;
      }
    }
  }

  for (const s of pack.states || []) {
    for (const c of s.campaigns || []) {
      if (c.details && c.name === service.campaignName && Math.abs(c.start - service.year) <= 2) {
        return c.details;
      }
    }
  }

  return undefined;
}
