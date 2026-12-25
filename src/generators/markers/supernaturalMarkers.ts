/** Portals, rifts, burials, necropolises and chance encounters. */

import type { PackedGraph } from "@/types/PackedGraph";
import { ra, rw } from "@/utils";
import { Names } from "../names-generator";
import type { MarkerHost } from "./markerHost";

export function listPortals(host: MarkerHost, { burgs }: PackedGraph) {
  return burgs
    .slice(1, Math.ceil(burgs.length / 10) + 1)
    .filter(({ cell }) => !host.occupied[cell])
    .map(burg => burg.cell);
}

export function addPortal(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells, burgs } = pack;

  if (!cells.burg[cell]) return;
  const burgName = burgs[cells.burg[cell]].name;

  const name = `${burgName} Portal`;
  const legend = `An element of the magic portal system connecting major city. The portals were installed centuries ago, but still work fine.`;
  notes.push({ id, name, legend });
}

export function listRifts(host: MarkerHost, { cells }: PackedGraph) {
  const { biomesData } = host.worldContext;
  return cells.i.filter(i => !host.occupied[i] && cells.pop[i] <= 3 && biomesData.habitability[cells.biomeCode[i]]);
}

export function addRift(host: MarkerHost, id: string) {
  const types = ["Demonic", "Interdimensional", "Abyssal", "Cosmic", "Cataclysmic", "Subterranean", "Ancient"];

  const descriptions = [
    "all known nearby beings to flee in terror",
    "cracks in reality itself to form",
    "swarms of foes to spill forth",
    "nearby plants to wither and decay",
    "an emmissary to step through with an all-powerful relic"
  ];

  const riftType = ra(types);
  const name = `${riftType} Rift`;
  const legend = `A rumoured ${riftType.toLowerCase()} rift in this area is causing ${ra(descriptions)}.`;
  host.worldContext.notes.push({ id, name, legend });
}

export function listDisturbedBurial(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] >= 20 && cells.pop[i] > 2);
}

export function addDisturbedBurial(host: MarkerHost, id: string) {
  const name = "Disturbed Burial";
  const legend = "A burial site has been disturbed in this area, causing the dead to rise and attack the living.";
  host.worldContext.notes.push({ id, name, legend });
}

export function listNecropolis(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] >= 20 && cells.pop[i] < 2);
}

export function addNecropolis(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const toponym = Names.getCulture(cells.culture[cell]);
  const type = rw({
    Necropolis: 5,
    Crypt: 2,
    Tomb: 2,
    Graveyard: 1,
    Cemetery: 2,
    Mausoleum: 1,
    Sepulchre: 1
  });

  const name = `${toponym} ${type}`;
  const legend = ra([
    "A foreboding necropolis shrouded in perpetual darkness, where eerie whispers echo through the winding corridors and spectral guardians stand watch over the tombs of long-forgotten souls.",
    "A towering necropolis adorned with macabre sculptures and guarded by formidable undead sentinels. Its ancient halls house the remains of fallen heroes, entombed alongside their cherished relics.",
    "This ethereal necropolis seems suspended between the realms of the living and the dead. Wisps of mist dance around the tombstones, while haunting melodies linger in the air, commemorating the departed.",
    "Rising from the desolate landscape, this sinister necropolis is a testament to necromantic power. Its skeletal spires cast ominous shadows, concealing forbidden knowledge and arcane secrets.",
    "An eerie necropolis where nature intertwines with death. Overgrown tombstones are entwined by thorny vines, and mournful spirits wander among the fading petals of once-vibrant flowers.",
    "A labyrinthine necropolis where each step echoes with haunting murmurs. The walls are adorned with ancient runes, and restless spirits guide or hinder those who dare to delve into its depths.",
    "This cursed necropolis is veiled in perpetual twilight, perpetuating a sense of impending doom. Dark enchantments shroud the tombs, and the moans of anguished souls resound through its crumbling halls.",
    "A sprawling necropolis built within a labyrinthine network of catacombs. Its halls are lined with countless alcoves, each housing the remains of the departed, while the distant sound of rattling bones fills the air.",
    "A desolate necropolis where an eerie stillness reigns. Time seems frozen amidst the decaying mausoleums, and the silence is broken only by the whispers of the wind and the rustle of tattered banners.",
    "A foreboding necropolis perched atop a jagged cliff, overlooking a desolate wasteland. Its towering walls harbor restless spirits, and the imposing gates bear the marks of countless battles and ancient curses."
  ]);

  notes.push({ id, name, legend });
}

export function listEncounters(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] >= 20 && cells.pop[i] > 1);
}

export function addEncounter(host: MarkerHost, id: string, cell: number) {
  const name = "Random encounter";
  const encounterSeed = cell; // use just cell Id to not overwhelm the Vercel KV database
  const legend = `<div>You have encountered a character.</div><iframe src="https://deorum.vercel.app/encounter/${encounterSeed}" width="375" height="600" sandbox="allow-scripts allow-same-origin allow-popups"></iframe>`;
  host.worldContext.notes.push({ id, name, legend });
}
