import type { Id, Point } from "@/city-editor/types/primitives";

export interface InfillLane {
  kind?: "farm-track" | "headland";
  faceId: Id;
  points: Point[];
  widthMeters: number;
}
