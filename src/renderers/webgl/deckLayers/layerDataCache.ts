import type {
  DeckBurgIconSymbol,
  DeckCellPolygon,
  DeckEmblemIcon,
  DeckFrontierFortSymbol,
  DeckIcePolygon,
  DeckLabelSymbol,
  DeckLandCellGeometry,
  DeckLandMaskPolygon,
  DeckMarkerSymbol,
  DeckMilitaryBoxPolygon,
  DeckMilitaryRegimentSymbol,
  DeckPath,
  DeckPrecipitationSymbol,
  DeckRiverPolygon,
  DeckSeaCurrentPolygon
} from "../adapters/deckDataAdapters";

type CachedDeckData =
  | DeckBurgIconSymbol[]
  | DeckCellPolygon[]
  | DeckEmblemIcon[]
  | DeckFrontierFortSymbol[]
  | DeckIcePolygon[]
  | DeckLabelSymbol[]
  | DeckLandCellGeometry[]
  | DeckLandMaskPolygon[]
  | DeckMarkerSymbol[]
  | DeckMilitaryBoxPolygon[]
  | DeckMilitaryRegimentSymbol[]
  | DeckPath[]
  | DeckPrecipitationSymbol[]
  | DeckRiverPolygon[]
  | DeckSeaCurrentPolygon[];

interface CachedDeckDataEntry<T extends CachedDeckData> {
  signature: string;
  data: T;
}

/** The only store of layer data. */
const deckLayerDataCache = new Map<string, CachedDeckDataEntry<CachedDeckData>>();

/** An unchanged signature returns the same array, so deck.gl does not upload the layer again. */
export function getCachedDeckData<T extends CachedDeckData>(key: string, signature: string, build: () => T): T {
  const cached = deckLayerDataCache.get(key);
  if (cached?.signature === signature) return cached.data as T;
  const data = build();
  deckLayerDataCache.set(key, { signature, data });
  return data;
}

export function clearLayerData(): void {
  deckLayerDataCache.clear();
}

export function getDeckLayerDataCacheSize(): number {
  return deckLayerDataCache.size;
}

export function estimateLayerDataBytes(): number {
  let layerDataBytes = 0;
  for (const entry of deckLayerDataCache.values()) {
    layerDataBytes += estimateCachedDeckDataBytes(entry.data);
  }
  return layerDataBytes;
}

function estimateCachedDeckDataBytes(data: CachedDeckData): number {
  // Per-datum object overhead is environment-dependent; count payload-ish fields only.
  let bytes = 0;
  // Binary attribute bags (e.g. precipitation) are non-enumerable on the array.
  const binaryAttributes = (data as { attributes?: Record<string, { value?: ArrayBufferView }> }).attributes;
  if (binaryAttributes) {
    for (const attr of Object.values(binaryAttributes)) {
      if (attr?.value && ArrayBuffer.isView(attr.value)) bytes += attr.value.byteLength;
    }
  }
  for (const item of data) {
    bytes += 64; // rough object shell
    if (!item || typeof item !== "object") continue;
    const record = item as unknown as Record<string, unknown>;
    for (const value of Object.values(record)) {
      if (ArrayBuffer.isView(value)) {
        bytes += (value as ArrayBufferView).byteLength;
      } else if (Array.isArray(value)) {
        // polygon / path positions: number[][] or number[]
        bytes += value.length * 16;
        for (const nested of value) {
          if (Array.isArray(nested)) bytes += nested.length * 8;
        }
      } else if (typeof value === "string") {
        bytes += value.length * 2;
      } else if (typeof value === "number" || typeof value === "boolean") {
        bytes += 8;
      }
    }
  }
  return bytes;
}
