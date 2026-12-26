/** Sizes and distances of the crops in 3D that their plan, their meshes and their materials share. */

/** Distances from the camera, in metres, over which clumps of cards give way to the canopy's surface alone. */
export const CROP_FADE = { start: 34, end: 60 } as const;
/** Distances over which modelled stalks give way to the cards alone. */
export const STAND_FADE = { start: 7, end: 11 } as const;
/** On open ground plants thin out over these distances: the ground's own picture goes on without them. */
export const GROUND_PLANT_FADE = { start: 24, end: 44 } as const;
/** A weed nearer than this is drawn as its model, further off as pictures of it. */
export const WEED_SWAP = 9;
/** Sides of the squares whose clumps are made, culled and released as one: clumps of cards, and modelled stalks. */
export const CROP_TILE_METERS = 16;
export const STAND_TILE_METERS = 4;
/** Floats per clump: place and turn, size and lean, tint, and the soil's slope towards local +x and +z. */
export const CLUMP_ATTRIBUTES = { clumpPlace: 4, clumpShape: 4, clumpTint: 3, clumpSlope: 2 } as const;
export const CLUMP_FLOATS = Object.values(CLUMP_ATTRIBUTES).reduce((n, size) => n + size, 0);
/** Beside the camera the crop's side stands this far back from the strip's edge, among its outermost stalks. */
export const SIDE_PUSH = 0.14;
/** Room for a CROP_TILE_METERS square's weeds, and floats per plant: place and turn, height, lean and WEED_PLANTS number + tone. */
export const WEED_ROOM = 1024;
export const WEED_FLOATS = 8;
/** The canopy's surface lies this far under the tops of the ears. */
export const CANOPY_DEPTH = 0.15;
/** The picture of the crop's side reaches this far over the mean height, for the tallest ears. */
export const SIDE_RISE = 0.2;
