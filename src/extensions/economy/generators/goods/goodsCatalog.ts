import type { GoodData } from "../goodsGeneratorTypes";
import { CATALOG_SLICE_1 } from "./catalogSlice1";
import { CATALOG_SLICE_2 } from "./catalogSlice2";
import { CATALOG_SLICE_3 } from "./catalogSlice3";
import { CATALOG_SLICE_4 } from "./catalogSlice4";

// Order is preserved verbatim across all slices to keep default Good IDs stable.
// Append new goods to the end of `catalogSlice4.ts`.
export const GOODS_DATA: GoodData[] = [...CATALOG_SLICE_1, ...CATALOG_SLICE_2, ...CATALOG_SLICE_3, ...CATALOG_SLICE_4];
