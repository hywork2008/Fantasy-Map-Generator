import { type FortFacilityPart, fortFacilityPart } from "./fortFacilityManifest";
import plansJson from "./showCastlePlans.json";

/**
 * The show castles: seats built or rebuilt for pleasure and display from the sixteenth century on, each one Blender-built
 * part (docs/plan/ce-meshless-show-castles.md). A placement whose `modelId` is `show-castle:<id>` is drawn as one.
 *
 * A model's origin lies on the ground of its court (Chenonceau's on its river), its front looks to +z.
 */
export interface ShowCastle {
  id: string;
  name: string;
  /** Who had it built and when, for the plan's note and the viewer. */
  built: string;
  /** The way in, (x, z) metres before its front. */
  gate: readonly [number, number];
  /** It stands in a river, so it is not offered for free land. */
  overWater?: true;
}

interface PlanPolygon {
  outer: [number, number][];
  holes: [number, number][][];
}

const PREFIX = "show-castle:";

export const SHOW_CASTLES: readonly ShowCastle[] = [
  {
    id: "neuschwanstein",
    name: "Neuschwanstein",
    built: "Built for Ludwig II of Bavaria, 1869–1886",
    gate: [0.5, 83.5]
  },
  {
    id: "hohenzollern",
    name: "Hohenzollern",
    built: "Rebuilt for Frederick William IV of Prussia, 1850–1867",
    gate: [-3, 57]
  },
  { id: "chambord", name: "Chambord", built: "Hunting lodge of Francis I of France, from 1519", gate: [0, 78] },
  {
    id: "chenonceau",
    name: "Chenonceau",
    built: "Built for Thomas Bohier from 1513, gallery of Catherine de' Medici 1576",
    gate: [0, 36],
    overWater: true
  },
  {
    id: "culzean",
    name: "Culzean",
    built: "Remade by Robert Adam for the Earl of Cassillis, 1777–1792",
    gate: [0, 2]
  },
  { id: "bojnice", name: "Bojnice", built: "Rebuilt for Count János Pálffy, 1889–1910", gate: [21, 52] }
];

const plans = plansJson as unknown as Record<string, PlanPolygon[]>;

export const showCastleModelId = (id: string) => `${PREFIX}${id}`;

/** The castle a model id names, or undefined for any other model. */
export function showCastleOf(modelId: string): ShowCastle | undefined {
  if (!modelId.startsWith(PREFIX)) return undefined;
  const id = modelId.slice(PREFIX.length);
  return SHOW_CASTLES.find(castle => castle.id === id);
}

export function showCastlePart(castle: ShowCastle): FortFacilityPart {
  return fortFacilityPart(`show.${castle.id}`)!;
}

/** The ground it covers, its courts as holes: [east, north] metres of a castle whose front looks south. */
export function showCastlePlan(castle: ShowCastle): PlanPolygon[] {
  const flip = (ring: [number, number][]) => ring.map(([x, z]): [number, number] => [x, z === 0 ? 0 : -z]).reverse();
  return plans[`show.${castle.id}`].map(({ outer, holes }) => ({ outer: flip(outer), holes: holes.map(flip) }));
}

/** From its court's ground to its highest point. */
export const showCastleHeight = (castle: ShowCastle) => showCastlePart(castle).bounds.max[1];
