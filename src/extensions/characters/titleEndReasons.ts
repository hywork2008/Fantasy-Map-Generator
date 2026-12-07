import { AFFLICTION_CATALOG } from "./characterHealth";
import type { AfflictionKind, TitleHolding } from "./characterTypes";
import { OFFICE_EXIT_REASONS, type OfficeExitCause } from "./officeResignation";

/**
 * Why a title ended (`TitleHolding.reason`). The English is saved for logs, CSV of older builds and
 * other readers; `reasonKey` is saved beside it so the screen can translate it
 * (docs/plan/fmg-i18n-remaining-text.md §5 3). Saves without a key are matched by their English.
 */
export const TITLE_END_REASONS = {
  deceased: "Deceased",
  assassinated: "Assassinated",
  slainInBattle: "Slain in battle",
  diedOfMercuryPoisoning: "Died of mercury poisoning",
  stateDestroyed: "State Destroyed",
  rulerCameOfAge: "Ruler came of age",
  deposedByRivals: "Deposed by political rivals",
  reassigned: "Reassigned",
  holdingLedgerEstablished: "Holding ledger established",
  holdingRedistributed: "Holding redistributed",
  holdingLedgerDissolved: "Holding ledger dissolved",
  deposedByDebtCoup: "Deposed by debt coup",
  elevatedByDebtCoup: "Elevated by debt coup",
  restoredByLegitimacyWar: "Restored by legitimacy war",
  deposedByMilitaryCoup: "Deposed by military coup",
  seizedTheThrone: "Seized the throne",
  settlementsRebuilt: "Settlements rebuilt"
} as const;

export type FixedTitleEndReason = keyof typeof TITLE_END_REASONS;
export type TitleEndReasonKey = FixedTitleEndReason | `resigned.${OfficeExitCause}` | `diedOf.${AfflictionKind}`;

/** The English saved in `reason` for a key. */
export function titleEndReasonEnglish(key: TitleEndReasonKey): string {
  if (key.startsWith("resigned.")) return OFFICE_EXIT_REASONS[key.slice(9) as OfficeExitCause];
  if (key.startsWith("diedOf."))
    return `Died of ${AFFLICTION_CATALOG[key.slice(7) as AfflictionKind].label.toLowerCase()}`;
  return TITLE_END_REASONS[key as FixedTitleEndReason];
}

/** The reason fields a closed title saves. */
export function titleEnd(key: TitleEndReasonKey): Pick<TitleHolding, "reason" | "reasonKey"> {
  return { reason: titleEndReasonEnglish(key), reasonKey: key };
}

let keysByEnglish: Map<string, TitleEndReasonKey> | undefined;

/** The key of a saved English reason; undefined for a reason written by hand or by an older build. */
export function titleEndReasonKeyOf(reason: string | undefined): TitleEndReasonKey | undefined {
  if (!reason) return undefined;
  if (!keysByEnglish) {
    const keys: TitleEndReasonKey[] = [
      ...(Object.keys(TITLE_END_REASONS) as FixedTitleEndReason[]),
      ...(Object.keys(OFFICE_EXIT_REASONS) as OfficeExitCause[]).map(cause => `resigned.${cause}` as const),
      ...(Object.keys(AFFLICTION_CATALOG) as AfflictionKind[]).map(kind => `diedOf.${kind}` as const)
    ];
    keysByEnglish = new Map(keys.map(key => [titleEndReasonEnglish(key), key]));
  }
  return keysByEnglish.get(reason);
}
