import { getBurgIconRasterCacheVersion } from "../../burgIconRasterCache";
import { getEmblemIconCacheVersion } from "../../emblemIconCache";
import { getEmojiIconCacheVersion } from "../../emojiIconCache";
import { getExternalIconFailureCacheVersion } from "../../externalIconFailureCache";
import { getMilitaryBoxSize } from "../../webglStyleExtractors";
import type { SignatureContext } from "./signatureContext";
import {
  burgIconStyleSignature,
  emblemStyleSignature,
  labelStyleSignature,
  markerStyleSignature
} from "./styleSignatures";
import {
  burgIconsSignature,
  emblemsSignature,
  frontierFortsSignature,
  labelsSignature,
  markersSignature,
  militarySignature
} from "./symbolRecordSignatures";

/** Icons and labels. */
export function addSymbolLayerKeys(context: SignatureContext): void {
  const { worldContext, viewContext, styles, scope, states, setIfActive } = context;
  const { pack } = worldContext;
  setIfActive(
    "emblems",
    "toggleEmblems",
    ["map.politics", "map.settlements", "presentation.styles"],
    () =>
      `${scope}|${emblemsSignature(pack.states, pack.provinces, pack.burgs)}|${emblemStyleSignature(styles.emblemStyle)}|icons:${getEmblemIconCacheVersion()}`,
    `icons:${getEmblemIconCacheVersion()}`
  );
  // Zoom-dependent style (visibleGroups / dampened sizes) must live in volatileKey: when a
  // revisionProjection is present, getWebglTopicRevisionSignature ignores the legacy compute()
  // string and only hashes topic revisions + volatileKey. Without style there, the empty
  // burg/label projection built at scale=1 (all groups below minZoom) is cached forever and
  // zooming never reveals icons or labels — the hybrid-mode "Icons/Labels on but empty" bug.
  const burgIconStyleKey = burgIconStyleSignature(styles.burgIconStyle);
  const labelStyleKey = labelStyleSignature(styles.labelStyle);
  const markerStyleKey = markerStyleSignature(styles.markerStyle);
  setIfActive(
    "burgIcons",
    "toggleBurgIcons",
    ["map.settlements", "presentation.styles"],
    () => `${scope}|${burgIconsSignature(pack.burgs)}|${burgIconStyleKey}|icons:${getBurgIconRasterCacheVersion()}`,
    `icons:${getBurgIconRasterCacheVersion()}|${burgIconStyleKey}`
  );
  setIfActive(
    "markers",
    "toggleMarkers",
    ["map.annotations", "presentation.styles"],
    () =>
      `${scope}|${markersSignature(pack.markers)}|${markerStyleKey}|failed:${getExternalIconFailureCacheVersion()}|emoji:${getEmojiIconCacheVersion()}`,
    `failed:${getExternalIconFailureCacheVersion()}|emoji:${getEmojiIconCacheVersion()}|${markerStyleKey}`
  );
  setIfActive(
    "military",
    "toggleMilitary",
    ["simulation.military", "presentation.styles"],
    () =>
      `${scope}|${militarySignature(pack.states)}|size:${getMilitaryBoxSize(viewContext)}|emoji:${getEmojiIconCacheVersion()}`,
    `size:${getMilitaryBoxSize(viewContext)}|emoji:${getEmojiIconCacheVersion()}`
  );
  setIfActive(
    "frontierForts",
    "toggleFrontierForts",
    ["map.politics", "map.settlements", "presentation.styles"],
    () => `${scope}|${frontierFortsSignature(pack.frontierForts, pack.states)}|emoji:${getEmojiIconCacheVersion()}`,
    `emoji:${getEmojiIconCacheVersion()}`
  );
  setIfActive(
    "labels",
    "toggleLabels",
    ["map.topology", "map.politics", "map.settlements", "presentation.styles"],
    // states() (cell membership + color) is included because state label rotation is approximated
    // from each state's cell geometry (computeStateOrientationAngles in deckData/labels.ts) — a
    // border edit that doesn't move `state.pole`/`center` would otherwise leave a stale angle.
    () => `${scope}|${labelsSignature(pack.states, pack.burgs)}|${states()}|${labelStyleKey}`,
    labelStyleKey
  );
}
