import type * as THREE from "three";
import type { TreeAppearanceOptions } from "@/buildings/landscape/treeSeasonLayers";
import type { TreeSpecies } from "@/buildings/landscape/trees";
import { TREE_VARIANTS, treeFamily, treeLevel } from "@/buildings/landscape/treeVariants";
import { ENCLOSED_GUILD_TRADES } from "@/buildings/medieval/enclosedGuildTrades";
import { MEDIEVAL_VARIANTS, medievalFamily } from "@/buildings/medieval/medievalVariants";
import type { MedievalModel } from "@/buildings/medieval/modelKit";
import { WORKHOME_TRADE_COMBINATIONS } from "@/buildings/medieval/workhomeTradeProfiles";
import type { ModelVariant, ModelVariantInfo } from "@/buildings/modelVariants";
import { familyVariants } from "@/buildings/variants";
import type { BvDefinition } from "./three/bvInstances";

export interface Adoption {
  variant: string;
  since: string;
  note?: string;
}

/** The low tier taken from the Blender tree itself. */
function distantTree(species: string): Adoption {
  return {
    variant: `tree.${species}@low#claude-opus-5.6~distant`,
    since: "2026-12-28",
    note: "Outline, light and colours of the nearer tiers in about a hundred triangles while in leaf, a quarter to a half of the tree it replaces"
  };
}

/**
 * The developer's choice of BV variant for each family and level CE draws. Only levels with
 * competing variants need an entry; a level with a single variant adopts it implicitly.
 */
export const CE_ADOPTION: Record<string, Record<string, Adoption>> = {
  "tree.garden-parkland": {
    low: distantTree("garden-parkland"),
    high: {
      variant: "tree.garden-parkland@high#claude-opus-5.6~blender",
      since: "2026-12-26",
      note: "Textured leaf sprays look finer than the enlarged single leaves of the Codex high tier, with a tenth of its triangles (21,626 to 2,114)"
    },
    ultra: {
      variant: "tree.garden-parkland@ultra#claude-opus-5.6~blender",
      since: "2026-12-26",
      note: "Textured leaf sprays on the same branches, chosen over the Codex tree side by side; 84,098 to 7,154 triangles"
    },
    medium: {
      variant: "tree.garden-parkland@medium#claude-opus-5.6~blender",
      since: "2026-12-26",
      note: "Leaves and twigs from the high tier's atlas, so 120 m no longer turns leaf sprays into facets; 2,043 to 518 triangles in leaf, 2,380 to 518 in winter"
    }
  },
  ...Object.fromEntries(
    (["european-beech", "pedunculate-oak"] as const).map(species => [
      `tree.${species}`,
      {
        low: distantTree(species),
        ...Object.fromEntries(
          (["medium", "high", "ultra"] as const).map(level => [
            level,
            {
              variant: `tree.${species}@${level}#claude-opus-5.6~blender`,
              since: "2026-12-26",
              note: "Textured sprays and bark beside the Blender lime of the same wood, with a tenth of the single-leaf triangles"
            }
          ])
        )
      }
    ])
  ),
  // The trees of the other biomes (docs/plan/ce-biome-blender-trees.md).
  ...Object.fromEntries(
    (
      [
        "norway-spruce",
        "silver-birch",
        "european-hornbeam",
        "scots-pine",
        "silver-fir",
        "western-red-cedar",
        "black-alder",
        "rowan",
        "canary-pine",
        "olive",
        "date-palm",
        "umbrella-thorn",
        "saxaul",
        "tamarisk",
        "kapok",
        "red-mangrove",
        // Of churchyards, tombs and parks.
        "sacred-yew",
        "mediterranean-cypress",
        "oriental-evergreen",
        "sacred-bodhi-and-fig",
        "peaceful-willow",
        // Of backyards; the plum stands only in the model viewer.
        "domestic-apple",
        "european-pear",
        "european-plum"
      ] as const
    ).map(species => [
      `tree.${species}`,
      {
        low: distantTree(species),
        ...Object.fromEntries(
          (["medium", "high", "ultra"] as const).map(level => [
            level,
            {
              variant: `tree.${species}@${level}#claude-opus-5.6~blender`,
              since: "2026-12-28",
              note: "Textured foliage and bark, as in the temperate woods, so that a change of biome keeps the same look"
            }
          ])
        )
      }
    ])
  ),
  // The nearer tiers of these have no rival.
  ...Object.fromEntries(
    (["edo-higan-cherry", "japanese-maple", "ginkgo", "japanese-zelkova"] as const).map(species => [
      `tree.${species}`,
      { low: distantTree(species) }
    ])
  ),
  "ship.galleon": {
    low: {
      variant: "ship.galleon@low#codex-gpt-6.1-sol",
      since: "2026-11-03",
      note: "Explicit Low tier; CE ships still request the compatibility default"
    },
    high: {
      variant: "ship.galleon@high#codex-gpt-6.1-sol",
      since: "2026-11-03",
      note: "Codex High candidate; existing CE placement still requests default"
    },
    default: {
      variant: "ship.galleon@default#codex-gpt-6.1-sol",
      since: "2026-10-29",
      note: "Recorded as found. CE sizes ships by the hull-topsides mesh, which the Opus galleon does not name"
    }
  },
  ...Object.fromEntries(
    [
      "dedicated-butchery",
      "dedicated-chandlery",
      "dedicated-metalwares",
      "dedicated-fishmongery",
      "dedicated-cutlery",
      "dedicated-lime-tile-yard",
      "dedicated-glaziers-workshop"
    ].map(trade => [
      `medieval.trade-workshop.${trade}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.trade-workshop.${trade}@${level}#claude-opus-5.5`,
            since: "2026-11-12",
            note: "Opus fourteenth-century town-trade plot; the Codex block study failed the grounding and envelope contract"
          }
        ])
      )
    ])
  ),
  // The smithy after Newington (docs/plan/ce-outskirts-workshop-sizes.md S2) on its 10 x 8 m envelope, rebuilt in
  // Blender (docs/plan/mv-blender-models.md §11).
  "medieval.trade-workshop.dedicated-smithy": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-smithy@${level}#claude-opus-5.5~blender`,
        since: "2026-12-10",
        note: "Blender-built Newington smithy: daub on rubble footings, stone slates, louvre, two raised hearths with lever bellows, anvil on stone, trough, fuel store, wattled yard; 10 x 8 m"
      }
    ])
  ),
  // The ropewalk of every CE length, rebuilt in Blender (docs/plan/mv-blender-models.md §34) on the Opus plots.
  ...Object.fromEntries(
    ["", "-108", "-180", "-300"].map(length => [
      `medieval.trade-workshop.dedicated-ropewalk${length}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.trade-workshop.dedicated-ropewalk${length}@${level}#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Blender-built hand ropewalk: boarded hemp house with hackling bench, pentice over the great wheel and breast-board, stakes, yarns, top and traveller; same plot and door"
          }
        ])
      )
    ])
  ),
  // The Opus shop-house (docs/plan/bv-workhome-facade-variation.md W3). A placement saved before it keeps the Codex
  // study it was sized on (placementDefinition's "codex" presentation).
  ...Object.fromEntries(
    WORKHOME_TRADE_COMBINATIONS.map(({ role, form }) => [
      `medieval.trade-workhome.workhome-${form}.${role}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.trade-workhome.workhome-${form}.${role}@${level}#claude-opus-5.5`,
            since: "2026-11-18",
            note: "Opus street-front shop-house on the Codex envelope; the Codex interior ledger is not drawn"
          }
        ])
      )
    ])
  ),
  ...Object.fromEntries(
    ["town-curtain-wall", "town-mural-tower", "town-gate"].map(study => [
      `town-wall.${study}`,
      {
        default: {
          variant: `town-wall.${study}@default#codex-gpt-6.1-sol`,
          since: "2026-10-29",
          note: "Recorded as found. CE's circuit parts are cut from the Codex studies; Grok's are BV-only"
        }
      }
    ])
  ),
  "ship.ship-of-the-line": {
    high: {
      variant: "ship.ship-of-the-line@high#claude-opus-5.5",
      since: "2026-11-26",
      note: "Claude Opus 5.5 HMS Victory is the default by user instruction; Grok 4.7 stays a BV comparison edition"
    }
  },
  "ship.trireme": {
    high: {
      variant: "ship.trireme@high#grok-4.7",
      since: "2026-11-19",
      note: "Claude Opus 5.5 and Gemini 4 Neon High/Low are BV comparison editions. CE keeps the Grok 4.7 High it was sized on."
    },
    low: {
      variant: "ship.trireme@low#claude-opus-5.5",
      since: "2026-11-25",
      note: "BV comparison tier; CE places only the High tier."
    }
  },
  // The harbour cranes on Blender parts, fitted to the same cargo-quay dimensions (mv-blender-variable-kits.md §4.2b).
  // The Codex High and Grok 4.7 High stay BV comparison editions; a Roman quay has its own crane on shear legs.
  ...Object.fromEntries(
    (["treadwheel", "winch", "roman"] as const).map(kind => [
      `medieval.harbor-${kind}-crane`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.harbor-${kind}-crane@${level}#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Blender open post crane: plinth, cross sills and struts, treadwheel or winch, sheave and hook; jib and ropes fitted to the quay's reach and heights"
          }
        ])
      )
    ])
  ),
  // Kit houses on the measured, possibly skewed lot outline (docs/plan/house-kit.md §5).
  "house.polygon": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `house.polygon@${level}#claude-opus-5.5`,
        since: "2026-12-10",
        note: "Opus kit house: level ridge over the measured outline, eaves, jettied street front, set-in openings"
      }
    ])
  ),
  "medieval.trade-workshop.dedicated-bakehouse": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-bakehouse@${level}#claude-opus-5.5~blender`,
        since: "2026-12-10",
        note: "Blender-built stone bakehouse with its domed oven outside the gable and a faggot shed; same 14.5 x 10.5 m site"
      }
    ])
  ),
  "medieval.trade-workshop.dedicated-wet-tannery": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-wet-tannery@${level}#claude-opus-5.5~blender`,
        since: "2026-12-10",
        note: "Blender-built tannery yard: timber-lined lime and tan pits, beam house, drying shed, bark and lime lean-to; same contract"
      }
    ])
  ),
  // Overrides the Opus town-trade entry above: the Blender pewterer's plot (docs/plan/mv-blender-models.md §10).
  "medieval.trade-workshop.dedicated-metalwares": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-metalwares@${level}#claude-opus-5.5~blender`,
        since: "2026-12-10",
        note: "Blender-built pewterer's plot: jettied shop-house with stall-board, yard, workhouse with melting hearth, moulds and wheel-driven lathe; same plot"
      }
    ])
  ),
  // Overrides the Opus town-trade entry above: the Blender fishmonger's plot (docs/plan/mv-blender-models.md §15).
  "medieval.trade-workshop.dedicated-fishmongery": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-fishmongery@${level}#claude-opus-5.5~blender`,
        since: "2026-12-11",
        note: "Blender-built fishmonger's plot: shop with let-down stalls and stone fishboards, side gateway, fish house with herring barrels and salt, splitting table and stockfish rack; same plot"
      }
    ])
  ),
  "medieval.market-produce-stall": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.market-produce-stall@${level}#claude-opus-5.5~blender`,
        since: "2026-12-11",
        note: "Blender-built produce stall: trestle board under a striped linen awning on braced posts, baskets of apples, onions and peas, cabbages, leeks, a hand balance, sacks and a pannier behind (docs/plan/mv-blender-models.md §16)"
      }
    ])
  ),
  "medieval.market-bread-stall": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.market-bread-stall@${level}#claude-opus-5.5~blender`,
        since: "2026-12-11",
        note: "Blender-built bread stall: trestle board on a clean cloth under a palette-dyed awning, brown tourtes, a basket of white loaves, wheaten and farthing loaves in rows, covered stock baskets and a handcart (docs/plan/mv-blender-models.md §17)"
      }
    ])
  ),
  "medieval.permanent-town-gallows": Object.fromEntries(
    (["low", "high", "default"] as const).map(level => [
      level,
      {
        variant: `medieval.permanent-town-gallows@${level}#claude-opus-5.5~blender`,
        since: "2026-12-30",
        note: "Blender-built masonry gallows: three rubble pillars joined by low walls, oak beams across their heads, a ladder; empty (docs/plan/mv-blender-models.md §35)"
      }
    ])
  ),
  ...Object.fromEntries(
    ENCLOSED_GUILD_TRADES.map(({ id: role }) => [
      `medieval.trade-hall.guild-market-arcade.${role}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.trade-hall.guild-market-arcade.${role}@${level}#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Blender-built market-side guildhall: stone arcade of pointed arches, close-studded upper hall, tiled roof, outside east stair; same doors, stair and plan (docs/plan/mv-blender-models.md §37)"
          }
        ])
      )
    ])
  ),
  "medieval.potters-workshop": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.potters-workshop@${level}#claude-opus-5.5~blender`,
        since: "2026-12-30",
        note: "Blender-built pottery: framed shed with kick wheel and shelves of green pots, two-flued updraught kiln, fuel, wasters, clay heap and soaking pit, drying boards (docs/plan/mv-blender-models.md §43)"
      }
    ])
  ),
  "medieval.early-printing-workshop": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.early-printing-workshop@${level}#claude-opus-5.5~blender`,
        since: "2026-12-30",
        note: "Blender-built printing workshop: framed room with open windows, common press, ink block, compositors' frames, paper bank and drying lines (docs/plan/mv-blender-models.md §39)"
      }
    ])
  ),
  ...Object.fromEntries(
    ENCLOSED_GUILD_TRADES.map(({ id: role }) => [
      `medieval.trade-hall.guild-enclosed.${role}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.trade-hall.guild-enclosed.${role}@${level}#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Blender-built enclosed guildhall: stone ground storey with street and back doors, close-studded upper hall, return stair; same body, doors, stair and routes (docs/plan/mv-blender-models.md §45)"
          }
        ])
      )
    ])
  ),
  ...Object.fromEntries(
    ["baking", "cutlery", "metalwares", "glazing", "chandlery", "fishmongery", "butchery"].map(trade => [
      `medieval.trade-workshop.rear-works.${trade}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.trade-workshop.rear-works.${trade}@${level}#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Rear works shed laid out by CE with the trade's furnace, oven, benches and stock built in Blender (docs/plan/mv-blender-models.md §50)"
          }
        ])
      )
    ])
  ),
  "medieval.village-chapel": Object.fromEntries(
    (["low", "high", "default"] as const).map(level => [
      level,
      {
        variant: `medieval.village-chapel@${level}#claude-opus-5.5~blender`,
        since: "2026-12-11",
        note: "Blender-built two-cell rubble chapel with ashlar dressings, lancets, west and south doors and a double bellcote on the west gable (docs/plan/mv-blender-models.md §22)"
      }
    ])
  ),
  // Overrides the Opus town-trade entry above: the Blender tallow chandler's plot (docs/plan/mv-blender-models.md §20).
  "medieval.trade-workshop.dedicated-chandlery": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-chandlery@${level}#claude-opus-5.5~blender`,
        since: "2026-12-11",
        note: "Blender-built tallow chandler's plot: jettied shop-house with candle bunches and soap on the stall-board, stone melting house with the tallow copper and strainer, open dipping shed with a warm trough and broach frames; same plot"
      }
    ])
  ),
  // Override the Opus town-trade entries above: the Blender butcher's and cutler's plots (docs/plan/mv-blender-models.md
  // §23-24).
  "medieval.trade-workshop.dedicated-butchery": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-butchery@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built butcher's plot: jettied shop-house with two stall-boards and hook rails, framed slaughterhouse with open bays and windlass, scalding shed, wattled pen, hide store and a gutter out through the stock gate; same plot"
      }
    ])
  ),
  "medieval.trade-workshop.dedicated-cutlery": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-cutlery@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built cutler's plot: gable-fronted jettied shop-house with racked knives, stone forge, open shed with crank-turned grindstone and hafting bench, horn soaking and drying in the yard; same plot"
      }
    ])
  ),
  "medieval.lych-gate": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.lych-gate@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built two-bay crown-post lych-gate after Boughton Monchelsea, the way through open between a bench and a stone coffin rest; same footprint (docs/plan/mv-blender-models.md §26)"
      }
    ])
  ),
  "medieval.churchyard-cross": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.churchyard-cross@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built stepped churchyard cross: three octagonal steps, broached socket stone, tapering octagonal shaft, knop and cross; same 2.4 m footprint (docs/plan/mv-blender-models.md §27)"
      }
    ])
  ),
  ...Object.fromEntries(
    ["market-fish-table", "market-fish-booth"].map(id => [
      `medieval.${id}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.${id}@${level}#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Blender-built fish pitch: fish on boards and stone, live and salted fish in tubs, eels, stockfish; the booth shuts with its two shutters (docs/plan/mv-blender-models.md §36)"
          }
        ])
      )
    ])
  ),
  "medieval.market-grain-table": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.market-grain-table@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built grain and cheese table: bins of wheat and rye, struck bushel and peck, cheeses, open sacks, a palette-dyed front cloth; same pitch (docs/plan/mv-blender-models.md §28)"
      }
    ])
  ),
  "medieval.town-church-parish": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.town-church-parish@${level}#claude-opus-5.5~blender`,
        since: "2026-12-30",
        note: "Blender-built market-town church: four-bay nave, lower chancel, west tower with a pyramidal tiled cap, south porch; same plan and doors (docs/plan/mv-blender-models.md §40)"
      }
    ])
  ),
  "medieval.town-church-large": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.town-church-large@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built 15th-century town church: clerestoried nave, battlemented aisles, west tower with a leaded spire, two-storeyed south porch; same footprint, height and doors (docs/plan/mv-blender-models.md §33)"
      }
    ])
  ),
  "medieval.stone-cottage": Object.fromEntries(
    (["low", "high", "default"] as const).map(level => [
      level,
      {
        variant: `medieval.stone-cottage@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built keeper's cottage: rubble walls, hipped thatch without a chimney, tools by the door, at its real 6 x 5 m (docs/plan/mv-blender-models.md §32)"
      }
    ])
  ),
  "medieval.market-goods-booth": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.market-goods-booth@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built cloth booth: striped ridged cover, folded and rolled cloths, an opened length with the measuring rod; Low and High share one 4.6 x 3.5 m pitch and look (docs/plan/mv-blender-models.md §31)"
      }
    ])
  ),
  ...Object.fromEntries(
    ["market-cross-stepped", "pillory-and-stocks"].map(id => [
      `medieval.${id}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `medieval.${id}@${level}#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Blender-built market-place furniture: stepped cross with a lantern head, or the pillory on its stage with stocks and bench (docs/plan/mv-blender-models.md §42)"
          }
        ])
      )
    ])
  ),
  "medieval.market-cross-canopied": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.market-cross-canopied@${level}#claude-opus-5.6~blender`,
        since: "2026-12-29",
        note: "Blender-built canopied market cross: octagon of buttressed piers and flat pointed arches, battlemented parapet, middle column with bench, leaded roof and cross; same 5.8 m steps and height (docs/plan/mv-blender-models.md §29)"
      }
    ])
  ),
  "cemetery.mourning_cloister": {
    default: {
      variant: "cemetery.mourning_cloister@default#claude-opus-5.6~blender",
      since: "2026-12-29",
      note: "Blender-built bay of a churchyard gallery at life size on CE's 2.5 x 2 m plot; the earlier 6 x 5.6 m walk was squeezed into it (docs/plan/mv-blender-models.md §25)"
    }
  },
  // Overrides the Opus town-trade entry above: the Blender lime and tile works (docs/plan/mv-blender-models.md §18).
  "medieval.trade-workshop.dedicated-lime-tile-yard": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-lime-tile-yard@${level}#claude-opus-5.5~blender`,
        since: "2026-12-11",
        note: "Blender-built lime and tile works: two-flued tile kiln banked with earth, round lime kiln with ramp and draw hole, thatched drying shed, brick hacks, moulding shelter, clay pit, fuel and fired stock; same plot"
      }
    ])
  ),
  "medieval.trade-workshop.dedicated-cooperage": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-cooperage@${level}#claude-opus-5.5~blender`,
        since: "2026-12-10",
        note: "Blender-built cooperage: open work shed with shaving horse, jointer and raising, firing over a cresset outside, stick-stacked staves, hoops and finished casks; same contract (docs/plan/mv-blender-models.md)"
      }
    ])
  ),
  "medieval.trade-workshop.dedicated-horse-mill": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.trade-workshop.dedicated-horse-mill@${level}#claude-opus-5.5~blender`,
        since: "2026-12-11",
        note: "Blender-built horse mill: framed mill house on a stone plinth, upright shaft with crown wheel and two sweeps over the horse walk, layshaft to overdriven stones on a hurst; same 12 x 11 m house and cart door (docs/plan/mv-blender-models.md)"
      }
    ])
  ),
  "medieval.ale-brewhouse": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.ale-brewhouse@${level}#claude-opus-5.5~blender`,
        since: "2026-12-10",
        note: "Blender-built rubble-stone ale brewhouse with furnace stack, ridge louvre and a firewood and cask lean-to; same site"
      }
    ])
  ),
  ...Object.fromEntries(
    ["container.barrel-closed", "container.crate-closed"].map(family => [
      family,
      {
        default: {
          variant: `${family}@default#claude-opus-5.5~blender`,
          since: "2026-12-30",
          note: "Blender-built quay cargo: a headed puncheon or a battened board crate (docs/plan/mv-blender-models.md §44)"
        }
      }
    ])
  ),
  ...Object.fromEntries(
    ["object.postMill", "object.towerMill"].map(family => [
      family,
      {
        default: {
          variant: `${family}@default#claude-opus-5.5~blender`,
          since: "2026-12-30",
          note: "Blender-built windmill: the turning body or cap with its four common sails in the sail-assembly group (docs/plan/mv-blender-models.md §46)"
        }
      }
    ])
  ),
  ...Object.fromEntries(
    ["ship.caravel", "ship.sloop", "ship.barge"].map(family => [
      family,
      {
        default: {
          variant: `${family}@default#claude-opus-5.5~blender`,
          since: "2026-12-30",
          note: "Blender-built ship: the hull named hull-topsides, which CE scales to, and the rest with sails set or furled (docs/plan/mv-blender-models.md §47)"
        }
      }
    ])
  ),
  ...Object.fromEntries(
    ["Shallow", "Deep"].flatMap(drop =>
      ["Forward", "Reverse"].map(flow => [
        `object.waterMillLowBank${drop}${flow}`,
        {
          default: {
            variant: `object.waterMillLowBank${drop}${flow}@default#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Blender-built watermill: stone and timber mill house, undershot wheel, shaft, race walls and sluice fitted to the bank and wheel (docs/plan/mv-blender-models.md §48)"
          }
        }
      ])
    )
  ),
  "bridge.modular": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `bridge.modular@${level}#claude-opus-5.5~blender`,
        since: "2026-12-30",
        note: "Blender-built bridge parts (arched stone bay, parapet and cutwater pier; timber bay, bent and post) laid out by CE to each crossing (docs/plan/mv-blender-models.md §49)"
      }
    ])
  ),
  "well.publicBasin": {
    default: {
      variant: "well.publicBasin@default#claude-opus-5.5~blender",
      since: "2026-12-30",
      note: "Blender-built public fountain: octagonal clamped slab basin on a step, central column with four bronze spouts (docs/plan/mv-blender-models.md §41)"
    }
  },
  // The Latin and Orthodox religious houses on Blender parts along the fitted plan (mv-blender-variable-kits.md V6).
  ...Object.fromEntries(
    (["friary", "abbey", "orthodoxMonastery"] as const).map(kind => [
      `monastery.${kind}`,
      Object.fromEntries(
        (["low", "high"] as const).map(level => [
          level,
          {
            variant: `monastery.${kind}@${level}#claude-opus-5.5~blender`,
            since: "2026-12-30",
            note: "Blender stonework (lancets or round windows, buttresses, portals, cloister arcade, bellcote or belfry, drum and onion dome, gate arch, coping) on CE's walls and roofs along the fitted plan"
          }
        ])
      )
    ])
  ),
  "well.medieval": {
    default: {
      variant: "well.medieval@default#claude-opus-5.5~blender",
      since: "2026-12-10",
      note: "Blender-built draw well: coursed stone curb, windlass between two posts, shingled roof (docs/plan/mv-blender-models.md)"
    }
  },
  "cemetery.high_stone_wall": {
    default: {
      variant: "cemetery.high_stone_wall@default#claude-opus-5.5~blender",
      since: "2026-12-10",
      note: "Blender-built 4 m churchyard wall module (coursed rubble, saddleback coping), laid end to end along each side (docs/plan/mv-blender-models.md)"
    }
  },
  "medieval.plain-stone-grave-marker": {
    default: {
      variant: "medieval.plain-stone-grave-marker@default#claude-opus-5.5~blender",
      since: "2026-12-10",
      note: "Blender-built head and foot stones on a turfed mound (docs/plan/mv-blender-models.md)"
    }
  },
  "medieval.village-house.longhouse": Object.fromEntries(
    (["low", "high"] as const).map(level => [
      level,
      {
        variant: `medieval.village-house.longhouse@${level}#claude-opus-5.5`,
        since: "2026-12-07",
        note: "Gemini 4 Neon Low/High are MV comparison editions; CE keeps the adopted Claude Opus 5.5 village longhouse."
      }
    ])
  )
};

/** The variant CE draws for a family and level. Throws when competing variants have no adoption. */
export function adopt<V extends ModelVariantInfo>(variants: readonly V[], family: string, level: string): V {
  const candidates = variants.filter(variant => variant.family === family && variant.level === level);
  const chosen = CE_ADOPTION[family]?.[level]?.variant;
  if (chosen) {
    const variant = candidates.find(candidate => candidate.id === chosen);
    if (variant) return variant;
    throw new Error(`Adopted variant ${chosen} is not registered`);
  }
  if (candidates.length === 1) return candidates[0];
  throw new Error(`${family}@${level} has ${candidates.length} variants and no CE adoption`);
}

export function adoptedVariant(family: string, level: string): ModelVariantInfo {
  return adopt(familyVariants(family), family, level);
}

export function adoptedTree(species: TreeSpecies, quality = "ultra") {
  return adopt(TREE_VARIANTS, treeFamily(species), treeLevel(species, quality));
}

/**
 * What draws an adopted tree now: the adopted variant, or its stand-in with the files still to load. Every caller that
 * draws trees asks again later, so the adopted one replaces its stand-in.
 */
export function drawableTree(species: TreeSpecies, quality: string, options?: TreeAppearanceOptions) {
  const variant = adoptedTree(species, quality),
    { files } = variant;
  if (!files) return { variant };
  const standIn = TREE_VARIANTS.find(entry => entry.id === files.standIn);
  if (!standIn) throw new Error(`Stand-in ${files.standIn} is not registered`);
  if (!files.ready(options)) return { variant: standIn, files };
  // A stand-in that is also a level of its own goes on being drawn there.
  return standIn.level === variant.level ? { variant, replaces: standIn.id } : { variant };
}

/** A prototype definition that draws the adopted variant and names it for the scene's author list. */
export function adoptedDefinition<Args extends unknown[]>(
  variants: readonly ModelVariant<Args>[],
  family: string,
  id: string,
  { level = "default", args, cacheKey }: { level?: string; args?: Args; cacheKey?: string } = {}
): BvDefinition {
  const variant = adopt(variants, family, level);
  const values = (args ?? []) as Args;
  const createGeometry = variant.createGeometry;
  return {
    id,
    ...(cacheKey ? { cacheKey } : {}),
    variant: variant.id,
    create: () => variant.create(...values),
    ...(createGeometry ? { createGeometry: () => createGeometry(...values) } : {})
  };
}

const medievalDefinitions = new Map<MedievalModel, BvDefinition>();
/** Medieval task models keep their ids as CE definitions; the adopted variant supplies the geometry. */
export function medievalDefinition(model: MedievalModel): BvDefinition {
  let result = medievalDefinitions.get(model);
  if (!result) {
    result = adoptedDefinition(MEDIEVAL_VARIANTS, medievalFamily(model), model.id);
    medievalDefinitions.set(model, result);
  }
  return result;
}

/** Record that an object draws a variant, so the scene can list the authors of what it shows. */
export function markVariant(object: THREE.Object3D, variant: string): void {
  const ids: string[] = object.userData.modelVariants ?? [];
  if (!ids.includes(variant)) ids.push(variant);
  object.userData.modelVariants = ids;
}

/** Variants drawn by visible objects; empty instanced meshes do not count. */
export function sceneVariants(root: THREE.Object3D): string[] {
  const ids = new Set<string>();
  root.traverseVisible(object => {
    if ((object as THREE.InstancedMesh).isInstancedMesh && (object as THREE.InstancedMesh).count === 0) return;
    for (const id of (object.userData.modelVariants as string[] | undefined) ?? []) ids.add(id);
  });
  return [...ids].sort();
}
