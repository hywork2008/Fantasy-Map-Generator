import {
  caravanseraiLandM2,
  compoundSupportDwellings,
  compoundSupportPopulation,
  monasteryLandM2,
  tradingPostLandM2
} from "@/city-editor/generators/vector/compound/support";
import {
  castleSizeArea,
  EXPECTED_CASTLE_QUARTERS,
  expectedBastionedCastle,
  garrisonCastleSize
} from "@/city-editor/generators/vector/generation/castleProfile";
import { vectorCivicLayout } from "@/city-editor/generators/vector/generation/civic";
import { vectorCrossTown } from "@/city-editor/generators/vector/generation/civicFurniture";
import { fortTargetPrecinctArea } from "@/city-editor/generators/vector/generation/fortCurtain";
import { chosenHousingCulture, townProfileFor } from "@/city-editor/generators/vector/generation/housingCulture";
import { parishChurchCount, parishChurchPlot } from "@/city-editor/generators/vector/generation/parishChurches";
import {
  MESHLESS_SITE_RIM_METERS,
  meshlessSiteFillScale
} from "@/city-editor/generators/vector/generation/urbanSizing";
import {
  isVectorWallShape,
  vectorBastionCount,
  vectorWallAreaShare
} from "@/city-editor/generators/vector/generation/wallShape";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { EditorTown } from "./town";

/** Housing land lost per square metre of civic precinct, counting its setbacks and fronting streets. */
export const CIVIC_LAND_FACTOR = 1.5;

/** Land a fort's camp takes a person (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 4): a 24-man
 * barrack of 18 × 8 m, its yard and its frontage on the road come to about 25 m² a man. Only a castle whose size the
 * user fixed keeps a camp (docs/plan/ce-meshless-fort-structure-and-relief.md §6.2): one sized to its garrison houses
 * them all within its curtain. */
const FORT_CAMP_LAND_M2_PER_PERSON = 25;

/** The land block a religious house takes: its precinct (about 4,000–5,600 m²) with its street verges. */
export const MONASTERY_BLOCK_M2 = 5500;

/** The share of a walled town's castle land that lies inside the town. */
export const CASTLE_LAND_INSIDE_SHARE = 0.7;

/** The land a town's people, castle, churches and wall take, which its site is sized for. */
export type LandNeeds = ReturnType<typeof landNeeds>;
export function landNeeds(town: EditorTown) {
  const { settings, seed, compound, period, civicOptions, wall, fort, parishTown } = town;
  // A fort's people live in its castle and a few huts before its gate (docs/plan/ce-meshless-burg-group-generation.md
  // §5.2.1): the site is sized for the huts as houses and for the castle's precinct. A castle left to the generator
  // grows its curtain to quarter its whole garrison (docs/plan/ce-meshless-fort-structure-and-relief.md §3.2, §6.1),
  // so it takes no camp land; one whose size the user fixed keeps the camp of those it is not expected to quarter
  // (§6.2). A fort has no plaza, no parish church and no town facilities: its chapel is the castle's.
  // A monastery's, caravanserai's or trading post's people live in its precinct and outer court, its hans and
  // corrals, or its palisaded court and seasonal camp, and a few huts (§5.2.2–§5.2.4): the site is sized for those huts
  // and the compound's land, with no plaza, parish church, churchyard or town facilities.
  const housed = (population: number) =>
      compound ? compoundSupportPopulation(population, compoundSupportDwellings(compound, population)) : population,
    garrison = fort ? wall.castle?.garrison : undefined,
    fixedCastleSize = wall.castle?.size && wall.castle.size !== "auto" ? wall.castle.size : undefined,
    castleSize = garrison !== undefined ? (fixedCastleSize ?? garrisonCastleSize(garrison)) : undefined,
    fortPrecinctM2 =
      fort && garrison !== undefined && !fixedCastleSize
        ? fortTargetPrecinctArea(garrison, {
            moat: !!wall.castle?.moat,
            bastioned: expectedBastionedCastle({ ...wall, seed }, period, settings.descriptor?.civilization)
          })
        : 0,
    castleM2 =
      castleSize && garrison !== undefined
        ? fixedCastleSize
          ? castleSizeArea(castleSize) +
            Math.max(0, garrison - EXPECTED_CASTLE_QUARTERS[castleSize]) * FORT_CAMP_LAND_M2_PER_PERSON
          : Math.max(castleSizeArea(castleSize), fortPrecinctM2)
        : compound && compound !== "fort" && settings.population
          ? { monastery: monasteryLandM2, caravanserai: caravanseraiLandM2, trading_post: tradingPostLandM2 }[compound](
              settings.population.targetPopulation
            )
          : 0,
    facilityLand = (land: number) => (compound ? 0 : land);
  // The fort's castle stands beside the meeting of its roads (`reserveVectorCastle`'s central sites start 0.6 of its
  // side out): the site reaches past its far corner.
  const castleReach = Math.sqrt(castleM2) * (0.6 + Math.SQRT1_2) + MESHLESS_SITE_RIM_METERS;
  /** The housing land its lesser churches take. */
  const parishM2 = (at: BurgSiteDescriptor | undefined) => {
    const crossTown = vectorCrossTown({
      context: { historicalPeriod: period, requestedSettings: settings },
      site: at && { descriptor: at }
    } as unknown as VectorCityDocument);
    if (!parishTown || !settings.population || !civicOptions.temple || !crossTown) return 0;
    const plot = parishChurchPlot(),
      profile = townProfileFor(period, chosenHousingCulture(settings), at, seed, settings);
    return (
      parishChurchCount(settings.population.targetPopulation, profile, seed) *
      plot.length *
      plot.width *
      CIVIC_LAND_FACTOR
    );
  };
  // A bastioned wall left to the generator takes as many bastions as its size needs, and the count sets the share
  // of the wall the bastions take: resolved on the site's radius (`fitBastions`), as the pipeline will.
  const autoBastions = wall.wall === "bastioned" && wall.wallSides === undefined;
  let sides = autoBastions ? vectorBastionCount(seed, 0) : wall.wallSides;
  const wallShare = () => (isVectorWallShape(wall.wall) ? vectorWallAreaShare(seed, wall.wall, sides) : 1),
    walledScale = (dwellings: number) =>
      wall.wall === "none" ? 1 : meshlessSiteFillScale(dwellings) * (1 / Math.sqrt(wallShare()));
  /** Settle the bastion count on the radius `radius` gives for it; the count only grows, so it ends. */
  const fitBastions = (radius: () => number) => {
    if (!autoBastions) return radius();
    for (;;) {
      const r = radius(),
        n = Math.max(sides!, vectorBastionCount(seed, r));
      if (n === sides) return r;
      sides = n;
    }
  };
  /** The housing land the civic centre takes on a site laid without it, as on the native site (P9d). */
  const civicM2 = () =>
    settings.population
      ? vectorCivicLayout(housed(settings.population.targetPopulation), civicOptions).areaM2 * CIVIC_LAND_FACTOR +
        parishM2(settings.descriptor)
      : 0;
  return { housed, castleM2, castleReach, facilityLand, parishM2, wallShare, walledScale, fitBastions, civicM2 };
}
