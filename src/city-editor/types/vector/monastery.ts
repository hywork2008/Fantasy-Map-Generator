import type { Id, Point } from "@/city-editor/types/document";
import type { ReligiousHouse } from "@/data/civilizationTraditions";

export type MonasteryKind = ReligiousHouse;

/**
 * The faith a religious house is built for, as its 3D look will follow it (docs/plan/ce-meshless-burg-group-generation.md
 * D4): an abbey, friary or Orthodox monastery of its own tradition, or a courtyard of cells on the Orthodox plan for a
 * faith or period without one — a classical sanctuary, a Protestant college, an Islamic khanqah, a Dharmic or East Asian
 * temple monastery, a folk shrine. Absent: the house's own tradition (the town's religious houses).
 */
export type MonasteryProfile =
  | "latin"
  | "orthodox"
  | "protestant"
  | "classical"
  | "islamic"
  | "dharmic"
  | "eastAsian"
  | "folk";

/** What a building of a monastery's outer court (*curia*) is for (plan §5.2.2 (b)). */
export type CuriaUse = "lay-dormitory" | "hospitium" | "infirmary";

export interface PrecinctBuilding {
  polygon: Point[];
  /** Roof ridge; absent for flat or round roofs. */
  ridge?: [Point, Point];
  role: "church" | "apse" | "crossing-tower" | "range" | "gatehouse" | "bell-tower" | "dome";
  /** A building of the outer court and what it houses; the town's religious houses have none. */
  use?: CuriaUse;
}

export interface PrecinctCourt {
  polygon: Point[];
  kind: "garth" | "yard" | "garden" | "cemetery";
}

export interface Monastery {
  id: Id;
  kind: MonasteryKind;
  name: string;
  /** The faith it is built for, where it stands as a settlement of its own (plan D4). */
  profile?: MonasteryProfile;
  /** Voronoi block the precinct sits in. */
  faceId: Id;
  /** Closed ring of the precinct; houses, alleys and fields are cleared from it. */
  precinct: Point[];
  /** Open wall line; the gap between its ends is the gate. */
  wall: Point[];
  gate: Point;
  buildings: PrecinctBuilding[];
  courts: PrecinctCourt[];
  /** Roofed cloister walk as a ring (outer) around the garth. */
  walk?: { outer: Point[]; garth: Point[] };
  beds: Point[][];
  trees: Array<{ at: Point; radius: number }>;
  well?: Point;
}
