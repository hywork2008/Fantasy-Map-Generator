import { simEvents } from "@/simulation/events";

export const ECONOMY_EXTENSION_ID = "economy";

/** Goods placement or production changed; `detail.webgl` also asks for a WebGL redraw. */
export const ECONOMY_GOODS_CHANGED_EVENT = "fmg:economy-goods-changed";

/** The "Preparing economy" map-ready task finished for a new map. */
export const ECONOMY_INITIALIZED_EVENT = "fmg:economy-initialized";

export function notifyEconomyGoodsChanged(webgl: boolean): void {
  simEvents.dispatchEvent(new CustomEvent(ECONOMY_GOODS_CHANGED_EVENT, { detail: { webgl } }));
}

/** Listens on the simulation's event target until the extension is removed. */
export type Listen = (type: string, listener: (event: Event) => void) => void;
