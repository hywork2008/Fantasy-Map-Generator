import i18n from "./index";

/**
 * Localized name of a guild craft domain (`CraftKnowledgeDomain`, e.g. `metallurgy`).
 * Any other text, such as an occupation a user wrote, is returned as written.
 */
export function getCraftDomainLabel(domain: string): string {
  const key = `economy.craftDomainNames.${domain}`;
  return i18n.exists(key) ? i18n.t(key) : domain;
}
