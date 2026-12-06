import type { Id, Point } from "@/city-editor/types/document";

/** A watermill on a river bank (P9g-4), as the mesh editor's watermill planner lays it (`buildWatermillPlan`). */
export interface VectorWatermill {
  id: Id;
  riverId: Id;
  kind: "gristmill" | "fulling" | "forge";
  name: string;
  bankSide: "left" | "right";
  millhousePolygon: Point[];
  millhouseRidge: [Point, Point];
  riverSideRoof: Point[];
  landSideRoof: Point[];
  wheel: { center: Point; radius: number; width: number; angleRad: number; bladeCount: number };
  weir?: { points: Point[]; crestWidth: number; foamPoints: Point[] };
  wakePolyline: Point[];
  isBridgeMill?: boolean;
}
