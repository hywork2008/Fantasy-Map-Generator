import * as THREE from "three";
import type { VectorLandUseClass } from "@/city-editor/types/vector/landUse";
import type { GroundCoverKind, GroundLook } from "@/city3d/three/groundCoverMaterials";
import { witheredColour } from "@/city3d/three/groundWinter";
import { dryMonth } from "@/city3d/three/japaneseFields";
import type { RoadSurfaceId } from "@/utils/roadSurface";
import { CASTLE_COURT_COLORS } from "../castleSurfaces";
import { ARABLE_ROLE, FURLONG_ROLES, MEADOW_ROLE, PADDY_ROLE, TRODDEN_ROLE, WILD_ROLE } from "../groundUseSurfaces";
import { YARD_COLOR } from "../plotSurfaces";
import type { VectorRenderSurface } from "../renderDataTypes";

/** What the open ground of a land is made of, sRGB: the mean colours of its grass and of its trodden earth. */
export interface GroundTones {
  grass: string;
  earth: string;
  /** The share of open, untended ground the grass covers. */
  growth: number;
}

/** The temperate colours are the means of the turf and the worn earth before the town walls (`groundMaterials`). */
export const GROUND_TONES: Readonly<Record<VectorLandUseClass, GroundTones>> = {
  temperate: { grass: "#969a5b", earth: "#ae9569", growth: 1 },
  boreal: { grass: "#8c955e", earth: "#a08c6c", growth: 0.9 },
  wetland: { grass: "#849258", earth: "#94835f", growth: 1 },
  moor: { grass: "#959862", earth: "#94835f", growth: 0.9 },
  steppe: { grass: "#b3a968", earth: "#bda375", growth: 0.75 },
  cold: { grass: "#a0a27c", earth: "#a5997f", growth: 0.65 },
  desert: { grass: "#a69d66", earth: "#c9ad7b", growth: 0.12 }
};

const PEBBLES = "#b9ad97",
  MARKET_STONE = "#b7a98c",
  QUAY_STONE = "#a49b88",
  YOUNG_CORN = "#8b945c";

/** The land's tones in the season; earth is damp and darker in the winter. */
export function seasonedTones(land: VectorLandUseClass, winter: number): GroundTones {
  const { grass, earth, growth } = GROUND_TONES[land],
    green = new THREE.Color(grass),
    [r, g, b] = witheredColour([green.r, green.g, green.b], winter);
  return {
    grass: `#${green.setRGB(r, g, b).getHexString()}`,
    earth: `#${new THREE.Color(earth).multiplyScalar(1 - 0.22 * winter).getHexString()}`,
    growth
  };
}

/** The plan's pale paving, as stones that feet and rain have darkened. */
const worn = (stone: string) =>
  `#${new THREE.Color(stone).multiplyScalar(0.66).lerp(new THREE.Color(QUAY_STONE), 0.4).getHexString()}`;

export interface SurfaceLook {
  kind: GroundCoverKind;
  look: GroundLook;
}

/** What a flat ground surface of the plan is drawn as in 3D; undefined for what is no ground, or drawn otherwise. */
export function groundLookOf(
  surface: Pick<VectorRenderSurface, "kind" | "id" | "featureKind" | "pieceRole" | "color">,
  land: VectorLandUseClass,
  winter: number,
  /** The northern month of a Japanese town's fields, which have a farming year of their own. */
  japaneseMonth?: number
): SurfaceLook | undefined {
  const { grass, earth, growth } = seasonedTones(land, winter),
    dry = land === "desert",
    /** Tended or sheltered ground is green in a dry land too, though less. */
    tended = dry ? 0.55 : 1,
    // The beds are cleared in the autumn; some kale and leeks stand on.
    crop = 1 - 0.85 * winter,
    soil = (turf: number, patches: number, more: Partial<GroundLook> = {}): SurfaceLook => ({
      kind: "soil",
      look: { earth, grass, turf, patches, ...more }
    }),
    paving = (stone: string, dirt: number, whole = false): SurfaceLook => ({
      kind: "paving",
      look: { earth: stone, grass: earth, turf: 0, patches: dirt, whole }
    }),
    path = () => soil(0.05, 0.35),
    lawn = () => soil(0.95 * tended, 0.3),
    rough = () => soil(0.85 * tended, 0.8),
    bed = () => soil(0, 0.2, { beds: 1, whole: true, crop }),
    garden = () => soil(0.6 * tended, 0.8, { beds: 0.4, crop }),
    court = () => soil(0.12, 0.6),
    dryField = (course: "winter" | "spring", month: number) => {
      const { rows, colour } = dryMonth(month, course);
      return soil(0.06, 0.4, { grass: colour, beds: 1, whole: true, crop: rows });
    },
    { kind, featureKind, pieceRole: role = "", color } = surface;
  if (kind === "access") return color === "#c7ae84" ? path() : undefined;
  if (kind === "junction") return path();
  if (kind === "region") return role === "town-ditch" ? soil(0.45 * growth, 0.9) : undefined;
  if (kind === "block")
    switch (role) {
      case "ground-cobble":
        return paving(worn(color), 0.75);
      case "ground-concrete":
        return paving(worn(color), 0.25, true);
      case "ground-packed-earth":
        return soil(0.2 * growth, 0.9);
      case "ground-earth-weeds":
        // The open middle of a Japanese block was its people's kitchen ground.
        return japaneseMonth ? soil(0.62 * growth, 0.9, { beds: 0.5, crop }) : soil(0.5 * growth, 1);
      default:
        return undefined;
    }
  if (kind !== "feature") return undefined;
  switch (featureKind) {
    case "farm":
      switch (role) {
        case "land-use-pasture":
          return soil(growth, 0.35);
        case WILD_ROLE:
          return soil(0.92 * growth, 0.8);
        case MEADOW_ROLE:
          return soil(growth, 0.3);
        case TRODDEN_ROLE:
          return soil(0.2, 0.8);
        case ARABLE_ROLE:
        case PADDY_ROLE:
          return soil(growth, 0.6);
        // The winter corn has come up by the frosts and stays low until the spring; the rest is stubble and plough.
        case FURLONG_ROLES.winter:
          if (japaneseMonth) return dryField("winter", japaneseMonth);
          return soil(0.1, 0.5, { grass: YOUNG_CORN, beds: 1, whole: true, crop: 0.5 });
        case FURLONG_ROLES.spring:
          if (japaneseMonth) return dryField("spring", japaneseMonth);
          return soil(0.12, 0.7, { beds: 1, whole: true, crop: 0.1 });
        // Rice stands through the summer; the stubble lies wet in the winter.
        case FURLONG_ROLES.paddy:
          return soil(0.1, 0.4, { grass: YOUNG_CORN, beds: 1, whole: true, crop: 0.9 * (1 - winter) });
        case FURLONG_ROLES.fallow:
          return soil(0.3, 0.9);
        case "ground":
          return soil(growth, 0.5);
        default:
          return undefined;
      }
    case "burgage":
      if (role === "mansion-yard") return soil(0.6 * tended, 0.9);
      return role === "yard"
        ? garden()
        : role === "venelle"
          ? soil(0, 0.4)
          : role === "plot-ditch"
            ? soil(0.25, 0.7)
            : undefined;
    case "temple":
      // The precinct, and the churchyard on it.
      return role === "ground" ? (surface.id.endsWith(":yard") ? lawn() : court()) : undefined;
    case "cemetery":
      return role === "ground" ? rough() : undefined;
    case "park":
      return role === "lawn" || role === "ground" ? lawn() : role === "walk" ? path() : undefined;
    case "landscape":
      switch (role) {
        case "park-lawn":
          return lawn();
        case "farm-plot":
          return bed();
        case "cemetery-ground":
          // Graves on barren gravel have their own colour in the plan.
          return color === "#c7c2ae" ? soil(0.05, 0.6, { earth: PEBBLES }) : rough();
        case "park-path":
        case "cemetery-access":
          return path();
        default:
          return undefined;
      }
    case "monastery":
      switch (role) {
        case "ground":
          return soil(0.45 * tended, 0.9);
        case "garth":
          return lawn();
        case "yard":
          return court();
        case "garden":
          return surface.id.includes(":bed:") ? bed() : soil(0.7 * tended, 0.6);
        case "cemetery":
          return rough();
        default:
          return undefined;
      }
    case "castle":
      return role === "ground" || role === "gate-work-court" ? court() : undefined;
    case "stockade":
    case "palace":
      return role === "ground" ? court() : undefined;
    case "market":
      // Between the stalls the stones are swept by feet.
      return role === "ground" ? paving(MARKET_STONE, surface.id.includes(":aisle:") ? 0.3 : 0.8) : undefined;
    case "harbor":
      return ["ground", "quay", "loading-yard", "cargo-frontage"].includes(role)
        ? paving(QUAY_STONE, 0.6)
        : role === "harbor-access"
          ? path()
          : undefined;
    case "guild":
      switch (role) {
        case "bleachingField":
          return lawn();
        case "stoneYard":
          return soil(0.05, 0.5, { earth: PEBBLES });
        case "timberYard":
        case "sandYard":
        case "smithyYard":
          return court();
        default:
          return undefined;
      }
    case "inn":
      return role === "inn-yard" ? court() : undefined;
    case "commerce":
      return role === "livestockPen" ? soil(0.3, 0.9) : undefined;
    case "well":
      return role === "access" ? path() : undefined;
    case "leper-hospital":
      return role === "leper-hospital-yard" ? court() : undefined;
    case "windmill":
      if (role === "windmill-yard-way") return path();
      return role === "windmill-yard" ? lawn() : role.endsWith("-mound") ? soil(0.8 * growth, 0.8) : undefined;
    case "gallows":
      return role.endsWith("-mound") ? soil(0.8 * growth, 0.8) : undefined;
    case "bastion":
      return role === "glacis" || role === "ground"
        ? soil(growth, 0.4)
        : role === "covered-way"
          ? path()
          : role === "ditch-bed" || role === "ditch-bank"
            ? soil(0.45 * growth, 0.9)
            : undefined;
    default:
      return undefined;
  }
}

/** The bed of a drained paddy: dark, damp mud with the stubble of its rice. */
export function paddyBedLook(land: VectorLandUseClass, winter: number): GroundLook {
  const mud = new THREE.Color(seasonedTones(land, winter).earth).multiplyScalar(0.72);
  return {
    earth: `#${mud.getHexString()}`,
    grass: "#b88f70",
    turf: 0.12,
    patches: 0.5,
    beds: 1,
    whole: true,
    crop: 0.3
  };
}

/** The banks between the paddies: mown grass, worn along the top. */
export function paddyBankLook(land: VectorLandUseClass, winter: number): GroundLook {
  const { grass, earth } = seasonedTones(land, winter);
  return { earth, grass, turf: 0.8, patches: 0.6 };
}

/** An earth bank: rough grass over its sides, the earth showing where it is trodden and washed. */
export function bankLook(land: VectorLandUseClass, winter: number): GroundLook {
  const { grass, earth, growth } = seasonedTones(land, winter);
  return { earth, grass, turf: 0.8 * growth, patches: 0.9 };
}

/** The top of a terrace on relief, by the colour it is given; undefined for stone. */
export function capLookOf(color: string, land: VectorLandUseClass, winter: number): SurfaceLook | undefined {
  const as = (featureKind: string, pieceRole: string) =>
    groundLookOf({ kind: "feature", id: "", featureKind, pieceRole, color }, land, winter);
  if (color === YARD_COLOR) return as("burgage", "yard");
  if (Object.values<string>(CASTLE_COURT_COLORS).includes(color)) return as("castle", "ground");
  return undefined;
}

/** A road's wearing course in its own colour; undefined for one of logs. */
export function roadLook(surface: RoadSurfaceId, color: string, land: VectorLandUseClass, winter: number) {
  const { grass, earth } = seasonedTones(land, winter),
    look = (kind: GroundCoverKind, turf: number, patches: number): SurfaceLook => ({
      kind,
      look: { earth: color, grass: kind === "soil" ? grass : earth, turf, patches }
    });
  switch (surface) {
    case "track":
      return look("soil", 0.22, 0.9);
    case "earth":
      return look("soil", 0.05, 0.5);
    case "gravel":
    case "macadam":
      return look("soil", 0, 0);
    case "setts":
    case "flags":
      return look("paving", 0, 0.5);
    default:
      return undefined;
  }
}

/** The land under all else. */
export const turfLook = (land: VectorLandUseClass, winter: number): GroundLook => {
  const { grass, earth, growth } = seasonedTones(land, winter);
  return { earth, grass, turf: 0.95 * growth, patches: 0.7 };
};

/** The trodden, weedy earth of the town between its streets and its blocks. */
export const townEarthLook = (land: VectorLandUseClass, winter: number): GroundLook => {
  const { grass, earth, growth } = seasonedTones(land, winter);
  return { earth, grass, turf: 0.45 * growth, patches: 1 };
};
