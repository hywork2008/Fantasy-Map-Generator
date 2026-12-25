import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";

export const WET_TANNERY_MODEL = "trade-workshop.dedicated-wet-tannery";
/** A wet tannery stands only in the tanners' row on the river bank. */
export const isWetTannery = (r: BVFacilityRequest) => r.asset.bvModel?.id === WET_TANNERY_MODEL;
