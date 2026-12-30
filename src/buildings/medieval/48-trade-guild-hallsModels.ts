import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { type BlenderModelData, blenderModelsMerged } from "@/buildings/blender/blenderModel";
import enclosedHallHigh from "@/buildings/blender/models/guild-enclosed.high.json";
import enclosedHallLow from "@/buildings/blender/models/guild-enclosed.low.json";
import enclosedBakingHigh from "@/buildings/blender/models/guild-enclosed-goods.baking.high.json";
import enclosedBakingLow from "@/buildings/blender/models/guild-enclosed-goods.baking.low.json";
import enclosedBookTradesHigh from "@/buildings/blender/models/guild-enclosed-goods.book-trades.high.json";
import enclosedBookTradesLow from "@/buildings/blender/models/guild-enclosed-goods.book-trades.low.json";
import enclosedBrewingHigh from "@/buildings/blender/models/guild-enclosed-goods.brewing.high.json";
import enclosedBrewingLow from "@/buildings/blender/models/guild-enclosed-goods.brewing.low.json";
import enclosedGlasswarePotteryHigh from "@/buildings/blender/models/guild-enclosed-goods.glassware-pottery.high.json";
import enclosedGlasswarePotteryLow from "@/buildings/blender/models/guild-enclosed-goods.glassware-pottery.low.json";
import enclosedLeatherHigh from "@/buildings/blender/models/guild-enclosed-goods.leather.high.json";
import enclosedLeatherLow from "@/buildings/blender/models/guild-enclosed-goods.leather.low.json";
import enclosedMasonryHigh from "@/buildings/blender/models/guild-enclosed-goods.masonry.high.json";
import enclosedMasonryLow from "@/buildings/blender/models/guild-enclosed-goods.masonry.low.json";
import enclosedMetallurgyHigh from "@/buildings/blender/models/guild-enclosed-goods.metallurgy.high.json";
import enclosedMetallurgyLow from "@/buildings/blender/models/guild-enclosed-goods.metallurgy.low.json";
import enclosedTextilesHigh from "@/buildings/blender/models/guild-enclosed-goods.textiles.high.json";
import enclosedTextilesLow from "@/buildings/blender/models/guild-enclosed-goods.textiles.low.json";
import enclosedVictuallingHigh from "@/buildings/blender/models/guild-enclosed-goods.victualling.high.json";
import enclosedVictuallingLow from "@/buildings/blender/models/guild-enclosed-goods.victualling.low.json";
import enclosedWoodworkingHigh from "@/buildings/blender/models/guild-enclosed-goods.woodworking.high.json";
import enclosedWoodworkingLow from "@/buildings/blender/models/guild-enclosed-goods.woodworking.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { assembleEnclosedGuildHall, ENCLOSED_GUILD_HALL, enclosedGuildHallParts } from "./enclosedGuildHall";
import { ENCLOSED_GUILD_TRADES, type EnclosedGuildRole } from "./enclosedGuildTrades";
import type { MedievalModel } from "./modelKit";
import {
  createOpusGuildHouse,
  OPUS_GUILD_HOUSE_PRESET_ENVELOPE,
  type OpusGuildHouseSpec,
  opusGuildHouseModelId,
  opusGuildHousePreset
} from "./opusGuildHouse";
import {
  OPEN_SIDES,
  OPUS_WORKHOME_CULTURES,
  type OpusWorkhomeCulture,
  STREET_HOUSE_SIDES_FIELD,
  streetHouseSidesOf
} from "./opusWorkhomeProfiles";

/** New families: existing arcade halls and all saved variant identities remain untouched. */
const enclosedHalls: MedievalModel[] = ENCLOSED_GUILD_TRADES.map(({ id: role, name }) => {
  const id = `trade-hall.guild-enclosed.${role}`,
    family = `medieval.${id}`;
  return {
    id,
    task: 48,
    name,
    author: DEFAULT_AUTHOR,
    size: [12.8, 9, 9.2],
    note: "T1b guild-enclosed v1: closed ground floor, internal return stair, 24 assembly seats. No dwelling or manufacturing workshop capacity. Shared main-body origin, ports and floor budgets across Low and High; available through explicit CE site reservations; automatic generation remains separate.",
    create: () => assembleEnclosedGuildHall(role, "low"),
    variants: (["low", "high"] as const).map(quality => ({
      id: variantId(family, quality, DEFAULT_AUTHOR),
      family,
      level: quality,
      label: quality === "low" ? "Low" : "High",
      author: DEFAULT_AUTHOR,
      create: () => assembleEnclosedGuildHall(role, quality)
    })),
    parts: selected => enclosedGuildHallParts(role, selected?.includes("@high#") ? "high" : "low"),
    assembleParts: parts => assembleEnclosedGuildHall(role, parts[0]?.quality === "high" ? "high" : "low", parts)
  };
});

const OPUS = "Claude Opus 5.5" as const;

/** Opus guild houses (docs/plan/bv-workhome-facade-variation.md §6.1 W5b): a town house in the street row. */
const guildHouses: MedievalModel[] = ENCLOSED_GUILD_TRADES.map(({ id: role, name }) => {
  const id = opusGuildHouseModelId(role),
    family = `medieval.${id}`,
    // MV shows the house standing alone, its side walls seen (docs/plan/ce-workhome-exposed-sides.md §5).
    preset = opusGuildHousePreset(role, { sides: OPEN_SIDES }),
    spec = (values: Readonly<Record<string, string>>): OpusGuildHouseSpec =>
      opusGuildHousePreset(role, {
        culture: values.culture as OpusWorkhomeCulture,
        widthMeters: Number(values.frontage),
        storeys: values.storeys === "2" ? 2 : 3,
        entranceFace: values.face === "eave" ? "eave" : "gable",
        door: values.door === "ajar" ? "ajar" : "closed",
        mirror: values.side === "right",
        sides: streetHouseSidesOf(values.sides)
      });
  return {
    id,
    task: 48,
    name: ((n: string) => n[0].toUpperCase() + n.slice(1))(
      name.replace("Enclosed ", "").replace(" guild hall", " guild house")
    ),
    author: OPUS,
    size: [...OPUS_GUILD_HOUSE_PRESET_ENVELOPE, 16] as [number, number, number],
    placementEnvelope: OPUS_GUILD_HOUSE_PRESET_ENVELOPE,
    note:
      "Opus guild house: a town house in the street row a guild bought for its Stube (Zürich, Konstanz; plan §5.6). " +
      "Stone ground storey with an arched portal and barred windows, the guild's Stube above lit by a row of close-set " +
      "windows, the guild's sign by the portal. No interior; Low and High share every opening.",
    create: () => createOpusGuildHouse(preset, "low"),
    variants: (["low", "high"] as const).map(quality => ({
      id: variantId(family, quality, OPUS),
      family,
      level: quality,
      label: quality === "low" ? "Low" : "High",
      author: OPUS,
      create: () => createOpusGuildHouse(preset, quality)
    })),
    presentation: {
      fields: [
        {
          id: "culture",
          label: "Culture",
          default: preset.culture,
          options: OPUS_WORKHOME_CULTURES.map(culture => ({ id: culture, label: culture }))
        },
        {
          id: "frontage",
          label: "Frontage",
          default: String(preset.widthMeters),
          options: ["6", "7", "8", "9", "10"].map(w => ({ id: w, label: `${w}.0 m` }))
        },
        {
          id: "storeys",
          label: "Storeys",
          default: String(preset.storeys),
          options: [
            { id: "2", label: "Ground storey and Stube" },
            { id: "3", label: "Ground storey, Stube and an upper storey" }
          ]
        },
        {
          id: "face",
          label: "Street face",
          default: preset.entranceFace,
          options: [
            { id: "gable", label: "Gable (Hanseatic and Mediterranean keep their own)" },
            { id: "eave", label: "Eaves" }
          ]
        },
        {
          id: "door",
          label: "Portal",
          default: preset.door,
          options: [
            { id: "closed", label: "Closed" },
            { id: "ajar", label: "Ajar" }
          ]
        },
        {
          id: "side",
          label: "Portal side",
          default: "left",
          options: [
            { id: "left", label: "Left" },
            { id: "right", label: "Right" }
          ]
        },
        STREET_HOUSE_SIDES_FIELD
      ],
      applies: () => true,
      create: (variant, values) => createOpusGuildHouse(spec(values), variant.includes("@high#") ? "high" : "low")
    }
  };
});

// The Blender-built enclosed guildhall (assets-src/models/enclosedhall.py, docs/plan/mv-blender-models.md §45): a
// stone ground storey with the street and back doors, the counting table, chest and bench, under a close-studded
// timber hall with mullioned windows, the return stair between them; one hall for every trade, with the trade's
// goods on the table merged into it. Same body, doors, stair, routes and plan as the earlier model.
const BLENDER_ENCLOSED_GOODS: Record<EnclosedGuildRole, Record<"low" | "high", unknown>> = {
  textiles: { low: enclosedTextilesLow, high: enclosedTextilesHigh },
  leather: { low: enclosedLeatherLow, high: enclosedLeatherHigh },
  baking: { low: enclosedBakingLow, high: enclosedBakingHigh },
  brewing: { low: enclosedBrewingLow, high: enclosedBrewingHigh },
  victualling: { low: enclosedVictuallingLow, high: enclosedVictuallingHigh },
  woodworking: { low: enclosedWoodworkingLow, high: enclosedWoodworkingHigh },
  metallurgy: { low: enclosedMetallurgyLow, high: enclosedMetallurgyHigh },
  "glassware-pottery": { low: enclosedGlasswarePotteryLow, high: enclosedGlasswarePotteryHigh },
  masonry: { low: enclosedMasonryLow, high: enclosedMasonryHigh },
  "book-trades": { low: enclosedBookTradesLow, high: enclosedBookTradesHigh }
};
for (const model of enclosedHalls) {
  const role = model.id.slice("trade-hall.guild-enclosed.".length) as EnclosedGuildRole;
  const family = `medieval.${model.id}`;
  model.variants = [
    ...(model.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.5", "blender"),
      family,
      author: "Claude Opus 5.5",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => {
        const output = blenderModelsMerged([
          (quality === "low" ? enclosedHallLow : enclosedHallHigh) as unknown as BlenderModelData,
          BLENDER_ENCLOSED_GOODS[role][quality] as BlenderModelData
        ]);
        output.group.userData.placementSpec = structuredClone(ENCLOSED_GUILD_HALL);
        return output;
      }
    }))
  ];
  const parts = model.parts!;
  // The Blender edition is one baked mesh with no parts of its own to list.
  model.parts = (selected, preset) => (selected?.includes("~blender") ? [] : parts(selected, preset));
}

export const models: MedievalModel[] = [...enclosedHalls, ...guildHouses];
