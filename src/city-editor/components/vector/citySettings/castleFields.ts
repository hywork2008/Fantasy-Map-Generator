import { CASTLE_STYLE_PROFILES } from "@/city-editor/generators/castlePatterns";
import {
  FORT_APPROACH_MODES,
  hasCastleMoat,
  MAX_CASTLE_RISE_METERS
} from "@/city-editor/generators/vector/generation/castleChoice";
import { restyleVectorCastle } from "@/city-editor/generators/vector/generation/castleWorks";
import { fortApproachCompatible } from "@/city-editor/generators/vector/generation/fortApproach";
import type { CastleStyle } from "@/city-editor/types/contracts/castlePatterns";
import { isOnNaturalGround } from "./naturalGround";
import { urbanOwnership } from "./ownership";
import { type SettingControl, type SettingFields, settingText as text } from "./settingFields";

/** The approach to the castle. One the chosen site terrain cannot carry is shown and not offered
 * (docs/plan/ce-meshless-fort-approach-consistency.md §5.1, §12 decision 2): generation would lay another in its place. */
function castleApproachControl({ s, add, select }: SettingFields): SettingControl {
  const castleOf = () => s().castle ?? {};
  const { element } = select(
    "castleApproachMode",
    FORT_APPROACH_MODES,
    () => castleOf().approachMode ?? "auto",
    v => (s().castle = { ...castleOf(), approachMode: v }),
    v => text(`castleApproachModes.${v}`)
  );
  const offer = () => {
    const terrain = isOnNaturalGround(s()) ? "auto" : (castleOf().siteTerrain ?? "auto"),
      moat = hasCastleMoat(s());
    for (const option of element.options) {
      const mode = option.value as (typeof FORT_APPROACH_MODES)[number],
        label = text(`castleApproachModes.${mode}`),
        out =
          mode !== "auto" &&
          (terrain === "auto" ? mode === "barbican-flat" && moat : !fortApproachCompatible(terrain, mode, moat));
      option.disabled = out;
      option.textContent = out ? `${label} (${text("castleApproachUnavailable")})` : label;
    }
  };
  offer();
  return add({ element, sync: offer });
}

/** The castle (P9h-1): its siting is read on Generate city; its style also restyles the open city's castle at once, as
 * the mesh editor's castle style does. */
export function castleFields(fields: SettingFields): SettingControl[] {
  const { s, read, commit, select, check, typed } = fields;
  const castleOf = () => s().castle ?? {};
  return [
    select(
      "castlePlacementMode",
      ["auto", "inner-wall", "detached", "outer-wall", "straddling", "interior"] as const,
      () => castleOf().placementMode ?? "auto",
      v => (s().castle = { ...castleOf(), placementMode: v }),
      v => text(`castlePlacementModes.${v}`)
    ),
    select(
      "castleSiteTerrain",
      ["auto", "natural", "low-hill", "steep-hill", "cliff-crag"] as const,
      () => castleOf().siteTerrain ?? "auto",
      v => (s().castle = { ...castleOf(), siteTerrain: v }),
      v => text(`castleSiteTerrains.${v}`)
    ),
    castleApproachControl(fields),
    select(
      "castleSize",
      ["auto", "small", "standard", "large"] as const,
      () => castleOf().size ?? "auto",
      v => (s().castle = { ...castleOf(), size: v }),
      v => text(`castleSizes.${v}`)
    ),
    // The form and ground (P9h-2): a classic castle's keep or range, and the platform it stands on.
    select(
      "castleForm",
      ["auto", "keep-bailey", "courtyard"] as const,
      () => castleOf().form ?? "auto",
      v => (s().castle = { ...castleOf(), form: v }),
      v => text(`castleForms.${v}`)
    ),
    select(
      "castleGround",
      ["natural", "cliff", "slope"] as const,
      () => castleOf().ground ?? "natural",
      v => (s().castle = { ...castleOf(), ground: v }),
      v => text(`castleGrounds.${v}`)
    ),
    check(
      "castleMoat",
      () => hasCastleMoat(s()),
      v => (s().moats = { ...(s().moats ?? {}), castle: v })
    ),
    typed(
      "castleGroundRise",
      { min: "0", max: String(MAX_CASTLE_RISE_METERS), step: "1", placeholder: text("auto") },
      () => castleOf().groundRiseMeters?.toString() ?? "",
      raw => {
        const n = Number(raw),
          { groundRiseMeters: _, ...rest } = castleOf();
        s().castle =
          raw === "" || !Number.isFinite(n)
            ? rest
            : { ...rest, groundRiseMeters: Math.min(MAX_CASTLE_RISE_METERS, Math.max(0, n)) };
      }
    ),
    select<CastleStyle | "auto">(
      "castleStyle",
      ["auto", ...(Object.keys(CASTLE_STYLE_PROFILES) as CastleStyle[])],
      () => castleOf().style ?? "auto",
      style => {
        s().castle = { ...castleOf(), style };
        const doc = read(),
          keepOwnership = urbanOwnership(doc),
          next = restyleVectorCastle(doc, style);
        if (!next) return;
        keepOwnership(next);
        commit(next, text("changeCastleStyle"));
      },
      value => (value === "auto" ? text("auto") : CASTLE_STYLE_PROFILES[value].label),
      { resync: false }
    )
  ];
}
