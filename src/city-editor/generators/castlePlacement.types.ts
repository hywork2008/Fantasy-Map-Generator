import type { Mesh } from "@/city-editor/types/document";
import type { Id } from "@/city-editor/types/primitives";

export interface CastleSite {
  seed: string;
  mesh: Mesh;
  faceId: Id;
  position: "edge" | "central";
  relationship: "integrated" | "detached";
  form: "keep-bailey" | "courtyard";
  style?: import("@/city-editor/types/contracts/castlePatterns").CastleStyle;
}
