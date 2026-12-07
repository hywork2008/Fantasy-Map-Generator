import type { RosterOrganization } from "@/extensions/characters/roster/types";
import i18n from "@/i18n";
import { getCraftDomainLabel } from "@/i18n/craftDomainNames";

/**
 * Display labels for the English text the roster providers save in world data
 * (characters/roster, nobility/holdings). The saved text is not changed: it is
 * matched here and localized only when shown. Text a user wrote, or a generated
 * name the user renamed, does not match and is shown as written.
 */

/** Organizations named `${base}${suffix}` by a provider, keyed by their id. */
const SUFFIXED_ORGANIZATIONS: readonly { id: RegExp; suffix: string; key: string }[] = [
  { id: /^state:\d+:court$/, suffix: " Court", key: "court" },
  { id: /^state:\d+:military$/, suffix: " Military", key: "military" },
  { id: /^state:\d+:household$/, suffix: " Household", key: "household" },
  { id: /^market:\d+$/, suffix: " Market", key: "market" },
  { id: /:church:\d+:diocese:\d+$/, suffix: " Diocese", key: "diocese" },
  { id: /:church:\d+:burg:\d+$/, suffix: " Parish", key: "parish" }
];

/** Organizations a provider names `${prefix} ${number}` when the world gives no name. */
const NUMBERED_ORGANIZATIONS: readonly { id: RegExp; prefix: string; key: string }[] = [
  { id: /^burg:(\d+)$/, prefix: "Burg", key: "burg" },
  { id: /^holding:(.+)$/, prefix: "Holding", key: "holding" },
  { id: /:regiment:(\d+)$/, prefix: "Regiment", key: "regiment" }
];

export function getRosterOrganizationLabel(organization: Pick<RosterOrganization, "id" | "name">): string {
  const { id, name } = organization;
  for (const entry of SUFFIXED_ORGANIZATIONS)
    if (entry.id.test(id) && name.endsWith(entry.suffix))
      return i18n.t(`roster.organizationNames.${entry.key}`, { name: name.slice(0, -entry.suffix.length) });
  const guild = /^guild:\d+:(.+)$/.exec(id);
  if (guild) {
    const suffix = ` ${guild[1]} Guild`;
    if (name.endsWith(suffix))
      return i18n.t("roster.organizationNames.guild", {
        name: name.slice(0, -suffix.length),
        domain: getCraftDomainLabel(guild[1])
      });
  }
  for (const entry of NUMBERED_ORGANIZATIONS) {
    const match = entry.id.exec(id);
    if (match && name === `${entry.prefix} ${match[1]}`)
      return i18n.t(`roster.organizationNames.${entry.key}`, { id: match[1] });
  }
  if (/^legacy:\d+$/.test(id) && name === "Independent people") return i18n.t("roster.organizationNames.independent");
  return name;
}

const REASON_KEYS: Readonly<Record<string, string>> = {
  "Settlement administration": "settlement",
  "Market administration and trade": "market",
  "Merchant organization staffing": "company",
  "Active craft guild": "guild",
  "Government, population and territorial institutions": "government",
  "Master initial generation": "masterInitial",
  "Master appointed command": "masterCommand",
  "User-defined": "userDefined"
};

const CHURCH_REASON = /^Church profile: (\d+(?:\.\d+)?) estimated adherents\/parish; (\d+) cities\/diocese$/;

/** Localizes a role's staffing basis (`RosterRole.reason`). */
export function getRosterReasonLabel(reason: string): string {
  const key = REASON_KEYS[reason];
  if (key) return i18n.t(`roster.reasons.${key}`);
  const church = CHURCH_REASON.exec(reason);
  if (church) return i18n.t("roster.reasons.church", { parishPopulation: church[1], citiesPerDiocese: church[2] });
  return reason;
}

/** Localizes a role's occupation: a guild's craft domain id, or text a user wrote. */
export function getRosterOccupationLabel(occupation: string): string {
  return getCraftDomainLabel(occupation);
}

/**
 * Error messages of the roster command (characters/roster, financialLifecycle). Messages
 * that only report a malformed request from code (`Invalid …`) share one generic text.
 */
const ERROR_KEYS: Readonly<Record<string, string>> = {
  "A financial custodian is required before removing a funded character": "custodianForRemoval",
  "A financial custodian is required to cancel this person": "custodianForCancel",
  "Economy is required for a cash correction": "economyRequired",
  "Cash correction preview required": "cashPreviewRequired",
  "Generation plan required": "planRequired",
  "Person cannot hold this appointment.": "cannotHoldAppointment",
  "Person was already removed from this world": "alreadyRemoved",
  "Preset name required": "presetNameRequired",
  "Preview changed. Review the selection again.": "previewChanged",
  "Resolve active contracts and roles before removing details": "resolveBeforeRemoving",
  "Source must be in office and target must be unassigned.": "transferSlots",
  "Staffing count cannot remove current occupants. End their appointments first.": "countBelowOccupants",
  "Transfer inventory and equipment before cancelling this person": "transferInventory",
  "Unknown generation plan": "unknownPlan",
  "Unknown patronage contract": "unknownContract",
  "Unlock protected character details before removing them": "unlockBeforeRemoving",
  "Characters must be enabled": "charactersDisabled",
  "Child birth is outside the parent's lifetime or maturity": "childBirthOutsideLifetime",
  "Family links are locked": "familyLocked",
  "Generate the person first": "generatePersonFirst",
  "Location is locked": "locationLocked",
  "Name is locked": "nameLocked",
  "Notes are locked": "notesLocked",
  "Organization name required": "organizationNameRequired",
  "Person name required": "personNameRequired",
  "Roster selection required": "selectionRequired",
  "Simulation policy required": "simulationPolicyRequired",
  "Unknown organization": "unknownOrganization",
  "Unknown parent organization": "unknownParentOrganization",
  "Unknown person slot": "unknownSlot",
  "Adherent shares for churches of the same religion exceed 100% in a city.": "adherentShareExceeded",
  "Generation plan changed: institution or occupant. Create a new preview.": "planChangedInstitution",
  "Generation plan changed: world date. Create a new preview.": "planChangedDate",
  "Generation reference changed. Create a new preview.": "referenceChanged",
  "Retained character id is already occupied": "retainedIdOccupied"
};

/** Localizes an error the roster command threw; messages from elsewhere are shown as written. */
export function getRosterErrorLabel(message: string): string {
  const key = ERROR_KEYS[message] ?? (/^Unknown person slot /.test(message) ? "unknownSlot" : undefined);
  if (key) return i18n.t(`roster.errors.${key}`);
  if (/^Invalid [a-z ]+$/.test(message) || message === "Roster request required" || message === "Unknown roster action")
    return i18n.t("roster.errors.invalidRequest", { detail: message });
  return message;
}
