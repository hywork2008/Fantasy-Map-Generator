import { placementFootprint, placementHeight } from "@/buildings/placementModels";
import { bvFacilityAsset } from "@/city-editor/generators/bvFacilityAsset";
import { CASTLE_FEATURE_ID, vectorCastleQuarters } from "@/city-editor/generators/vector/generation/castle";
import type { LandmarkAsset } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorUrbanCompoundEntry } from "@/city-editor/types/vector/urban";
import type { VectorCompoundContext, VectorCompoundPlan } from "./pipeline";
import { campGround, placeInCamp } from "./siting";
import { compoundAsset, compoundSupportDistrict, placeSupportHuts } from "./supportHuts";

/** Floor a soldier sleeps on in his barracks (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 3). */
export const BARRACKS_M2_PER_SOLDIER = 12;
/** The camp's barrack (`citadel-barracks`, 18 × 8 m on two storeys) and a soldiers' tent (plan §5.2.1 (b), step 4). */
export const CAMP_BARRACKS_CAPACITY = 24;
export const CAMP_TENT_CAPACITY = 8;
/** The camp's barrack model, the castle kit's garrison range as MV shows it (`46-citadel-and-lodgingModels.ts`). */
const BARRACKS_MODEL_ID = "citadel-barracks";

/** The people a castle quarters (plan §5.2.1 (b), step 3): its quarters' floor at 12 m² a soldier. */
export function vectorCastleCapacity(doc: VectorCityDocument): number | undefined {
  const quarters = vectorCastleQuarters(doc);
  return quarters && Math.floor((quarters.areaM2 * quarters.storeys) / BARRACKS_M2_PER_SOLDIER);
}

/** The camp's barrack on its own envelope, its door in the middle of a long side, clear of its neighbours by 3 m. The
 * MV garrison range is not in CE's placement catalogue yet (plan G5): until it is, the barrack is its 18 × 8 m massing. */
function barracksAsset(): LandmarkAsset {
  const footprint = placementFootprint(BARRACKS_MODEL_ID, "low"),
    height = placementHeight(BARRACKS_MODEL_ID, "low");
  if (!footprint || !height) return compoundAsset("compound-facility.barracks", "Camp barracks", 18, 8, 9, 3, 2);
  const asset = bvFacilityAsset(BARRACKS_MODEL_ID, [
      {
        id: "main",
        position: [footprint.centerX, 0, footprint.centerZ + footprint.halfZ],
        normalXZ: [0, 1],
        clearWidth: 2
      }
    ]),
    margin = 3,
    w = footprint.halfX + margin,
    d = footprint.halfZ + margin;
  return {
    ...asset,
    minimumSite: [
      {
        outer: [
          [-w, -d],
          [w, -d],
          [w, d],
          [-w, d]
        ],
        holes: []
      }
    ]
  };
}
/** A soldiers' tent, drawn as its massing until the camp's tent model stands in MV (plan G5). */
const TENT = compoundAsset("compound-facility.tent", "Soldiers' tent", 6, 4, 3, 1.5, 1.5);

/**
 * A fort (plan §5.2.1): the skeleton's castle quarters what its buildings hold, a camp of barracks and tents beside the
 * roads houses the rest of the garrison, and a few huts stand before its gate. No street blocks, houses, plaza, parish
 * church or town facilities: those are never laid out. People neither the castle nor the camp could take stay unplaced
 * (`compound-capacity`).
 */
export function planVectorFort(doc: VectorCityDocument, context: VectorCompoundContext): VectorCompoundPlan {
  const castle = doc.environment?.features[CASTLE_FEATURE_ID],
    // The camp and the huts stand by the castle's gate, or by the meeting of the roads without a castle.
    gate: Point = castle?.entrance ?? doc.site!.center,
    entries: VectorUrbanCompoundEntry[] = [],
    reasons: string[] = [];
  let left = context.coreTargetPopulation;
  // Step 3: the castle quarters what its laid-out barracks, ranges and halls hold.
  const capacity = castle ? (vectorCastleCapacity(doc) ?? 0) : 0;
  if (castle) {
    const housed = Math.min(left, capacity);
    entries.push({ id: CASTLE_FEATURE_ID, role: "castle", capacity, housed });
    left -= housed;
  } else reasons.push("fort-castle-unplaced");
  // Step 4: the camp, a barrack for every two dozen and a tent for the last few; camp streets are laid into the land
  // beside the roads while it wants more frontage than the roads give.
  const placementIds: string[] = [],
    barracks = barracksAsset(),
    ground = campGround(doc, gate);
  for (let n = 0; left > 0; n++) {
    const placed = placeInCamp(doc, context.settings, ground, [
      ...(left > CAMP_TENT_CAPACITY ? [{ id: `compound:camp:barracks:${n}`, asset: barracks }] : []),
      { id: `compound:camp:tent:${n}`, asset: TENT }
    ]);
    if (!placed) break;
    const room = placed.id.includes(":barracks:") ? CAMP_BARRACKS_CAPACITY : CAMP_TENT_CAPACITY,
      housed = Math.min(left, room);
    entries.push({ id: placed.id, role: "camp", capacity: room, housed });
    placementIds.push(placed.id);
    left -= housed;
  }
  // The support huts before the gate (plan §4.0 (2) 4).
  const huts = placeSupportHuts(doc, context.settings, context.supportDwellings, gate, ground.land);
  if (left > 0) reasons.push("compound-camp-room");
  return {
    placementIds: [...placementIds, ...huts],
    pathIds: ground.streets,
    entries,
    districts: [compoundSupportDistrict(doc)],
    reasons
  };
}
