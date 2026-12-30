import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { createBarge } from "./barge";
import { createBlenderShip } from "./blenderShips";
import { createCaravel } from "./caravel";
import { createCarrack } from "./carrack";
import { createFerryNachenModel } from "./ferryNachen";
import { createFerrySmackModel } from "./ferrySmack";
import { createFordCarrierModel } from "./fordCarrier";
import { createGalleon } from "./galleon";
import type { GalleonState } from "./galleonArmament";
import { createGeminiTrireme } from "./geminiTrireme";
import { createGrokGalleon } from "./grokGalleon";
import { createGrokGalley } from "./grokGalley";
import { createGrokShipOfTheLine } from "./grokShipOfTheLine";
import { createGrokTrireme } from "./grokTrireme";
import { createMerchantShipHigh } from "./merchantShipHigh";
import { createOpusGalleon } from "./opusGalleon";
import { createOpusShipOfTheLine } from "./opusShipOfTheLine";
import { createOpusTrireme } from "./opusTrireme";
import { createReactionFerryModel } from "./reactionFerry";
import { createRopeFerryModel } from "./ropeFerry";
import { createSloop } from "./sloop";
import { createSloopHigh } from "./sloopHigh";

type ShipVariant = ModelVariant<[state?: GalleonState]>;

const codex = (family: string, create: ShipVariant["create"]): ShipVariant => ({
  id: variantId(family, "default", "Codex GPT-6.1 Sol"),
  family,
  level: "default",
  author: "Codex GPT-6.1 Sol",
  create
});

/** Ship quality families; existing CE default identities remain unchanged. */
export const SHIP_VARIANTS: readonly ShipVariant[] = [
  // The caravel, sloop and river barge built in Blender (docs/plan/mv-blender-models.md §47), adopted by CE.
  ...(["caravel", "sloop", "barge"] as const).map(
    (kind): ShipVariant => ({
      id: variantId(`ship.${kind}`, "default", "Claude Opus 5.5", "blender"),
      family: `ship.${kind}`,
      level: "default",
      author: "Claude Opus 5.5",
      edition: "blender",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: state => createBlenderShip(kind, state)
    })
  ),
  codex("ship.sloop", createSloop),
  { ...codex("ship.sloop", createSloop), id: variantId("ship.sloop", "low", "Codex GPT-6.1 Sol"), level: "low" },
  { ...codex("ship.sloop", createSloopHigh), id: variantId("ship.sloop", "high", "Codex GPT-6.1 Sol"), level: "high" },
  codex("ship.caravel", createCaravel),
  codex("ship.carrack", createCarrack),
  ...(["caravel", "carrack"] as const).flatMap(kind =>
    (["low", "high"] as const).map(level => ({
      id: variantId(`ship.${kind}`, level, "Codex GPT-6.1 Sol"),
      family: `ship.${kind}`,
      level,
      author: "Codex GPT-6.1 Sol" as const,
      create: (state?: GalleonState) =>
        level === "high"
          ? createMerchantShipHigh(kind, state)
          : kind === "caravel"
            ? createCaravel(state)
            : createCarrack(state)
    }))
  ),
  codex("ship.barge", createBarge),
  codex("ship.galleon", createGalleon),
  { ...codex("ship.galleon", createGalleon), id: variantId("ship.galleon", "low", "Codex GPT-6.1 Sol"), level: "low" },
  {
    ...codex("ship.galleon", state => createMerchantShipHigh("galleon", state)),
    id: variantId("ship.galleon", "high", "Codex GPT-6.1 Sol"),
    level: "high"
  },
  {
    id: variantId("ship.galleon", "high", "Claude Opus 5.5"),
    family: "ship.galleon",
    level: "high",
    author: "Claude Opus 5.5",
    create: state => createOpusGalleon("high", state)
  },
  {
    id: variantId("ship.galleon", "default", "Claude Opus 5.5"),
    family: "ship.galleon",
    level: "default",
    author: "Claude Opus 5.5",
    create: state => createOpusGalleon("high", state)
  },
  {
    id: variantId("ship.galleon", "low", "Claude Opus 5.5"),
    family: "ship.galleon",
    level: "low",
    author: "Claude Opus 5.5",
    create: state => createOpusGalleon("low", state)
  },
  {
    id: variantId("ship.galleon", "high", "Grok 4.7"),
    family: "ship.galleon",
    level: "high",
    author: "Grok 4.7",
    create: state => createGrokGalleon(state)
  },
  {
    id: variantId("ship.ship-of-the-line", "high", "Grok 4.7"),
    family: "ship.ship-of-the-line",
    level: "high",
    author: "Grok 4.7",
    create: state => createGrokShipOfTheLine(state)
  },
  {
    id: variantId("ship.ship-of-the-line", "high", "Claude Opus 5.5"),
    family: "ship.ship-of-the-line",
    level: "high",
    author: "Claude Opus 5.5",
    create: state => createOpusShipOfTheLine(state)
  },
  {
    id: variantId("ship.galley", "high", "Grok 4.7"),
    family: "ship.galley",
    level: "high",
    author: "Grok 4.7",
    create: state => createGrokGalley(state)
  },
  {
    id: variantId("ship.trireme", "high", "Grok 4.7"),
    family: "ship.trireme",
    level: "high",
    author: "Grok 4.7",
    create: state => createGrokTrireme(state)
  },
  ...(["high", "low"] as const).map(level => ({
    id: variantId("ship.trireme", level, "Claude Opus 5.5"),
    family: "ship.trireme",
    level,
    author: "Claude Opus 5.5" as const,
    create: (state?: GalleonState) => createOpusTrireme(level, state)
  })),
  ...(["high", "low"] as const).map(level => ({
    id: variantId("ship.trireme", level, "Gemini 4 Neon"),
    family: "ship.trireme",
    level,
    author: "Gemini 4 Neon" as const,
    create: (state?: GalleonState) => createGeminiTrireme(level, state)
  })),
  ...(["default", "low", "high"] as const).map(level => ({
    id: variantId("ship.carrier", level, "Claude Opus 5.5"),
    family: "ship.carrier",
    level,
    author: "Claude Opus 5.5" as const,
    // CE draws the Low tier by default; a carrier has no sail or gunport state.
    create: () => createFordCarrierModel(level === "high" ? "high" : "low")
  })),
  ...(["default", "low", "high"] as const).map(level => ({
    id: variantId("ship.rope-ferry", level, "Claude Opus 5.5"),
    family: "ship.rope-ferry",
    level,
    author: "Claude Opus 5.5" as const,
    // Not placed by CE yet; the default tier is Low, as for the carrier.
    create: () => createRopeFerryModel(level === "high" ? "high" : "low")
  })),
  ...(["default", "low", "high"] as const).map(level => ({
    id: variantId("ship.ferry-nachen", level, "Claude Opus 5.5"),
    family: "ship.ferry-nachen",
    level,
    author: "Claude Opus 5.5" as const,
    // Not placed by CE yet; the default tier is Low.
    create: () => createFerryNachenModel(level === "high" ? "high" : "low")
  })),
  ...(["default", "low", "high"] as const).map(level => ({
    id: variantId("ship.reaction-ferry", level, "Claude Opus 5.5"),
    family: "ship.reaction-ferry",
    level,
    author: "Claude Opus 5.5" as const,
    // Not placed by CE yet; the default tier is Low.
    create: () => createReactionFerryModel(level === "high" ? "high" : "low")
  })),
  ...(["default", "low", "high"] as const).map(level => ({
    id: variantId("ship.ferry-smack", level, "Claude Opus 5.5"),
    family: "ship.ferry-smack",
    level,
    author: "Claude Opus 5.5" as const,
    // Not placed by CE yet; the default tier is Low.
    create: (state?: GalleonState) => createFerrySmackModel(level === "high" ? "high" : "low", state)
  }))
];
