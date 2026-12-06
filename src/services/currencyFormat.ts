import { mapSetting } from "@/simulation/mapOptions";
import { formatCoinage } from "@/utils/unitUtils";

/**
 * Display-only currency formatting — never use for CSV/data exports; write the
 * raw numeric value instead. Existing callers retain their API while following
 * the live denomination settings.
 */
export function formatPrice(value: number): string {
  return formatCoinage(value, {
    goldToSilverRate: mapSetting("goldToSilverRate"),
    silverToCopperRate: mapSetting("silverToCopperRate")
  });
}
