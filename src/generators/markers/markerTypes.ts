/** The marker kinds in placement order. The order is the order of the random draws: do not sort it. */

import { mapSetting } from "@/simulation/mapOptions";
import type { MarkerConfig } from "@/types/MarkerConfig";
import {
  addCircus,
  addDances,
  addFair,
  addJoust,
  listCircuses,
  listDances,
  listFairs,
  listJousts
} from "./gatheringMarkers";
import { addInn, listInns } from "./innMarkers";
import type { MarkerHost } from "./markerHost";
import {
  addHillMonster,
  addLakeMonster,
  addSeaMonster,
  listHillMonsters,
  listLakeMonsters,
  listSeaMonsters
} from "./monsterMarkers";
import {
  addCave,
  addHotSpring,
  addMigration,
  addMirage,
  addVolcano,
  addWaterfall,
  addWaterSource,
  listCaves,
  listHotSprings,
  listMigrations,
  listMirage,
  listVolcanoes,
  listWaterfalls,
  listWaterSources
} from "./natureMarkers";
import { addBrigands, addPirates, listBrigands, listPirates } from "./outlawMarkers";
import {
  addBattlefield,
  addDungeon,
  addRuins,
  addStatue,
  listBattlefields,
  listDungeons,
  listRuins,
  listStatues
} from "./relicMarkers";
import {
  addSacredForest,
  addSacredMountain,
  addSacredPalmGrove,
  addSacredPinery,
  listSacredForests,
  listSacredMountains,
  listSacredPalmGroves,
  listSacredPineries
} from "./sacredMarkers";
import {
  addDisturbedBurial,
  addEncounter,
  addNecropolis,
  addPortal,
  addRift,
  listDisturbedBurial,
  listEncounters,
  listNecropolis,
  listPortals,
  listRifts
} from "./supernaturalMarkers";
import {
  addBridge,
  addCanoe,
  addLibrary,
  addLighthouse,
  addMine,
  listBridges,
  listCanoes,
  listLibraries,
  listLighthouses,
  listMines
} from "./townMarkers";

export function createDefaultMarkerConfig(host: MarkerHost): MarkerConfig[] {
  const culturesSet = mapSetting("culturesSet", host.worldContext);
  const isFantasy = culturesSet.includes("Fantasy");
  // High Fantasy uses first-class pack.dungeons; suppress legacy Watabou dungeon markers.
  const legacyDungeonMultiplier = culturesSet === "highFantasy" ? 0 : 1;

  /*
    Default markers config:
    type - short description (snake-case)
    icon - unicode character or url to image
    dx: icon offset in x direction, in pixels
    dy: icon offset in y direction, in pixels
    min: minimum number of candidates to add at least 1 marker
    each: how many of the candidates should be added as markers
    multiplier: multiply markers quantity to add
    list: function to select candidates
    add: function to add marker legend
  */
  return [
    {
      type: "volcanoes",
      icon: "🌋",
      dx: 52,
      px: 13,
      min: 10,
      each: 500,
      multiplier: 1,
      list: pack => listVolcanoes(host, pack),
      add: (id, cell) => addVolcano(host, id, cell)
    },
    {
      type: "hot-springs",
      icon: "♨️",
      dy: 52,
      min: 30,
      each: 1200,
      multiplier: 1,
      list: pack => listHotSprings(host, pack),
      add: (id, cell) => addHotSpring(host, id, cell)
    },
    {
      type: "water-sources",
      icon: "💧",
      min: 1,
      each: 1000,
      multiplier: 1,
      list: pack => listWaterSources(host, pack),
      add: (id, cell) => addWaterSource(host, id, cell)
    },
    {
      type: "mines",
      icon: "⛏️",
      dx: 48,
      px: 13,
      min: 1,
      each: 15,
      multiplier: 1,
      list: pack => listMines(host, pack),
      add: (id, cell) => addMine(host, id, cell)
    },
    {
      type: "bridges",
      icon: "🌉",
      px: 14,
      min: 1,
      each: 5,
      multiplier: 1,
      list: pack => listBridges(host, pack),
      add: (id, cell) => addBridge(host, id, cell)
    },
    {
      type: "inns",
      icon: "🍻",
      px: 14,
      min: 1,
      each: 10,
      multiplier: 1,
      list: pack => listInns(host, pack),
      add: id => addInn(host, id)
    },
    {
      type: "lighthouses",
      icon: "🚨",
      px: 14,
      min: 1,
      each: 2,
      multiplier: 1,
      list: pack => listLighthouses(host, pack),
      add: (id, cell) => addLighthouse(host, id, cell)
    },
    {
      type: "waterfalls",
      icon: "⟱",
      dy: 54,
      px: 16,
      min: 1,
      each: 5,
      multiplier: 1,
      list: pack => listWaterfalls(host, pack),
      add: (id, cell) => addWaterfall(host, id, cell)
    },
    {
      type: "battlefields",
      icon: "⚔️",
      dy: 52,
      min: 50,
      each: 700,
      multiplier: 1,
      list: pack => listBattlefields(host, pack),
      add: (id, cell) => addBattlefield(host, id, cell)
    },
    {
      type: "dungeons",
      icon: "🗝️",
      dy: 51,
      px: 13,
      min: 30,
      each: 200,
      multiplier: legacyDungeonMultiplier,
      list: pack => listDungeons(host, pack),
      add: (id, cell) => addDungeon(host, id, cell)
    },
    {
      type: "lake-monsters",
      icon: "🐉",
      dy: 48,
      min: 2,
      each: 10,
      multiplier: 1,
      list: pack => listLakeMonsters(host, pack),
      add: (id, cell) => addLakeMonster(host, id, cell)
    },
    {
      type: "sea-monsters",
      icon: "🦑",
      min: 50,
      each: 700,
      multiplier: 1,
      list: pack => listSeaMonsters(host, pack),
      add: id => addSeaMonster(host, id)
    },
    {
      type: "hill-monsters",
      icon: "👹",
      dy: 54,
      px: 13,
      min: 30,
      each: 600,
      multiplier: 1,
      list: pack => listHillMonsters(host, pack),
      add: (id, cell) => addHillMonster(host, id, cell)
    },
    {
      type: "sacred-mountains",
      icon: "🗻",
      dy: 48,
      min: 1,
      each: 5,
      multiplier: 1,
      list: pack => listSacredMountains(host, pack),
      add: (id, cell) => addSacredMountain(host, id, cell)
    },
    {
      type: "sacred-forests",
      icon: "🌳",
      min: 30,
      each: 1000,
      multiplier: 1,
      list: pack => listSacredForests(host, pack),
      add: (id, cell) => addSacredForest(host, id, cell)
    },
    {
      type: "sacred-pineries",
      icon: "🌲",
      px: 13,
      min: 30,
      each: 800,
      multiplier: 1,
      list: pack => listSacredPineries(host, pack),
      add: (id, cell) => addSacredPinery(host, id, cell)
    },
    {
      type: "sacred-palm-groves",
      icon: "🌴",
      px: 13,
      min: 1,
      each: 100,
      multiplier: 1,
      list: pack => listSacredPalmGroves(host, pack),
      add: (id, cell) => addSacredPalmGrove(host, id, cell)
    },
    {
      type: "brigands",
      icon: "💰",
      px: 13,
      min: 50,
      each: 100,
      multiplier: 1,
      list: pack => listBrigands(host, pack),
      add: (id, cell) => addBrigands(host, id, cell)
    },
    {
      type: "pirates",
      icon: "🏴‍☠️",
      dx: 51,
      min: 40,
      each: 300,
      multiplier: 1,
      list: pack => listPirates(host, pack),
      add: id => addPirates(host, id)
    },
    {
      type: "statues",
      icon: "🗿",
      min: 80,
      each: 1200,
      multiplier: 1,
      list: pack => listStatues(host, pack),
      add: (id, cell) => addStatue(host, id, cell)
    },
    {
      type: "ruins",
      icon: "🏺",
      min: 80,
      each: 1200,
      multiplier: 1,
      list: pack => listRuins(host, pack),
      add: id => addRuins(host, id)
    },
    {
      type: "libraries",
      icon: "📚",
      min: 10,
      each: 1200,
      multiplier: 1,
      list: pack => listLibraries(host, pack),
      add: (id, cell) => addLibrary(host, id, cell)
    },
    {
      type: "circuses",
      icon: "🎪",
      min: 80,
      each: 1000,
      multiplier: 1,
      list: pack => listCircuses(host, pack),
      add: id => addCircus(host, id)
    },
    {
      type: "jousts",
      icon: "🤺",
      dx: 48,
      min: 5,
      each: 500,
      multiplier: 1,
      list: pack => listJousts(host, pack),
      add: (id, cell) => addJoust(host, id, cell)
    },
    {
      type: "fairs",
      icon: "🎠",
      min: 50,
      each: 1000,
      multiplier: 1,
      list: pack => listFairs(host, pack),
      add: (id, cell) => addFair(host, id, cell)
    },
    {
      type: "canoes",
      icon: "🛶",
      min: 500,
      each: 2000,
      multiplier: 1,
      list: pack => listCanoes(host, pack),
      add: (id, cell) => addCanoe(host, id, cell)
    },
    {
      type: "migration",
      icon: "🐗",
      min: 20,
      each: 1000,
      multiplier: 1,
      list: pack => listMigrations(host, pack),
      add: id => addMigration(host, id)
    },
    {
      type: "dances",
      icon: "💃🏽",
      min: 50,
      each: 1000,
      multiplier: 1,
      list: pack => listDances(host, pack),
      add: (id, cell) => addDances(host, id, cell)
    },
    {
      type: "mirage",
      icon: "💦",
      min: 10,
      each: 400,
      multiplier: 1,
      list: pack => listMirage(host, pack),
      add: id => addMirage(host, id)
    },
    {
      type: "caves",
      icon: "🦇",
      min: 60,
      each: 1000,
      multiplier: 1,
      list: pack => listCaves(host, pack),
      add: (id, cell) => addCave(host, id, cell)
    },
    {
      type: "portals",
      icon: "🌀",
      px: 14,
      min: 16,
      each: 8,
      multiplier: +isFantasy,
      list: pack => listPortals(host, pack),
      add: (id, cell) => addPortal(host, id, cell)
    },
    {
      type: "rifts",
      icon: "🎆",
      min: 5,
      each: 3000,
      multiplier: +isFantasy,
      list: pack => listRifts(host, pack),
      add: id => addRift(host, id)
    },
    {
      type: "disturbed-burials",
      icon: "💀",
      min: 20,
      each: 3000,
      multiplier: +isFantasy,
      list: pack => listDisturbedBurial(host, pack),
      add: id => addDisturbedBurial(host, id)
    },
    {
      type: "necropolises",
      icon: "🪦",
      min: 20,
      each: 1000,
      multiplier: 1,
      list: pack => listNecropolis(host, pack),
      add: (id, cell) => addNecropolis(host, id, cell)
    },
    {
      type: "encounters",
      icon: "🧙",
      min: 10,
      each: 600,
      multiplier: 1,
      list: pack => listEncounters(host, pack),
      add: (id, cell) => addEncounter(host, id, cell)
    }
  ];
}
