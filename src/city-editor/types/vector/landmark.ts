import type { Id, Point } from "@/city-editor/types/primitives";

export interface Windmill {
  id: Id;
  kind: "post" | "tower";
  name: string;
  center: Point;
  /** Mound (post mill) or tower (tower mill) radius. */
  baseRadius: number;
  /** Direction the sails face (radians, CCW from +X / east); one prevailing wind for the whole town. */
  facing: number;
  /** Angle of the first sail in the sail plane. */
  sailAngle: number;
  sailLength: number;
  /** The yard between the mill and the road or the river its grain comes by, the side on the road or the water first
   * (meshless; absent in towns saved before it: the ground under the sails alone). */
  yard?: Point[];
  /** The cart way from a road to a mill that does not stand on one: from the road's edge to the mill's middle. */
  way?: Point[];
}

export interface Gallows {
  id: Id;
  name: string;
  center: Point;
  moundRadius: number;
  pillars: Point[];
  path: Point[];
  /** The untended grass it stands on, the side on the road first (meshless; absent in towns saved before it: the mound
   * alone). */
  yard?: Point[];
  /** The rough common round the yard as far as the road, before roads, water and the town are taken out of it. */
  common?: Point[];
}

/** A leper hospital by a road out of the town: its walled yard, the gate to the road. */
export interface LeperHospital {
  id: Id;
  name: string;
  center: Point;
  /** The turn that faces its gate to the road, radians counter-clockwise; 0 looks south. */
  angle: number;
}

/** Free-standing landmarks beyond the town, by the mesh editor's aerial-landmark rules (P6f). */
export interface VectorOpenLandmarks {
  windmills: Windmill[];
  gallows: Gallows[];
  leperHospitals?: LeperHospital[];
}
