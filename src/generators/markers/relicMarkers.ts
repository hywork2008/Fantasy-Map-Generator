/** What the past left behind: battlefields, dungeons, statues and ruins. */

import { worldContext } from "@/context/worldContext";
import type { PackedGraph } from "@/types/PackedGraph";
import { generateDate, ra, rand } from "@/utils";
import { Names } from "../names-generator";
import { States } from "../states-generator";
import type { MarkerHost } from "./markerHost";

const STATUE_VARIANTS = [
  "Statue",
  "Obelisk",
  "Monument",
  "Column",
  "Monolith",
  "Pillar",
  "Megalith",
  "Stele",
  "Runestone",
  "Sculpture",
  "Effigy",
  "Idol"
];

const STATUE_SCRIPTS = {
  cypriot: "𐠁𐠂𐠃𐠄𐠅𐠈𐠊𐠋𐠌𐠍𐠎𐠏𐠐𐠑𐠒𐠓𐠔𐠕𐠖𐠗𐠘𐠙𐠚𐠛𐠜𐠝𐠞𐠟𐠠𐠡𐠢𐠣𐠤𐠥𐠦𐠧𐠨𐠩𐠪𐠫𐠬𐠭𐠮𐠯𐠰𐠱𐠲𐠳𐠴𐠵𐠷𐠸𐠼𐠿      ",
  geez: "ሀለሐመሠረሰቀበተኀነአከወዐዘየደገጠጰጸፀፈፐ   ",
  coptic: "ⲲⲴⲶⲸⲺⲼⲾⳀⳁⳂⳃⳄⳆⳈⳊⳌⳎⳐⳒⳔⳖⳘⳚⳜⳞⳠⳢⳤ⳥⳧⳩⳪ⳫⳬⳭⳲ⳹⳾   ",
  tibetan: "ༀ༁༂༃༄༅༆༇༈༉༊་༌༐༑༒༓༔༕༖༗༘༙༚༛༜༠༡༢༣༤༥༦༧༨༩༪༫༬༭༮༯༰༱༲༳༴༵༶༷༸༹༺༻༼༽༾༿",
  mongolian: "᠀᠐᠑᠒ᠠᠡᠦᠧᠨᠩᠪᠭᠮᠯᠰᠱᠲᠳᠵᠻᠼᠽᠾᠿᡀᡁᡆᡍᡎᡏᡐᡑᡒᡓᡔᡕᡖᡗᡙᡜᡝᡞᡟᡠᡡᡭᡮᡯᡰᡱᡲᡳᡴᢀᢁᢂᢋᢏᢐᢑᢒᢓᢛᢜᢞᢟᢠᢡᢢᢤᢥᢦ"
};

const RUIN_TYPES = [
  "City",
  "Town",
  "Settlement",
  "Pyramid",
  "Fort",
  "Stronghold",
  "Temple",
  "Sacred site",
  "Mausoleum",
  "Outpost",
  "Fortification",
  "Fortress",
  "Castle"
];

export function listBattlefields(host: MarkerHost, { cells, states }: PackedGraph) {
  return cells.i.filter(
    i =>
      !host.occupied[i] &&
      cells.state[i] &&
      states[cells.state[i]]?.campaigns?.length &&
      cells.pop[i] > 2 &&
      cells.h[i] < 50 &&
      cells.h[i] > 25
  );
}

export function addBattlefield(host: MarkerHost, id: string, cell: number) {
  const { pack, options, notes } = host.worldContext;
  const { cells, states } = pack;

  const state = states[cells.state[cell]];
  if (!state.campaigns) state.campaigns = States.generateCampaign(state);
  const campaign = ra(state.campaigns);
  if (!campaign) return;
  const date = generateDate(campaign.start, campaign.end);
  const name = `${Names.getCulture(cells.culture[cell])} Battlefield`;
  const legend = `A historical battle of the ${campaign.name}. \r\nDate: ${date} ${options.era}.`;
  notes.push({ id, name, legend });
}

export function listDungeons(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.pop[i] && cells.pop[i] < 3);
}

export function addDungeon(host: MarkerHost, id: string, cell: number) {
  const { seed, notes } = host.worldContext;
  const dungeonSeed = `${seed}${cell}`;
  const name = "Dungeon";
  const legend = `<div>Undiscovered dungeon. See <a href="https://watabou.github.io/one-page-dungeon/?seed=${dungeonSeed}" target="_blank">One page dungeon</a></div><iframe style="pointer-events: none;" src="https://watabou.github.io/one-page-dungeon/?seed=${dungeonSeed}" sandbox="allow-scripts allow-same-origin"></iframe>`;
  notes.push({ id, name, legend });
}

export function listStatues(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] >= 20 && cells.h[i] < 40);
}

export function addStatue(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const culture = cells.culture[cell];

  const variant = ra(STATUE_VARIANTS);
  const name = `${Names.getCulture(culture)} ${variant}`;
  const script = STATUE_SCRIPTS[ra(Object.keys(STATUE_SCRIPTS)) as keyof typeof STATUE_SCRIPTS] as string;
  const inscription = Array(rand(40, 100))
    .fill(null)
    .map(() => ra(script.split("")))
    .join("");
  const legend = `An ancient ${variant.toLowerCase()}. It has an inscription, but no one can translate it:
        <div>${inscription}</div>`;
  notes.push({ id, name, legend });
}

export function listRuins(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.culture[i] && cells.h[i] >= 20 && cells.h[i] < 60);
}

export function addRuins(id: string) {
  const ruinType = ra(RUIN_TYPES);
  const name = `Ruined ${ruinType}`;
  const legend = `Ruins of an ancient ${ruinType.toLowerCase()}. Untold riches may lie within.`;
  worldContext.notes.push({ id, name, legend });
}
