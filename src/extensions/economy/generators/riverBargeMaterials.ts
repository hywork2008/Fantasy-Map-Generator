/**
 * What a river barge is built from and what is recovered when it is broken up. Kept free of imports:
 * the barge blueprint (transportAssetOrders.ts) reads these while its module is being evaluated.
 */

/** Wood one river barge is built from (its TransportAssetOrder blueprint). */
export const RIVER_BARGE_WOOD_UNITS = 5;
/**
 * Share of that wood recovered when a one-way craft is broken up downstream. A Mississippi
 * flatboat broken up at New Orleans fetched about a quarter of what it cost to build, labour,
 * pitch and rope included; the planks were most of what was left (docs/plan/river-vessels-and-
 * downstream-trade.md §10).
 */
export const RIVER_BARGE_SALVAGE_WOOD_SHARE = 0.5;
/**
 * Rope one river barge is bound with, in 450 kg coils: about 90 kg to lash some forty logs to their
 * cross-beams and to moor and steer the raft (an estimate; docs/plan/forest-tar-kilns.md §8). The
 * rope is already tarred (Ropes' recipe), so the raft takes no Tar of its own.
 */
export const RIVER_BARGE_ROPE_COILS = 0.2;
/** Share of that rope taken back when the raft is broken up downstream; the rest is cut or worn. */
export const RIVER_BARGE_ROPE_RECOVERY_SHARE = 0.8;
