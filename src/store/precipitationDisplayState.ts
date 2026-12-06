import { precipitationDisplayStore } from "@/state/precipitationDisplayStore";
import { bindStore } from "./bindStore";

/** React binding of the vanilla store read by the precipitation renderers. */
export const usePrecipitationDisplayState = bindStore(precipitationDisplayStore);
