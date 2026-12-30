export const TOWN_MOAT_ID = "auto-moat";
/** Whether a path is the town's moat: its one ring, or a stretch of it between two shores (`auto-moat:1`, ...). */
export const isTownMoatId = (id: string): boolean => id === TOWN_MOAT_ID || id.startsWith(`${TOWN_MOAT_ID}:`);
