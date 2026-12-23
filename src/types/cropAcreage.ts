/** Climate bands of docs/plan/crop-acreage-shares.md §4.1.1, close to the Köppen boundaries. */
export type CropClimateBand =
  | "polar"
  | "arid"
  | "tropical"
  | "mediterranean"
  | "humidSubtropical"
  | "boreal"
  | "continental"
  | "temperateWarm"
  | "temperateCool"
  | "wetMaritime";

/** Shares of the sown area, by crop good name. Each row sums to 100. */
export type AcreageTable = Readonly<Record<string, number>>;

export type AcreageByBand = Readonly<Partial<Record<CropClimateBand, AcreageTable>>>;
