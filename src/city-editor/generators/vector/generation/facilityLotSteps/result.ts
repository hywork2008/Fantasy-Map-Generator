export interface UnplacedFacility {
  id: string;
  reason: "space" | "district" | "river" | "frame" | "plot";
}

export interface FacilityLotResult {
  placed: string[];
  unplaced: UnplacedFacility[];
  /** Street blocks a facility stands in; they stay recorded even when they hold no house. */
  cells: Set<string>;
}
