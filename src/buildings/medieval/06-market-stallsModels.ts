import * as THREE from "three";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import breadHigh from "@/buildings/blender/models/market-bread-stall.high.json";
import breadLow from "@/buildings/blender/models/market-bread-stall.low.json";
import fishBoothClosedHigh from "@/buildings/blender/models/market-fish-booth.closed-high.json";
import fishBoothClosedLow from "@/buildings/blender/models/market-fish-booth.closed-low.json";
import fishBoothHigh from "@/buildings/blender/models/market-fish-booth.high.json";
import fishBoothLow from "@/buildings/blender/models/market-fish-booth.low.json";
import fishTableHigh from "@/buildings/blender/models/market-fish-table.high.json";
import fishTableLow from "@/buildings/blender/models/market-fish-table.low.json";
import clothHigh from "@/buildings/blender/models/market-goods-booth.high.json";
import clothLow from "@/buildings/blender/models/market-goods-booth.low.json";
import grainHigh from "@/buildings/blender/models/market-grain-table.high.json";
import grainLow from "@/buildings/blender/models/market-grain-table.low.json";
import produceHigh from "@/buildings/blender/models/market-produce-stall.high.json";
import produceLow from "@/buildings/blender/models/market-produce-stall.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { axisBoxFromBounds, footprintBox } from "@/buildings/placementContract";
import { createMedievalContainerModel } from "@/buildings/props/medievalContainers";
import { isMarketPalette, MARKET_CLOTH_COLORS, MARKET_PALETTE_OPTIONS } from "./marketAppearance";
import { createHighGoodsBooth, createHighProduceStall } from "./marketDetails";
import { createMarketFoodStall, MARKET_FOOD_IDS } from "./marketFoodDetails";
import { createClosedMarketBooth, createDistantMarket, packedMarketPitch } from "./marketPresentation";
import { type MedievalModel, ModelKit } from "./modelKit";
import { registerHighVariants } from "./qualityVariants";

export const models: MedievalModel[] = [
  {
    author: "Codex GPT-6.1 Sol",
    id: "market-produce-stall",
    name: "Produce stall with cloth awning",
    task: 6,
    size: [5, 5, 4],
    note: "Braced demountable stall, alternating linen awning panels, display counter, loose produce and a loaded wicker basket.",
    create() {
      const k = new ModelKit("market-produce-stall");
      for (const z of [-1.3, 1.3]) {
        const height = 2.9 - Math.tan(0.12) * z;
        for (const x of [-1.8, 1.8]) k.box("stall-post", [x, height / 2, z], [0.12, height, 0.12]);
        k.box("awning-support-rail", [0, height - 0.06, z], [3.72, 0.12, 0.12]);
      }
      for (let i = 0; i < 6; i++) {
        const awning = k.box("awning-panel", [-1.7 + i * 0.68, 2.9, 0], [0.68, 0.045, 3.5], i % 2 ? "white" : "cloth");
        awning.rotation.x = 0.12;
      }
      k.table(0, 1, 3.8, 0.9, 0.9);
      for (let i = 0; i < 12; i++)
        k.sphere(
          "market-produce",
          [-1.45 + (i % 6) * 0.55, 1.05, 0.8 + Math.floor(i / 6) * 0.3],
          [0.15, 0.14, 0.13],
          i % 2 ? "straw" : "green"
        );
      k.attach(createMedievalContainerModel("basket", "loaded"), [-0.9, 0, -0.2]);
      k.beam("stall-cross-brace", [-1.8, 2, -1.3], [-1, 2.8, -1.3], 0.1);
      return k.finish();
    }
  },
  {
    author: "Codex GPT-6.1 Sol",
    id: "market-goods-booth",
    name: "Covered cloth and goods booth",
    task: 6,
    size: [5, 5, 4],
    note: "Market booth with folded textiles, hanging fabric, a pitched canvas cover, a timber counter and a closed stock crate.",
    create() {
      const k = new ModelKit("market-goods-booth");
      k.hall(0, 0, 3.8, 2.8, 2.5, 0.65, { open: true, roof: "cloth" });
      k.table(0, 1, 3.2, 0.8, 0.85);
      for (let i = 0; i < 5; i++)
        k.box("folded-cloth", [-1 + i * 0.5, 0.98 + (i % 2) * 0.08, 1], [0.45, 0.15, 0.5], i % 2 ? "white" : "cloth");
      k.box("hanging-textile", [0, 1.9, -1.3], [1.6, 1, 0.03], "cloth");
      k.attach(createMedievalContainerModel("crate", "closed"), [1, 0, -0.6]);
      return k.finish();
    }
  }
];

const foodNames = {
  "market-fish-table": "Fish on an open trestle table",
  "market-fish-booth": "Timber fish booth",
  "market-bread-stall": "Bread stall with linen awning",
  "market-grain-table": "Grain and cheese table"
};
const foodNotes = {
  "market-fish-table":
    "Open trestle counter with whole fish on shallow wooden trays, a stock barrel and a water tub. Illustrative late medieval European sale pitch, not a measured reconstruction. The customer side faces local +Z.",
  "market-fish-booth":
    "Braced plank-roof shelter with a rear doorway, a raised shutter, fish trays, a stock barrel and a water tub. Illustrative freestanding timber booth; the customer side faces local +Z.",
  "market-bread-stall":
    "Demountable linen awning over round loaves on a cloth-covered counter, with a tied sack and a low stock board. Optional muted palettes are art direction, not historical regional uniforms. The customer side faces local +Z.",
  "market-grain-table":
    "Open trestle counter with two bins of dry goods, cheese wheels, a wooden measure and a tied sack. Illustrative late medieval sale pitch; the customer side faces local +Z."
};
for (const id of MARKET_FOOD_IDS)
  models.push({
    author: "Codex GPT-6.1 Sol",
    id,
    name: foodNames[id],
    task: 6,
    size: [5, 5, 4],
    note: foodNotes[id],
    create: () => createMarketFoodStall(id, "low"),
    appearances: {
      default: "ochre",
      options: MARKET_PALETTE_OPTIONS,
      create: (variantId, palette) =>
        createMarketFoodStall(
          id,
          variantId.includes("@high#") ? "high" : "low",
          isMarketPalette(palette) ? palette : "ochre"
        )
    }
  });

registerHighVariants(models, {
  "market-produce-stall": createHighProduceStall,
  "market-goods-booth": createHighGoodsBooth,
  ...Object.fromEntries(MARKET_FOOD_IDS.map(id => [id, () => createMarketFoodStall(id, "high")]))
});

// The Blender-built produce stall (assets-src/models/marketproduce.py, docs/plan/mv-blender-models.md §16): a
// demountable trestle stall under a striped linen awning on four braced posts, with baskets of apples, onions and peas,
// cabbages and leeks on the board, a hand balance on the front rail and sacks, a pannier and a crate behind it.
{
  const produce = models.find(model => model.id === "market-produce-stall")!;
  const family = "medieval.market-produce-stall";
  produce.variants = [
    ...(produce.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.5", "blender"),
      family,
      author: "Claude Opus 5.5",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-11", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes((quality === "low" ? produceLow : produceHigh) as unknown as BlenderModelData)
    }))
  ];
}

// The Blender-built bread stall (assets-src/models/marketbread.py, docs/plan/mv-blender-models.md §17): the same
// demountable stall, with brown tourtes, a basket heaped with white loaves, wheaten and farthing loaves in rows on a
// clean cloth, covered stock baskets and the handcart behind. Its dyed awning widths take the market palette.
{
  const bread = models.find(model => model.id === "market-bread-stall")!;
  const family = "medieval.market-bread-stall";
  const data = (quality: "low" | "high") => (quality === "low" ? breadLow : breadHigh) as unknown as BlenderModelData;
  const ids = new Map(
    (["low", "high"] as const).map(quality => [variantId(family, quality, "Claude Opus 5.5", "blender"), quality])
  );
  bread.variants = [
    ...(bread.variants ?? []),
    ...[...ids].map(([id, quality]): ModelVariant & { label: string } => ({
      id,
      family,
      author: "Claude Opus 5.5",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-11", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes(data(quality))
    }))
  ];
  const appearances = bread.appearances!;
  const paletted = appearances.create;
  appearances.create = (id, palette) => {
    const quality = ids.get(id);
    if (!quality) return paletted(id, palette);
    return blenderModelMeshes(data(quality), {
      tint: MARKET_CLOTH_COLORS[isMarketPalette(palette) ? palette : "ochre"]
    });
  };
}

// The Blender-built grain and cheese table (assets-src/models/marketgrain.py, docs/plan/mv-blender-models.md §28): an
// open trestle board with bins of wheat and rye, a struck bushel and a peck, wheels of cheese and open sacks behind. Its
// front cloth takes the market palette.
{
  const grain = models.find(model => model.id === "market-grain-table")!;
  const family = "medieval.market-grain-table";
  const data = (quality: "low" | "high") => (quality === "low" ? grainLow : grainHigh) as unknown as BlenderModelData;
  const ids = new Map(
    (["low", "high"] as const).map(quality => [variantId(family, quality, "Claude Opus 5.6", "blender"), quality])
  );
  grain.variants = [
    ...(grain.variants ?? []),
    ...[...ids].map(([id, quality]): ModelVariant & { label: string } => ({
      id,
      family,
      author: "Claude Opus 5.6",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.6", date: "2026-12-29", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes(data(quality))
    }))
  ];
  const appearances = grain.appearances!;
  const paletted = appearances.create;
  appearances.create = (id, palette) => {
    const quality = ids.get(id);
    if (!quality) return paletted(id, palette);
    return blenderModelMeshes(data(quality), {
      tint: MARKET_CLOTH_COLORS[isMarketPalette(palette) ? palette : "ochre"]
    });
  };
}

// The Blender-built cloth booth (assets-src/models/marketcloth.py, docs/plan/mv-blender-models.md §31): a ridged, striped
// cover over a trestle board of folded cloths, an opened length with the measuring rod, hung lengths, rolled cloths and
// a chest behind. Low and High share one pitch, one height and one look.
{
  const booth = models.find(model => model.id === "market-goods-booth")!;
  const family = "medieval.market-goods-booth";
  booth.variants = [
    ...(booth.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.6", "blender"),
      family,
      author: "Claude Opus 5.6",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.6", date: "2026-12-29", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes((quality === "low" ? clothLow : clothHigh) as unknown as BlenderModelData)
    }))
  ];
}

// The Blender-built fish table and fish booth (assets-src/models/marketfish.py, docs/plan/mv-blender-models.md §36): an
// open trestle board with a stone slab of large fish, trays of herring and bream, a basket of eels, live fish and salted
// herring in tubs behind; and a boarded booth under a pent roof with its counter let down and its hood propped up,
// fish stones, tubs, a herring barrel and stockfish, which shuts with both shutters. The dyed cloths take the palette.
const BLENDER_FISH: Record<string, Record<string, unknown>> = {
  "market-fish-table": { low: fishTableLow, high: fishTableHigh },
  "market-fish-booth": {
    low: fishBoothLow,
    high: fishBoothHigh,
    "closed-low": fishBoothClosedLow,
    "closed-high": fishBoothClosedHigh
  }
};
const blenderFishIds = new Map<string, { model: string; quality: "low" | "high" }>();
for (const id of Object.keys(BLENDER_FISH)) {
  const model = models.find(item => item.id === id)!;
  const family = `medieval.${id}`;
  const data = (quality: string) => BLENDER_FISH[id][quality] as BlenderModelData;
  model.variants = [
    ...(model.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => {
      const variant = variantId(family, quality, "Claude Opus 5.5", "blender");
      blenderFishIds.set(variant, { model: id, quality });
      return {
        id: variant,
        family,
        author: "Claude Opus 5.5",
        edition: "blender",
        level: quality,
        label: quality === "low" ? "Blender Low" : "Blender High",
        credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
        create: () => blenderModelMeshes(data(quality))
      };
    })
  ];
  const appearances = model.appearances!;
  const paletted = appearances.create;
  appearances.create = (variant, palette) => {
    const blender = blenderFishIds.get(variant);
    if (!blender) return paletted(variant, palette);
    return blenderModelMeshes(data(blender.quality), {
      tint: MARKET_CLOTH_COLORS[isMarketPalette(palette) ? palette : "ochre"]
    });
  };
}

for (const model of models)
  model.marketDisplay = {
    create(variantId, palette, activity, detail) {
      const variant = model.variants!.find(v => v.id === variantId) ?? model.variants!.at(-1)!;
      const color = isMarketPalette(palette) ? palette : "ochre";
      if (packedMarketPitch(model.id, activity)) return new ModelKit(`${model.id}-packed`).finish();
      if (detail === "distant") {
        const source = variant.create();
        try {
          return createDistantMarket(
            model.id,
            footprintBox(axisBoxFromBounds(new THREE.Box3().setFromObject(source.group, true))),
            color,
            activity
          );
        } finally {
          source.dispose();
        }
      }
      if (activity === "closed") {
        // The Blender fish booth shuts its own shutters; every other closed pitch shows the Codex booth.
        const blender = blenderFishIds.get(variant.id);
        if (blender?.model === "market-fish-booth")
          return blenderModelMeshes(BLENDER_FISH["market-fish-booth"][`closed-${blender.quality}`] as BlenderModelData);
        return createClosedMarketBooth(variant.level === "high" ? "high" : "low", color);
      }
      return model.appearances ? model.appearances.create(variant.id, color) : variant.create();
    }
  };
