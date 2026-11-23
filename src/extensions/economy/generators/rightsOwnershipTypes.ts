/**
 * Owner of a site right (docs/plan/lords-domain.md §4.2). `holding` is a nobility ledger holding id;
 * `province` the lord of a province in a state with no holding ledger.
 */
export const RIGHT_OWNER_KINDS = ["state", "church", "burg", "private", "holding", "province"] as const;
export type RightOwnerKind = (typeof RIGHT_OWNER_KINDS)[number];
export interface RightOwner {
  kind: RightOwnerKind;
  id: number;
}
