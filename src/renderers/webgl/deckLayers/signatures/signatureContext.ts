import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import type { DeathWindow } from "@/generators/populationLossTracker";
import { getWebglTopicRevisionSignature, type WebglRevisionProjection } from "../../webglTopicRevisions";
import type { DeckLayerStyles } from "../layerStyles";
import { colorListSignature, nestedNumberListSignature, numberListSignature, pointListSignature } from "./hashing";
import { getFocusScopeSignature, getLandTopologySignature } from "./landTopologySignature";
import { diplomacyStateSignature } from "./mapRecordSignatures";

type SignatureTopics = Parameters<typeof getWebglTopicRevisionSignature>[2];

/** What the cache keys of the layers are made from. */
export interface SignatureInputs {
  readonly worldContext: Readonly<WorldContext>;
  readonly viewContext: Readonly<ViewContext>;
  readonly activeLayers: Readonly<Record<string, boolean>>;
  readonly styles: DeckLayerStyles;
  /** The time window the Population Overview has selected for the combat deaths. */
  readonly combatDeathWindow: DeathWindow;
  readonly revisionProjection: WebglRevisionProjection | undefined;
}

/** The inputs with the key parts that several layers share, each hashed at most once, on first use. */
export interface SignatureContext extends SignatureInputs {
  readonly scope: string;
  readonly geometry: () => string;
  readonly landGeometry: () => string;
  readonly gridGeometry: () => string;
  readonly gridHeights: () => string;
  readonly states: () => string;
  readonly provinces: () => string;
  readonly cultures: () => string;
  readonly religions: () => string;
  readonly byLayer: Record<string, string>;
  /** Topic revisions when the runtime gives them, otherwise the content hash of `legacyFallback`. */
  readonly revisionSignature: (topics: SignatureTopics, legacyFallback: () => string, volatileKey?: string) => string;
  /** Adds a key to `byLayer`, only when the layer's toggle is on. */
  readonly setIfActive: (
    key: string,
    toggle: string,
    topics: SignatureTopics | null,
    compute: () => string,
    volatileKey?: string
  ) => void;
}

/** Wraps a computation so it runs at most once per `buildLayerSignatures()` call, on first use. */
function memo<T>(compute: () => T): () => T {
  let cached: T | undefined;
  let computed = false;
  return () => {
    if (!computed) {
      cached = compute();
      computed = true;
    }
    return cached as T;
  };
}

export function createSignatureContext(inputs: SignatureInputs): SignatureContext {
  const { worldContext, viewContext, activeLayers, revisionProjection } = inputs;
  const { pack, grid, mapId } = worldContext;
  const scope = getFocusScopeSignature(viewContext);

  const stableKey = `${mapId}|${scope}|selected:${viewContext.diplomacySelectedStateId ?? "none"}`;
  const revisionSignature = (topics: SignatureTopics, legacyFallback: () => string, volatileKey = "") =>
    getWebglTopicRevisionSignature(revisionProjection, `${stableKey}|${volatileKey}`, topics, legacyFallback);
  const geometry = memo(() =>
    revisionSignature(
      ["map.topology"],
      () => `${pointListSignature(pack.vertices?.p)}|${nestedNumberListSignature(pack.cells?.v)}`
    )
  );
  const landGeometry = memo(() => getLandTopologySignature(worldContext, viewContext, revisionProjection));
  const gridGeometry = memo(() =>
    revisionSignature(
      ["map.topology"],
      () => `${pointListSignature(grid.vertices?.p)}|${nestedNumberListSignature(grid.cells?.v)}`
    )
  );
  const gridHeights = memo(() => revisionSignature(["map.physical"], () => numberListSignature(grid.cells?.h)));
  const states = memo(() =>
    revisionSignature(
      ["map.politics"],
      () =>
        `${numberListSignature(pack.cells?.state)}|${colorListSignature(pack.states)}|${diplomacyStateSignature(
          pack.states,
          viewContext.diplomacySelectedStateId
        )}`
    )
  );
  const provinces = memo(() =>
    revisionSignature(
      ["map.politics"],
      () => `${numberListSignature(pack.cells?.province)}|${colorListSignature(pack.provinces)}`
    )
  );
  const cultures = memo(() =>
    revisionSignature(
      ["map.politics"],
      () => `${numberListSignature(pack.cells?.culture)}|${colorListSignature(pack.cultures)}`
    )
  );
  const religions = memo(() =>
    revisionSignature(
      ["map.politics"],
      () => `${numberListSignature(pack.cells?.religion)}|${colorListSignature(pack.religions)}`
    )
  );

  const byLayer: Record<string, string> = {};
  const setIfActive = (
    key: string,
    toggle: string,
    topics: SignatureTopics | null,
    compute: () => string,
    volatileKey = ""
  ) => {
    if (!activeLayers[toggle]) return;
    byLayer[key] = topics ? revisionSignature(topics, compute, `${key}|${volatileKey}`) : compute();
  };

  return {
    ...inputs,
    scope,
    geometry,
    landGeometry,
    gridGeometry,
    gridHeights,
    states,
    provinces,
    cultures,
    religions,
    byLayer,
    revisionSignature,
    setIfActive
  };
}
