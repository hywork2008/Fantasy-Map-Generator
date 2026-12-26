import { cropHash } from "./cropFieldPlan";
import { SPRING_CROPS, type SpringCrop } from "./cropPeriod";

/**
 * What stands on the spring field, strip by strip. Its holders sowed barley, oats and pulse side by side; how much of
 * each is an assumption (docs/plan/ce-meshless-crop-fields.md §2), as is the length of a run under one crop.
 */
export const SPRING_SHARES: Readonly<Record<SpringCrop, number>> = { barley: 0.45, oats: 0.35, beans: 0.2 };
/** A holding's neighbouring strips under one crop. */
const RUN_STRIPS = 2;

/** The bundle's name and the strip's place in it decide, so the same city always grows the same crops. */
export function springCropOf(furlong: string, strip: number): SpringCrop {
  let name = 0;
  for (let i = 0; i < furlong.length; i++) name = (Math.imul(name, 31) + furlong.charCodeAt(i)) | 0;
  // Runs start at another strip in every bundle.
  let rest = cropHash(name, Math.floor((strip + (name & 1)) / RUN_STRIPS), 60);
  for (const crop of SPRING_CROPS) {
    rest -= SPRING_SHARES[crop];
    if (rest < 0) return crop;
  }
  return "barley";
}

/** How far weeds have come up again on a strip of the fallow, 0..1: freshly stirred, some weeks later, or let go. */
export function fallowGreenness(strip: number): number {
  const draw = cropHash(strip, 0, 61);
  return draw < 0.45 ? 0.12 : draw < 0.8 ? 0.5 : 1;
}
