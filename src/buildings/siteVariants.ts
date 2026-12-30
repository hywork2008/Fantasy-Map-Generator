import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import churchyardWallBlender from "@/buildings/blender/models/cemetery.high_stone_wall.json";
import cemeteryGalleryBlender from "@/buildings/blender/models/cemetery.mourning_cloister.json";
import barrelBlender from "@/buildings/blender/models/container.barrel-closed.high.json";
import crateBlender from "@/buildings/blender/models/container.crate-closed.high.json";
import medievalWellBlender from "@/buildings/blender/models/well.medieval.json";
import publicBasinBlender from "@/buildings/blender/models/well.publicBasin.high.json";
import { DEFAULT_AUTHOR } from "./authors";
import { blenderBridgeKit } from "./bridges/blenderBridge";
import { createModularBridge, type ModularBridgeSpec } from "./bridges/modularBridge";
import { createSuspensionBridge, SUSPENSION_BRIDGE, type SuspensionBridgeSpec } from "./bridges/suspensionBridge";
import { createCitadelRavelin, createCourtyardLodging, createGarrisonBuilding } from "./facilities/siteFacilities";
import { tiers } from "./houses/houseVariants";
import { CEMETERY_PROP_KINDS, createCemeteryProp } from "./landscape/cemeteryProps";
import { CEMETERY_HIGH_DETAILS } from "./medieval/cemeteryHighDetails";
import { assembleCivicHallParts } from "./medieval/civicHallParts";
import { createBlenderWindmill } from "./mills/blenderMills";
import { createBlenderWaterMill } from "./mills/blenderWaterMill";
import { LOW_BANK_WATER_MILLS } from "./mills/waterMill";
import { type ModelVariant, variantId } from "./modelVariants";
import { BLENDER_MONASTERY_AUTHOR, createFriary, createMonastery, monasteryPreviewPlan } from "./monasteries/friary";
import { PLACEABLE_OBJECTS } from "./placeableObjects";
import {
  CONTAINER_KINDS,
  CONTAINER_STATES,
  createMedievalContainerModel,
  MEDIEVAL_CONTAINERS
} from "./props/medievalContainers";
import { BOMBARD, createBombard } from "./siege/bombard";
import { createEarlyFieldCannonModel, EARLY_FIELD_CANNON } from "./siege/earlyFieldCannon";
import { createGrokTrebuchet, GROK_TREBUCHET } from "./siege/grokTrebuchet";
import { createTractionTrebuchet, TRACTION_TREBUCHET } from "./siege/tractionTrebuchet";
import { B2, createB2 } from "./vehicles/b2Bomber";
import { B29, createB29 } from "./vehicles/b29Bomber";
import { BENZ_MOTORWAGEN, createBenzMotorwagen } from "./vehicles/benzMotorwagen";
import { createTigerTank, TIGER_I } from "./vehicles/tigerTank";
import { createWrightFlyer, WRIGHT_FLYER } from "./vehicles/wrightFlyer";
import { createMedievalWellModel, MEDIEVAL_WELL } from "./wells/medievalWell";
import { createLowMedievalWellModel } from "./wells/medievalWellLow";
import { createPublicWaterBasinModel } from "./wells/publicWaterBasin";
import { PUBLIC_WATER_BASINS, WATER_BASIN_KINDS } from "./wells/publicWaterBasinSpec";
import { createMedievalLumberYardModel, MEDIEVAL_LUMBER_YARD } from "./yards/medievalLumberYard";

function single<Args extends unknown[] = []>(
  family: string,
  author: ModelVariant["author"],
  create: ModelVariant<Args>["create"]
): ModelVariant<Args> {
  return { id: variantId(family, "default", author), family, level: "default", author, create };
}

/** Objects the editor places by hand; CE draws them at their BV meter scale. */
export const OBJECT_VARIANTS = [
  ...PLACEABLE_OBJECTS.map(object => single(`object.${object.id}`, object.author, object.create)),
  // The low-bank watermills built in Blender (docs/plan/mv-blender-models.md §48), adopted by CE.
  ...LOW_BANK_WATER_MILLS.map(
    (spec): ModelVariant => ({
      id: variantId(`object.${spec.id}`, "default", "Claude Opus 5.5", "blender"),
      family: `object.${spec.id}`,
      level: "default",
      author: "Claude Opus 5.5",
      edition: "blender",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => createBlenderWaterMill(spec)
    })
  ),
  // The post mill and tower mill built in Blender (docs/plan/mv-blender-models.md §46), adopted by CE.
  ...(["post", "tower"] as const).map(
    (kind): ModelVariant => ({
      id: variantId(`object.${kind}Mill`, "default", "Claude Opus 5.5", "blender"),
      family: `object.${kind}Mill`,
      level: "default",
      author: "Claude Opus 5.5",
      edition: "blender",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => createBlenderWindmill(kind)
    })
  ),
  {
    id: variantId("object.trebuchet", "high", GROK_TREBUCHET.author),
    family: "object.trebuchet",
    level: "high",
    author: GROK_TREBUCHET.author,
    credits: [
      {
        author: GROK_TREBUCHET.author,
        date: "2026-11-15",
        note: "High hinged-counterweight trebuchet for Model Viewer. CE keeps the Codex default."
      }
    ],
    create: createGrokTrebuchet
  },
  {
    id: variantId("object.tigerI", "high", TIGER_I.author),
    family: "object.tigerI",
    level: "high",
    author: TIGER_I.author,
    credits: [{ author: TIGER_I.author, date: "2026-11-18", note: TIGER_I.highNote }],
    create: () => createTigerTank("high")
  },
  {
    id: variantId("object.b29", "high", B29.author),
    family: "object.b29",
    level: "high",
    author: B29.author,
    credits: [{ author: B29.author, date: "2026-11-18", note: B29.highNote }],
    create: () => createB29("high")
  },
  {
    id: variantId("object.b2", "high", B2.author),
    family: "object.b2",
    level: "high",
    author: B2.author,
    credits: [{ author: B2.author, date: "2026-11-18", note: B2.highNote }],
    create: () => createB2("high")
  },
  {
    id: variantId("object.wrightFlyer", "high", WRIGHT_FLYER.author),
    family: "object.wrightFlyer",
    level: "high",
    author: WRIGHT_FLYER.author,
    credits: [{ author: WRIGHT_FLYER.author, date: "2026-11-19", note: WRIGHT_FLYER.highNote }],
    create: () => createWrightFlyer("high")
  },
  {
    id: variantId("object.benzMotorwagen", "high", BENZ_MOTORWAGEN.author),
    family: "object.benzMotorwagen",
    level: "high",
    author: BENZ_MOTORWAGEN.author,
    credits: [{ author: BENZ_MOTORWAGEN.author, date: "2026-11-19", note: BENZ_MOTORWAGEN.highNote }],
    create: () => createBenzMotorwagen("high")
  },
  {
    id: variantId("object.tractionTrebuchet", "high", TRACTION_TREBUCHET.author),
    family: "object.tractionTrebuchet",
    level: "high",
    author: TRACTION_TREBUCHET.author,
    credits: [{ author: TRACTION_TREBUCHET.author, date: "2026-11-20", note: TRACTION_TREBUCHET.highNote }],
    create: () => createTractionTrebuchet("high")
  },
  {
    id: variantId("object.bombard", "high", BOMBARD.author),
    family: "object.bombard",
    level: "high",
    author: BOMBARD.author,
    credits: [{ author: BOMBARD.author, date: "2026-11-20", note: BOMBARD.highNote }],
    create: () => createBombard("high")
  }
];

/** The late medieval draw well built in Blender (docs/plan/mv-blender-models.md §6), adopted by CE. */
const BLENDER_WELL: ModelVariant = {
  id: variantId("well.medieval", "default", "Claude Opus 5.5", "blender"),
  family: "well.medieval",
  level: "default",
  author: "Claude Opus 5.5",
  edition: "blender",
  credits: [
    {
      author: "Claude Opus 5.5",
      date: "2026-12-10",
      note: "Late medieval town draw well built in Blender 5.3.1 from a bpy script (assets-src/models/well.py)"
    }
  ],
  create: () => blenderModelMeshes(medievalWellBlender as unknown as BlenderModelData)
};

/** The public fountain basin built in Blender (docs/plan/mv-blender-models.md §41), adopted by CE. */
const BLENDER_BASIN: ModelVariant = {
  id: variantId("well.publicBasin", "default", "Claude Opus 5.5", "blender"),
  family: "well.publicBasin",
  level: "default",
  author: "Claude Opus 5.5",
  edition: "blender",
  credits: [
    {
      author: "Claude Opus 5.5",
      date: "2026-12-30",
      note: "Octagonal slab basin with iron clamps round a column with four bronze spouts, built in Blender 5.3.1 (assets-src/models/basin.py)"
    }
  ],
  create: () => blenderModelMeshes(publicBasinBlender as unknown as BlenderModelData)
};

export const WELL_VARIANTS = [
  single("well.medieval", MEDIEVAL_WELL.author, createMedievalWellModel),
  {
    id: variantId("well.medieval", "low", DEFAULT_AUTHOR),
    family: "well.medieval",
    level: "low",
    author: DEFAULT_AUTHOR,
    create: createLowMedievalWellModel
  },
  BLENDER_WELL,
  BLENDER_BASIN,
  ...WATER_BASIN_KINDS.map(kind =>
    single(`well.${kind}`, PUBLIC_WATER_BASINS[kind].author, () => createPublicWaterBasinModel(kind))
  )
];

export const YARD_VARIANTS = [
  single("yard.lumber", MEDIEVAL_LUMBER_YARD.author, createMedievalLumberYardModel),
  single("siege.early-field-cannon", EARLY_FIELD_CANNON.author, createEarlyFieldCannonModel)
];

export const CONTAINER_VARIANTS: ModelVariant[] = [
  ...CONTAINER_KINDS.flatMap(kind =>
    CONTAINER_STATES.map(state =>
      single(`container.${kind}-${state}`, MEDIEVAL_CONTAINERS[kind].author, () =>
        createMedievalContainerModel(kind, state)
      )
    )
  ),
  // The quay's closed cask and crate built in Blender (docs/plan/mv-blender-models.md §44), adopted by CE.
  ...(
    [
      ["container.barrel-closed", barrelBlender, "Headed and hooped puncheon"],
      [
        "container.crate-closed",
        crateBlender,
        "Nailed board crate with battened ends, rope handles and a merchant's mark"
      ]
    ] as const
  ).map(
    ([family, data, note]): ModelVariant => ({
      id: variantId(family, "default", "Claude Opus 5.5", "blender"),
      family,
      level: "default",
      author: "Claude Opus 5.5" as const,
      edition: "blender",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: `${note}, built in Blender 5.3.1` }],
      create: () => blenderModelMeshes(data as unknown as BlenderModelData)
    })
  )
];

/** The late medieval churchyard wall module built in Blender (docs/plan/mv-blender-models.md §9), adopted by CE. */
const BLENDER_CHURCHYARD_WALL: ModelVariant = {
  id: variantId("cemetery.high_stone_wall", "default", "Claude Opus 5.5", "blender"),
  family: "cemetery.high_stone_wall",
  level: "default",
  author: "Claude Opus 5.5",
  edition: "blender",
  credits: [
    {
      author: "Claude Opus 5.5",
      date: "2026-12-10",
      note: "4 m module of coursed rubble churchyard wall with saddleback coping, built in Blender 5.3.1 (assets-src/models/churchyard_wall.py)"
    }
  ],
  create: () => blenderModelMeshes(churchyardWallBlender as unknown as BlenderModelData)
};

/** One bay of a late medieval churchyard gallery built in Blender (docs/plan/mv-blender-models.md §25), adopted by CE. */
const BLENDER_CEMETERY_GALLERY: ModelVariant = {
  id: variantId("cemetery.mourning_cloister", "default", "Claude Opus 5.6", "blender"),
  family: "cemetery.mourning_cloister",
  level: "default",
  author: "Claude Opus 5.6",
  edition: "blender",
  credits: [
    {
      author: "Claude Opus 5.6",
      date: "2026-12-29",
      note: "One 2.5 x 2 m bay of an arcaded churchyard walk under a timber loft, built in Blender 5.3.1 (assets-src/models/cemetery_gallery.py)"
    }
  ],
  create: () => blenderModelMeshes(cemeteryGalleryBlender as unknown as BlenderModelData)
};

/** Cemetery and friary models record no author; every unattributed BV model was made with Codex. */
export const CEMETERY_VARIANTS = CEMETERY_PROP_KINDS.flatMap(kind => {
  const detail = CEMETERY_HIGH_DETAILS[kind];
  return [
    single(`cemetery.${kind}`, DEFAULT_AUTHOR, () => createCemeteryProp(kind)),
    ...(detail
      ? (["low", "high"] as const).map(level => ({
          id: variantId(`cemetery.${kind}`, level, DEFAULT_AUTHOR),
          family: `cemetery.${kind}`,
          level,
          author: DEFAULT_AUTHOR,
          ...(level === "high" && detail.basedOn ? { basedOn: detail.basedOn } : {}),
          create: () =>
            level === "low" ? createCemeteryProp(kind) : assembleCivicHallParts(`${kind}-high`, detail.parts())
        }))
      : []),
    ...(kind === "high_stone_wall" ? [BLENDER_CHURCHYARD_WALL] : []),
    ...(kind === "mourning_cloister" ? [BLENDER_CEMETERY_GALLERY] : [])
  ];
});

export const FRIARY_VARIANTS = [
  {
    ...single<Parameters<typeof createFriary>>("monastery.friary", DEFAULT_AUTHOR, (plan, elevation, bottom, options) =>
      createFriary(plan, elevation, bottom, { ...options, architectureQuality: "low" })
    ),
    // Vegetation quality is independent of the architectural assembly.
    basedOn: [
      variantId("tree.garden-parkland", "low", DEFAULT_AUTHOR),
      variantId("well.medieval", "low", DEFAULT_AUTHOR)
    ]
  },
  ...(["low", "high"] as const).map(level => ({
    id: variantId("monastery.friary", level, DEFAULT_AUTHOR),
    family: "monastery.friary",
    level,
    author: DEFAULT_AUTHOR,
    basedOn: [
      variantId("tree.garden-parkland", "low", DEFAULT_AUTHOR),
      variantId("well.medieval", "low", DEFAULT_AUTHOR)
    ],
    create: (...[plan, elevation, bottom, options]: Parameters<typeof createFriary>) =>
      createFriary(plan, elevation, bottom, { ...options, architectureQuality: level })
  }))
];

/**
 * The Latin and Orthodox religious houses on Blender parts (blenderMonastery.ts, mv-blender-variable-kits.md V6): the same fitted
 * plan, site parts and well; the church, ranges, towers, gatehouse, cloister and wall are Claude Opus 5.5's.
 */
const BLENDER_MONASTERY_VARIANTS = (["friary", "abbey", "orthodoxMonastery"] as const).flatMap(kind =>
  (["low", "high"] as const).map(level => ({
    id: variantId(`monastery.${kind}`, level, BLENDER_MONASTERY_AUTHOR, "blender"),
    family: `monastery.${kind}`,
    level,
    author: BLENDER_MONASTERY_AUTHOR,
    edition: "blender",
    basedOn: [
      variantId("tree.garden-parkland", "low", DEFAULT_AUTHOR),
      variantId("well.medieval", "low", DEFAULT_AUTHOR)
    ],
    create: (
      plan = monasteryPreviewPlan(kind),
      elevation = 0,
      bottom = elevation,
      options: Parameters<typeof createMonastery>[3] = {}
    ) => createMonastery(plan, elevation, bottom, { ...options, architectureQuality: level, architecture: "blender" })
  }))
);

/** Every generated religious-house programme uses the same BV and CE assembly. */
export const MONASTERY_VARIANTS = [
  ...FRIARY_VARIANTS,
  ...(["abbey", "orthodoxMonastery"] as const).flatMap(kind =>
    (["low", "high"] as const).map(level => ({
      id: variantId(`monastery.${kind}`, level, DEFAULT_AUTHOR),
      family: `monastery.${kind}`,
      level,
      author: DEFAULT_AUTHOR,
      basedOn: [
        variantId("tree.garden-parkland", "low", DEFAULT_AUTHOR),
        variantId("well.medieval", "low", DEFAULT_AUTHOR)
      ],
      create: (
        plan = monasteryPreviewPlan(kind),
        elevation = 0,
        bottom = elevation,
        options: Parameters<typeof createMonastery>[3] = {}
      ) => createMonastery(plan, elevation, bottom, { ...options, architectureQuality: level })
    }))
  ),
  ...(["abbey", "orthodoxMonastery"] as const).map(kind => ({
    ...single<Parameters<typeof createMonastery>>(
      `monastery.${kind}`,
      DEFAULT_AUTHOR,
      (plan = monasteryPreviewPlan(kind), elevation, bottom, options) =>
        createMonastery(plan, elevation, bottom, { ...options, architectureQuality: "low" })
    ),
    basedOn: [
      variantId("tree.garden-parkland", "low", DEFAULT_AUTHOR),
      variantId("well.medieval", "low", DEFAULT_AUTHOR)
    ]
  })),
  ...BLENDER_MONASTERY_VARIANTS
];

/** Citadel and inn buildings sized from saved CE plans; quality tiers follow the house tiers. */
export const GARRISON_VARIANTS = tiers("facility.garrison", DEFAULT_AUTHOR, createGarrisonBuilding);
export const LODGING_VARIANTS = tiers("facility.courtyard-lodging", DEFAULT_AUTHOR, createCourtyardLodging);
export const RAVELIN_VARIANTS = tiers("facility.citadel-ravelin", DEFAULT_AUTHOR, createCitadelRavelin);

/** River bridges built to each crossing's span, deck heights and movable opening. */
export const BRIDGE_VARIANTS: ModelVariant<[ModularBridgeSpec]>[] = [
  ...(["high", "low"] as const).map(level => ({
    id: variantId("bridge.modular", level, DEFAULT_AUTHOR),
    family: "bridge.modular",
    level,
    author: DEFAULT_AUTHOR,
    create: (spec: ModularBridgeSpec) => createModularBridge(spec, level)
  })),
  // The same layout from the Blender-built parts (docs/plan/mv-blender-models.md §49), adopted by CE.
  ...(["high", "low"] as const).map(
    (level): ModelVariant<[ModularBridgeSpec]> => ({
      id: variantId("bridge.modular", level, "Claude Opus 5.5", "blender"),
      family: "bridge.modular",
      level,
      author: "Claude Opus 5.5",
      edition: "blender",
      credits: [
        { author: "Claude Opus 5.5", date: "2026-12-30", note: "Bridge parts built in Blender 5.3.1, laid out by CE" }
      ],
      create: spec => createModularBridge(spec, level, blenderBridgeKit(level))
    })
  )
];

/** Bank-supported rope bridges available for future CE clearance-based selection. */
export const SUSPENSION_BRIDGE_VARIANTS: ModelVariant<[SuspensionBridgeSpec]>[] = (["low", "high"] as const).map(
  level => ({
    id: variantId("bridge.suspension", level, SUSPENSION_BRIDGE.author),
    family: "bridge.suspension",
    level,
    author: SUSPENSION_BRIDGE.author,
    create: spec => createSuspensionBridge(spec, level)
  })
);
