/** Physical sail radii shared by BV models and CE's plan reservations, in metres. */
export const WINDMILL_SAIL_RADIUS_METERS = { post: 6.3, tower: 7.3 } as const;
/** Height of the sail hub above the mill's ground, in metres (BV models; CE's wind clearance). */
export const WINDMILL_HUB_HEIGHT_METERS = { post: 8.1, tower: 12.2 } as const;

export const WATERMILL_HOUSE_METERS = { width: 8.3, depth: 5.9, centerZ: -0.1 } as const;
