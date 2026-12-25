import { octagon } from "@/city-editor/generators/ferryLanding";
import { defenseAccessSurface } from "@/city-editor/generators/vector/defense";
import { FERRY_JETTY, ferryJetties } from "@/city-editor/generators/vector/ferry";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorFerry } from "@/city-editor/types/vector/ferry";
import type { VectorRenderSurface } from "./renderDataTypes";

/** A ferry as the mesh editor draws it: its two crossings and towpaths, plank jetties and landing stages. */
export function vectorFerrySurfaces(f: VectorFerry): VectorRenderSurface[] {
  const surface = (
    id: string,
    pieceRole: string,
    polygons: VectorRenderSurface["polygons"],
    color: string,
    elevationMeters: number,
    heightMeters = 0
  ): VectorRenderSurface => ({
    id: `${f.id}:${id}`,
    kind: "feature",
    featureKind: "ferry",
    pieceRole,
    polygons,
    color,
    elevationMeters,
    heightMeters
  });
  const landings = f.farInFrame ? [f.landing, f.farLanding] : [f.landing];
  return [
    surface("outbound", "ferry-route", defenseAccessSurface(f.outbound, 1.5), "#c8beaa", 0.03),
    surface("inbound", "ferry-route", defenseAccessSurface(f.inbound, 1.5), "#c8beaa", 0.03),
    ...(f.farInFrame ? [f.townTow, f.farTow] : [f.townTow]).map((t, i) =>
      surface(
        `tow:${i}`,
        "ferry-tow",
        Math.hypot(t[1][0] - t[0][0], t[1][1] - t[0][1]) >= 0.5 ? defenseAccessSurface(t, 1) : [],
        "#c8beaa",
        0.04
      )
    ),
    // One surface per landing's jetty: the 3D draws each as the mesh editor's timber pier (P9g-3).
    ...ferryJetties(f).map((jetty, i) => surface(`jetty:${i}`, "pier", [jetty], "#8a7356", 0.05, 0.15)),
    ...landings.map((p, i) =>
      surface(`landing:${i}`, "ferry-landing", [{ outer: octagon(p, 5), holes: [] }], "#c8beaa", 0.06, 0.05)
    )
  ].filter(s => s.polygons.length);
}

/** The ferry's jetties as timber piers for the 3D, as the harbour's piers are drawn. */
export function vectorFerryPiers(f: VectorFerry): { id: string; deck: Point[]; depth: number }[] {
  return ferryJetties(f).flatMap((jetty, i) =>
    jetty.outer.length === 4 ? [{ id: `${f.id}:jetty:${i}`, deck: jetty.outer, depth: FERRY_JETTY_DEPTH_METERS }] : []
  );
}

/** Water under a ferry jetty: enough for the boat to come alongside. */
const FERRY_JETTY_DEPTH_METERS = 1.5;

/** The ferry boat a crossing keeps: a hand-hauled rope ferry over a narrow river, a reaction ferry (swung on its
 * cable by the current) over a wider one, a rowed ferry boat over the widest. */
export type VectorFerryBoatKind = "rope" | "reaction" | "rowed";

/** The ferry's boat, moored at the end of its town jetty with its bow toward the far bank. */
export function vectorFerryBoat(f: VectorFerry): {
  id: string;
  kind: VectorFerryBoatKind;
  point: Point;
  across: Point;
} {
  const width = Math.hypot(f.farLanding[0] - f.landing[0], f.farLanding[1] - f.landing[1]),
    kind: VectorFerryBoatKind =
      width <= ROPE_FERRY_MAX_METERS ? "rope" : width <= REACTION_FERRY_MAX_METERS ? "reaction" : "rowed",
    side: Point = [-f.across[1], f.across[0]],
    reach = FERRY_JETTY.lengthMeters * 0.6;
  return {
    id: `${f.id}:boat`,
    kind,
    // Alongside the jetty, off its downstream side.
    point: [f.landing[0] + f.across[0] * reach + side[0] * 4, f.landing[1] + f.across[1] * reach + side[1] * 4],
    across: f.across
  };
}

/** A cable spans at most this far by hand; a reaction ferry's cable this far. */
const ROPE_FERRY_MAX_METERS = 120;
const REACTION_FERRY_MAX_METERS = 400;
